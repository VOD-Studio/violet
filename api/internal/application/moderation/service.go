// Package moderation 提供全站内容风控的应用层服务、内存热刷新快照与导入导出用例。
package moderation

import (
	"bytes"
	"context"
	"encoding/csv"
	"io"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/rs/zerolog/log"

	domain "violet-api/internal/domain/moderation"
	"violet-api/internal/domain/shared"
)

// 仅登记已在业务提交路径调用 Guard 的场景，领域默认值不代表业务已接入。
var connectedScenes = []domain.Scene{domain.SceneComment}

// Guard 供业务模块依赖的极薄内容风控端口。
type Guard interface {
	Check(ctx context.Context, in domain.CheckInput) (domain.Decision, error)
}

// ReloadNotifier 跨实例内容风控规则热刷新通知端口，屏蔽具体消息传输实现（如 Redis Pub/Sub）。
type ReloadNotifier interface {
	// Publish 广播一次规则变更信号，通知其他实例刷新本地内存快照。
	Publish(ctx context.Context) error
	// Subscribe 同步确认底层订阅建立完成后启动后台监听，每次收到信号时调用 onReload，直至 ctx 取消或通道关闭。
	Subscribe(ctx context.Context, onReload func()) error
}

// ScenePolicyView 带场景元信息的策略响应视图，供后台渲染合法动作下拉项。
type ScenePolicyView struct {
	domain.ScenePolicy
	Label          string          `json:"label"`
	Description    string          `json:"description"`
	AllowedActions []domain.Action `json:"allowed_actions"` // 该场景允许配置的合法动作子集
	SupportsTrust  bool            `json:"supports_trust"`  // 是否支持历史过审数信任免审
}

// CreateTermInput 创建词条/白名单/正则入参。
type CreateTermInput struct {
	Kind     domain.TermKind
	Pattern  string
	Category domain.TermCategory
	Severity domain.TermSeverity
	Enabled  *bool // nil 默认启用
	Note     string
}

// UpdateTermInput 局部更新词条入参，nil 字段保持原值。
type UpdateTermInput struct {
	ID       string
	Pattern  *string
	Category *domain.TermCategory
	Severity *domain.TermSeverity
	Enabled  *bool
	Note     *string
}

// ImportTermsInput 批量导入入参（TXT 逐行或 CSV 表格）。
type ImportTermsInput struct {
	Format          string              // "txt" | "csv"，空串默认 "txt"
	Content         string              // 原始导入文本
	DefaultKind     domain.TermKind     // TXT 或 CSV 缺省列时使用的规则类型
	DefaultCategory domain.TermCategory // TXT 或 CSV 缺省列时使用的分类
	DefaultSeverity domain.TermSeverity // TXT 或 CSV 缺省列时使用的严重度
}

// ImportTermsResult 批量导入或恢复内置种子的结果汇总。
type ImportTermsResult struct {
	Created int      `json:"created"`
	Updated int      `json:"updated"`
	Skipped int      `json:"skipped"`
	Errors  []string `json:"errors,omitempty"` // 最多保留前 20 条失败行原因
}

// CreateBlacklistInput 新增黑名单入参。
type CreateBlacklistInput struct {
	Kind    domain.BlacklistKind
	Value   string
	Reason  string
	Enabled *bool // nil 默认启用
}

// UpdateBlacklistInput 局部更新黑名单入参，nil 字段保持原值。
type UpdateBlacklistInput struct {
	ID      string
	Value   *string
	Reason  *string
	Enabled *bool
}

const (
	defaultSubscribeRetryInitial = time.Second
	defaultSubscribeRetryMax     = 30 * time.Second
)

// Service 内容风控应用服务，同时实现 Guard 端口与后台规则管理用例。
type Service struct {
	repo     domain.Repository
	notifier ReloadNotifier
	reloadMu sync.Mutex
	snapshot atomic.Pointer[domain.Snapshot]
}

// NewService 构造内容风控服务并加载初始内存快照；notifier 为 nil 时仅在本实例内热刷新。
//
// 启动时必须先确认跨实例订阅就绪再执行首次 Reload，防止两步之间的并发规则变更广播丢失；
// 若首次订阅失败，则在后台按指数退避重试，并在订阅恢复后补做一次 Reload。
func NewService(ctx context.Context, repo domain.Repository, notifier ReloadNotifier) *Service {
	return newService(ctx, repo, notifier, defaultSubscribeRetryInitial, defaultSubscribeRetryMax)
}

func newService(ctx context.Context, repo domain.Repository, notifier ReloadNotifier, retryInitial, retryMax time.Duration) *Service {
	s := &Service{repo: repo, notifier: notifier}
	s.snapshot.Store(domain.NewSnapshot(nil, domain.BuiltinTerms(), nil))
	if notifier != nil && repo != nil {
		onReload := func() {
			if err := s.Reload(ctx); err != nil {
				log.Warn().Err(err).Msg("响应内容风控广播刷新失败")
			}
		}
		if err := notifier.Subscribe(ctx, onReload); err != nil {
			if ctx.Err() == nil {
				log.Warn().Err(err).Msg("订阅内容风控广播失败，将在后台重试跨实例热刷新订阅")
				go s.retrySubscribe(ctx, onReload, retryInitial, retryMax)
			}
		}
	}
	if repo != nil {
		if err := s.Reload(ctx); err != nil {
			log.Warn().Err(err).Msg("初始化内容风控快照失败，暂用内置默认策略兜底")
		}
	}
	return s
}

func (s *Service) retrySubscribe(ctx context.Context, onReload func(), initial, maxDelay time.Duration) {
	if initial <= 0 {
		initial = defaultSubscribeRetryInitial
	}
	if maxDelay < initial {
		maxDelay = initial
	}
	delay := initial
	timer := time.NewTimer(delay)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		if err := s.notifier.Subscribe(ctx, onReload); err != nil {
			if ctx.Err() != nil {
				return
			}
			if delay < maxDelay {
				delay = min(delay*2, maxDelay)
			}
			log.Warn().Err(err).Dur("retry_in", delay).Msg("重试订阅内容风控广播失败")
			timer.Reset(delay)
			continue
		}
		log.Info().Msg("重试订阅内容风控广播成功，立即补刷本地快照")
		if err := s.Reload(ctx); err != nil && ctx.Err() == nil {
			log.Warn().Err(err).Msg("重试订阅后补刷内容风控快照失败")
		}
		return
	}
}

// Check 执行纯内存风控判定（微秒级，零 DB 查询）。
func (s *Service) Check(_ context.Context, in domain.CheckInput) (domain.Decision, error) {
	if !slices.Contains(connectedScenes, in.Scene) {
		return domain.Decision{}, shared.BadRequest("该场景尚未接入内容风控")
	}
	snap := s.snapshot.Load()
	if snap == nil {
		return domain.Decision{Action: domain.ActionAllow, Hits: []domain.RuleHit{}}, nil
	}
	return snap.Evaluate(in), nil
}

// TestEvaluate 后台试测沙箱：不写入任何业务数据，返回完整命中明细与打码预览。
func (s *Service) TestEvaluate(ctx context.Context, in domain.CheckInput) (domain.Decision, error) {
	return s.Check(ctx, in)
}

// Reload 从仓储重新加载策略、词库与黑名单并原子替换内存快照。
//
// 串行化读取与替换过程，防止慢速初始或并发 Reload 用旧快照覆盖较新的广播刷新结果。
func (s *Service) Reload(ctx context.Context) error {
	if s.repo == nil {
		return nil
	}
	s.reloadMu.Lock()
	defer s.reloadMu.Unlock()
	policies, err := s.repo.ListScenePolicies(ctx)
	if err != nil {
		return err
	}
	terms, err := s.repo.ListTerms(ctx, domain.TermFilter{})
	if err != nil {
		return err
	}
	blacklist, err := s.repo.ListBlacklist(ctx, domain.BlacklistFilter{})
	if err != nil {
		return err
	}
	s.snapshot.Store(domain.NewSnapshot(policies, terms, blacklist))
	return nil
}

func (s *Service) reloadAndBroadcast(ctx context.Context) {
	if err := s.Reload(ctx); err != nil {
		log.Warn().Err(err).Msg("刷新本地内容风控快照失败")
	}
	if s.notifier != nil {
		if err := s.notifier.Publish(ctx); err != nil {
			log.Warn().Err(err).Msg("广播内容风控快照刷新失败")
		}
	}
}

// ListScenePolicies 返回已接入场景的有效策略。
func (s *Service) ListScenePolicies(ctx context.Context) ([]ScenePolicyView, error) {
	rows, err := s.repo.ListScenePolicies(ctx)
	if err != nil {
		return nil, err
	}
	byScene := domain.DefaultScenePolicies()
	for _, r := range rows {
		byScene[r.Scene] = r
	}
	out := make([]ScenePolicyView, 0, len(connectedScenes))
	for _, scene := range connectedScenes {
		m, _ := domain.GetSceneMeta(scene)
		p := byScene[scene].WithEffectiveActions()
		p.LLMEnabled = false // 语义复核尚未接入，不展示存量开关为已生效。
		p.LLMFallbackAction = domain.ActionReview
		out = append(out, ScenePolicyView{
			ScenePolicy:    p,
			Label:          m.Label,
			Description:    m.Description,
			AllowedActions: m.AllowedActions,
			SupportsTrust:  m.SupportsTrust,
		})
	}
	return out, nil
}

// UpdateScenePolicy 校验并保存单个场景策略，立即刷新内存快照。
func (s *Service) UpdateScenePolicy(ctx context.Context, p domain.ScenePolicy) (ScenePolicyView, error) {
	if !slices.Contains(connectedScenes, p.Scene) {
		return ScenePolicyView{}, shared.BadRequest("该场景尚未接入内容风控")
	}
	if p.LLMEnabled || p.LLMFallbackAction != domain.ActionReview {
		return ScenePolicyView{}, shared.BadRequest("语义复核尚未接入，不能配置")
	}
	if err := p.Validate(); err != nil {
		return ScenePolicyView{}, err
	}
	saved, err := s.repo.UpsertScenePolicy(ctx, p)
	if err != nil {
		return ScenePolicyView{}, err
	}
	s.reloadAndBroadcast(ctx)
	meta, _ := domain.GetSceneMeta(saved.Scene)
	return ScenePolicyView{
		ScenePolicy:    saved,
		Label:          meta.Label,
		Description:    meta.Description,
		AllowedActions: meta.AllowedActions,
		SupportsTrust:  meta.SupportsTrust,
	}, nil
}

// ListTerms 列出词库、白名单与正则条目。
func (s *Service) ListTerms(ctx context.Context, filter domain.TermFilter) ([]domain.Term, error) {
	return s.repo.ListTerms(ctx, filter)
}

// CreateTerm 新增单条词库/白名单/正则。
func (s *Service) CreateTerm(ctx context.Context, in CreateTermInput) (domain.Term, error) {
	enabled := true
	if in.Enabled != nil {
		enabled = *in.Enabled
	}
	t := domain.Term{
		ID:       shared.NewID(),
		Kind:     in.Kind,
		Pattern:  in.Pattern,
		Category: in.Category,
		Severity: in.Severity,
		Enabled:  enabled,
		Source:   domain.SourceCustom,
		Note:     in.Note,
	}
	if err := t.NormalizeAndValidate(); err != nil {
		return domain.Term{}, err
	}
	saved, err := s.repo.SaveTerm(ctx, t)
	if err != nil {
		return domain.Term{}, err
	}
	s.reloadAndBroadcast(ctx)
	return saved, nil
}

// UpdateTerm 修改词条内容、分类、严重度、启用状态或备注。
func (s *Service) UpdateTerm(ctx context.Context, in UpdateTermInput) (domain.Term, error) {
	id, err := shared.ParseID(in.ID)
	if err != nil {
		return domain.Term{}, err
	}
	t, err := s.repo.FindTermByID(ctx, id)
	if err != nil {
		return domain.Term{}, err
	}
	if in.Pattern != nil {
		t.Pattern = *in.Pattern
	}
	if in.Category != nil {
		t.Category = *in.Category
	}
	if in.Severity != nil {
		t.Severity = *in.Severity
	}
	if in.Enabled != nil {
		t.Enabled = *in.Enabled
	}
	if in.Note != nil {
		t.Note = *in.Note
	}
	if err := t.NormalizeAndValidate(); err != nil {
		return domain.Term{}, err
	}
	saved, err := s.repo.SaveTerm(ctx, t)
	if err != nil {
		return domain.Term{}, err
	}
	s.reloadAndBroadcast(ctx)
	return saved, nil
}

// DeleteTerm 删除词条并刷新快照。
func (s *Service) DeleteTerm(ctx context.Context, idStr string) error {
	id, err := shared.ParseID(idStr)
	if err != nil {
		return err
	}
	if err := s.repo.DeleteTerm(ctx, id); err != nil {
		return err
	}
	s.reloadAndBroadcast(ctx)
	return nil
}

// ResetBuiltinTerms 恢复缺失或被停用的内置精简种子规则，不影响自定义词条。
func (s *Service) ResetBuiltinTerms(ctx context.Context) (ImportTermsResult, error) {
	created, updated, err := s.repo.UpsertTerms(ctx, domain.BuiltinTerms())
	if err != nil {
		return ImportTermsResult{}, err
	}
	s.reloadAndBroadcast(ctx)
	return ImportTermsResult{Created: created, Updated: updated}, nil
}

// ImportTerms 从逐行 TXT 或 CSV 导入；CSV 在 note 后可附加 enabled、source。
func (s *Service) ImportTerms(ctx context.Context, in ImportTermsInput) (ImportTermsResult, error) {
	format := strings.ToLower(strings.TrimSpace(in.Format))
	if format == "" {
		format = "txt"
	}
	if format != "txt" && format != "csv" {
		return ImportTermsResult{}, shared.BadRequest("导入格式仅支持 txt 或 csv")
	}
	if strings.TrimSpace(in.Content) == "" {
		return ImportTermsResult{}, shared.BadRequest("导入内容不能为空")
	}
	defKind := in.DefaultKind
	if defKind == "" {
		defKind = domain.TermKindWord
	}
	defCat := in.DefaultCategory
	if defCat == "" {
		defCat = domain.CategoryCustom
	}
	defSev := in.DefaultSeverity
	if defSev == "" {
		defSev = domain.SeverityReview
	}

	var parsed []domain.Term
	var result ImportTermsResult
	seen := make(map[string]struct{})

	skipRow := func(message string) {
		result.Skipped++
		if len(result.Errors) < 20 {
			result.Errors = append(result.Errors, message)
		}
	}
	appendCandidate := func(t domain.Term) {
		source := t.Source
		if err := t.NormalizeAndValidate(); err != nil {
			skipRow(err.Error())
			return
		}
		key := string(t.Kind) + "|" + strings.ToLower(t.Pattern)
		if _, dup := seen[key]; dup {
			result.Skipped++
			return
		}
		seen[key] = struct{}{}
		// 没有来源列时，新建采用 custom，合并则保留已有来源。
		t.Source = source
		parsed = append(parsed, t)
	}

	if format == "txt" {
		lines := strings.Split(strings.ReplaceAll(in.Content, "\r\n", "\n"), "\n")
		for _, rawLine := range lines {
			line := strings.TrimSpace(rawLine)
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			appendCandidate(domain.Term{
				ID:       shared.NewID(),
				Kind:     defKind,
				Pattern:  line,
				Category: defCat,
				Severity: defSev,
				Enabled:  true,
			})
		}
	} else {
		reader := csv.NewReader(strings.NewReader(in.Content))
		reader.FieldsPerRecord = -1
		rowIdx := 0
		for {
			rec, err := reader.Read()
			if err == io.EOF {
				break
			}
			rowIdx++
			if err != nil {
				skipRow(err.Error())
				continue
			}
			if len(rec) == 0 {
				continue
			}
			first := strings.TrimSpace(rec[0])
			// 跳过表头行
			if rowIdx == 1 && (strings.EqualFold(first, "kind") || strings.EqualFold(first, "pattern")) {
				continue
			}
			t := domain.Term{
				ID:       shared.NewID(),
				Kind:     defKind,
				Category: defCat,
				Severity: defSev,
				Enabled:  true,
			}
			if len(rec) == 1 {
				t.Pattern = first
			} else {
				if first != "" {
					t.Kind = domain.TermKind(strings.ToLower(first))
				}
				t.Pattern = strings.TrimSpace(rec[1])
				if len(rec) >= 3 && strings.TrimSpace(rec[2]) != "" {
					t.Category = domain.TermCategory(strings.ToLower(strings.TrimSpace(rec[2])))
				}
				if len(rec) >= 4 && strings.TrimSpace(rec[3]) != "" {
					t.Severity = domain.TermSeverity(strings.ToLower(strings.TrimSpace(rec[3])))
				}
				if len(rec) >= 5 {
					t.Note = strings.TrimSpace(rec[4])
				}
				if len(rec) >= 6 {
					switch strings.ToLower(strings.TrimSpace(rec[5])) {
					case "true":
						t.Enabled = true
					case "false":
						t.Enabled = false
					default:
						skipRow("enabled 必须为 true 或 false")
						continue
					}
				}
				if len(rec) >= 7 {
					t.Source = domain.TermSource(strings.ToLower(strings.TrimSpace(rec[6])))
					if t.Source == "" {
						skipRow("source 必须为 builtin 或 custom")
						continue
					}
				}
			}
			appendCandidate(t)
		}
	}

	if len(parsed) == 0 {
		return result, nil
	}
	created, updated, err := s.repo.UpsertTerms(ctx, parsed)
	if err != nil {
		return ImportTermsResult{}, err
	}
	result.Created = created
	result.Updated = updated
	s.reloadAndBroadcast(ctx)
	return result, nil
}

// ExportTerms 导出词库为 TXT 或 CSV 文本。
func (s *Service) ExportTerms(ctx context.Context, format string, filter domain.TermFilter) (string, string, error) {
	format = strings.ToLower(strings.TrimSpace(format))
	if format == "" {
		format = "csv"
	}
	if format != "txt" && format != "csv" {
		return "", "", shared.BadRequest("导出格式仅支持 txt 或 csv")
	}
	terms, err := s.repo.ListTerms(ctx, filter)
	if err != nil {
		return "", "", err
	}
	if format == "txt" {
		var lines []string
		for _, t := range terms {
			lines = append(lines, t.Pattern)
		}
		return strings.Join(lines, "\n"), "text/plain; charset=utf-8", nil
	}
	var buf bytes.Buffer
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{"kind", "pattern", "category", "severity", "note", "enabled", "source"})
	for _, t := range terms {
		enabled := "false"
		if t.Enabled {
			enabled = "true"
		}
		_ = w.Write([]string{string(t.Kind), t.Pattern, string(t.Category), string(t.Severity), t.Note, enabled, string(t.Source)})
	}
	w.Flush()
	return buf.String(), "text/csv; charset=utf-8", nil
}

// ListBlacklist 列出黑名单条目。
func (s *Service) ListBlacklist(ctx context.Context, filter domain.BlacklistFilter) ([]domain.BlacklistEntry, error) {
	return s.repo.ListBlacklist(ctx, filter)
}

// CreateBlacklistEntry 新增黑名单条目。
func (s *Service) CreateBlacklistEntry(ctx context.Context, in CreateBlacklistInput) (domain.BlacklistEntry, error) {
	enabled := true
	if in.Enabled != nil {
		enabled = *in.Enabled
	}
	entry := domain.BlacklistEntry{
		ID:      shared.NewID(),
		Kind:    in.Kind,
		Value:   in.Value,
		Reason:  in.Reason,
		Enabled: enabled,
	}
	if err := entry.NormalizeAndValidate(); err != nil {
		return domain.BlacklistEntry{}, err
	}
	saved, err := s.repo.SaveBlacklist(ctx, entry)
	if err != nil {
		return domain.BlacklistEntry{}, err
	}
	s.reloadAndBroadcast(ctx)
	return saved, nil
}

// UpsertBlacklistEntry 幂等加入或重新启用黑名单条目（供评论工作台一键拉黑调用）。
func (s *Service) UpsertBlacklistEntry(ctx context.Context, kind domain.BlacklistKind, value, reason string) (domain.BlacklistEntry, error) {
	entry := domain.BlacklistEntry{
		ID:      shared.NewID(),
		Kind:    kind,
		Value:   value,
		Reason:  reason,
		Enabled: true,
	}
	if err := entry.NormalizeAndValidate(); err != nil {
		return domain.BlacklistEntry{}, err
	}
	saved, err := s.repo.UpsertBlacklist(ctx, entry)
	if err != nil {
		return domain.BlacklistEntry{}, err
	}
	s.reloadAndBroadcast(ctx)
	return saved, nil
}

// UpdateBlacklistEntry 修改黑名单条目。
func (s *Service) UpdateBlacklistEntry(ctx context.Context, in UpdateBlacklistInput) (domain.BlacklistEntry, error) {
	id, err := shared.ParseID(in.ID)
	if err != nil {
		return domain.BlacklistEntry{}, err
	}
	entry, err := s.repo.FindBlacklistByID(ctx, id)
	if err != nil {
		return domain.BlacklistEntry{}, err
	}
	if in.Value != nil {
		entry.Value = *in.Value
	}
	if in.Reason != nil {
		entry.Reason = *in.Reason
	}
	if in.Enabled != nil {
		entry.Enabled = *in.Enabled
	}
	if err := entry.NormalizeAndValidate(); err != nil {
		return domain.BlacklistEntry{}, err
	}
	saved, err := s.repo.SaveBlacklist(ctx, entry)
	if err != nil {
		return domain.BlacklistEntry{}, err
	}
	s.reloadAndBroadcast(ctx)
	return saved, nil
}

// DeleteBlacklistEntry 删除黑名单条目。
func (s *Service) DeleteBlacklistEntry(ctx context.Context, idStr string) error {
	id, err := shared.ParseID(idStr)
	if err != nil {
		return err
	}
	if err := s.repo.DeleteBlacklist(ctx, id); err != nil {
		return err
	}
	s.reloadAndBroadcast(ctx)
	return nil
}

var _ Guard = (*Service)(nil)
