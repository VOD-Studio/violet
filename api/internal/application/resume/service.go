package resume

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/rs/zerolog/log"

	appshared "violet-api/internal/application/shared"
	domainresume "violet-api/internal/domain/resume"
	domainsettings "violet-api/internal/domain/settings"
	"violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	domainuser "violet-api/internal/domain/user"
)

// CreateInput 新建简历入参。
type CreateInput struct {
	OwnerID    string
	Title      string
	Locale     string
	TemplateID string
	Theme      *domainresume.ThemeConfig
	Document   *domainresume.Document
}

// SaveInput 保存工作稿入参（含乐观锁版本号）。
type SaveInput struct {
	OwnerID         string
	ResumeID        string
	ExpectedVersion int64
	Title           string
	Locale          string
	TemplateID      string
	ThemeConfig     domainresume.ThemeConfig
	DraftDoc        domainresume.Document
}

// PublishInput 发布工作稿入参。
type PublishInput struct {
	OwnerID         string
	ResumeID        string
	ExpectedVersion int64
	Note            string
}

// SetPrimaryInput 切换公开主简历及公开脱敏配置入参。
type SetPrimaryInput struct {
	OwnerID           string
	ResumeID          string
	ExpectedVersion   int64
	Enabled           bool
	PublicPrivacyMask *domainresume.PrivacyMask
	PublicAllowPDF    *bool
}

// UpdateAdminSettingsInput 后台更新站点简历治理配置入参。
type UpdateAdminSettingsInput struct {
	DefaultUsername *string
	MaxPerUser      *int
}

// Service 编排个人简历工作区、公开查看与后台治理用例。
type Service struct {
	repo      domainresume.Repository
	revRepo   domainresume.RevisionRepository
	shares    domainresume.ShareLinkRepository
	uow       domainresume.UnitOfWork
	users     domainuser.UserRepository
	settings  domainsettings.SettingsStore
	bus       appshared.EventBus
	now       func() time.Time
	mediaRefs domainupload.ReferenceSyncer
}

// WithMediaRefs 注入权威素材引用同步器，分别保护简历草稿、发布态与历史快照中的头像素材。
func (s *Service) WithMediaRefs(syncer domainupload.ReferenceSyncer) *Service {
	s.mediaRefs = syncer
	return s
}

func resumeAvatarTarget(doc domainresume.Document) domainupload.ReferenceTarget {
	target := domainupload.ReferenceTarget{}
	if id, err := shared.ParseID(strings.TrimSpace(doc.Basics.AvatarMediaID)); err == nil && !id.IsZero() {
		target.FileIDs = append(target.FileIDs, id)
	}
	if u := strings.TrimSpace(doc.Basics.AvatarURL); u != "" {
		target.URLs = append(target.URLs, u)
	}
	return target
}

func (s *Service) syncResumeRefs(ctx context.Context, r *domainresume.Resume, softDeleted bool, derefReason string) {
	if s.mediaRefs == nil || r == nil {
		return
	}
	title := r.Title()
	if title == "" {
		title = "简历 " + r.GetID().String()[:8]
	}
	draftProt := domainupload.RefProtectionDraft
	pubProt := domainupload.RefProtectionPublished
	if softDeleted {
		draftProt = domainupload.RefProtectionHistory
		pubProt = domainupload.RefProtectionHistory
		title += "（已删除）"
	}
	if err := s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerResume,
		OwnerID:    r.GetID().String(),
		Field:      "draft_doc",
		Protection: draftProt,
		OwnerTitle: title,
		OwnerHref:  "/admin/resumes",
	}, resumeAvatarTarget(r.DraftDoc()), derefReason); err != nil {
		log.Warn().Err(err).Stringer("resume_id", r.GetID()).Msg("同步简历草稿素材引用失败")
	}
	pubTarget := domainupload.ReferenceTarget{}
	if pub := r.Published(); pub != nil {
		pubTarget = resumeAvatarTarget(pub.Document)
	}
	if err := s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerResume,
		OwnerID:    r.GetID().String(),
		Field:      "published_doc",
		Protection: pubProt,
		OwnerTitle: title,
		OwnerHref:  "/admin/resumes",
	}, pubTarget, derefReason); err != nil {
		log.Warn().Err(err).Stringer("resume_id", r.GetID()).Msg("同步简历发布版素材引用失败")
	}
}

func (s *Service) syncResumeRevisionRef(ctx context.Context, rev *domainresume.Revision) {
	if s.mediaRefs == nil || rev == nil {
		return
	}
	snap := rev.Snapshot()
	if err := s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerResumeRevision,
		OwnerID:    rev.ID().String(),
		Field:      "doc_snapshot",
		Protection: domainupload.RefProtectionHistory,
		OwnerTitle: fmt.Sprintf("%s · 快照 #%d", snap.Title, rev.RevisionNo()),
		OwnerHref:  "/admin/resumes",
	}, resumeAvatarTarget(snap.Document), "简历快照创建"); err != nil {
		log.Warn().Err(err).Stringer("revision_id", rev.ID()).Msg("同步简历快照素材引用失败")
	}
}

// SetShareLinkRepository 绑定短链仓储以在工作区列表汇总有效分享链接数。
func (s *Service) SetShareLinkRepository(shares domainresume.ShareLinkRepository) {
	s.shares = shares
}

// NewService 构造简历应用服务。
func NewService(
	repo domainresume.Repository,
	revRepo domainresume.RevisionRepository,
	uow domainresume.UnitOfWork,
	users domainuser.UserRepository,
	settings domainsettings.SettingsStore,
	bus appshared.EventBus,
) *Service {
	return &Service{
		repo:     repo,
		revRepo:  revRepo,
		uow:      uow,
		users:    users,
		settings: settings,
		bus:      bus,
		now:      func() time.Time { return time.Now().UTC() },
	}
}

// ListMine 列出当前登录用户的全部简历摘要。
func (s *Service) ListMine(ctx context.Context, ownerIDStr string) ([]SummaryDTO, error) {
	ownerID, err := shared.ParseID(ownerIDStr)
	if err != nil {
		return nil, shared.Unauthorized("无效的用户会话")
	}
	list, err := s.repo.ListByOwner(ctx, ownerID)
	if err != nil {
		return nil, err
	}
	out := make([]SummaryDTO, 0, len(list))
	var shareCounts map[shared.ID]int64
	if s.shares != nil && len(list) > 0 {
		ids := make([]shared.ID, 0, len(list))
		for _, r := range list {
			ids = append(ids, r.GetID())
		}
		if counts, err := s.shares.CountActiveByResumeIDs(ctx, ids, s.now()); err == nil {
			shareCounts = counts
		}
	}
	for _, r := range list {
		dto := toSummaryDTO(r)
		if shareCounts != nil {
			dto.ActiveShareCount = shareCounts[r.GetID()]
		}
		out = append(out, dto)
	}
	return out, nil
}

// GetMyQuota 返回当前登录用户的简历份数与单用户配额上限。
func (s *Service) GetMyQuota(ctx context.Context, ownerIDStr string) (QuotaDTO, error) {
	ownerID, err := shared.ParseID(ownerIDStr)
	if err != nil {
		return QuotaDTO{}, shared.Unauthorized("无效的用户会话")
	}
	cfg, err := s.readSiteConfig(ctx)
	if err != nil {
		return QuotaDTO{}, err
	}
	count, err := s.repo.CountByOwner(ctx, ownerID)
	if err != nil {
		return QuotaDTO{}, err
	}
	return QuotaDTO{
		Count:      count,
		MaxPerUser: cfg.MaxPerUser,
	}, nil
}

// Create 为当前登录用户创建一份新简历（受单用户配额约束）。
//
// 新建空白简历（input.Document == nil）时，默认从用户个人资料预填姓名与本站头像。
func (s *Service) Create(ctx context.Context, input CreateInput) (DetailDTO, error) {
	ownerID, err := shared.ParseID(input.OwnerID)
	if err != nil {
		return DetailDTO{}, shared.Unauthorized("无效的用户会话")
	}
	// 资料查询使用独立仓储；先读完再开启配额事务，避免等待第二条数据库连接。
	var profile *domainuser.User
	if input.Document == nil && s.users != nil {
		profile, _ = s.users.FindByID(ctx, ownerID)
	}
	return s.createWithinQuota(ctx, ownerID, func(_ domainresume.Repository) (*domainresume.Resume, error) {
		doc := input.Document
		if profile != nil {
			cleanLocale, err := domainresume.ValidateLocale(input.Locale)
			if err != nil {
				return nil, err
			}
			prefilled := domainresume.DefaultDocument(cleanLocale)
			prefilled.Basics.Name = strings.TrimSpace(profile.DisplayName().String())
			if prefilled.Basics.Name == "" {
				prefilled.Basics.Name = profile.Username().String()
			}
			if avatar := strings.TrimSpace(profile.AvatarURL()); domainresume.IsAllowedAvatarURL(avatar) {
				prefilled.Basics.AvatarURL = avatar
			}
			doc = &prefilled
		}
		return domainresume.NewResume(ownerID, input.Title, input.Locale, input.TemplateID, doc, input.Theme, s.now())
	})
}

// Clone 复制本人已有简历的工作稿生成一份新简历（草稿态，不继承主简历标记）。
func (s *Service) Clone(ctx context.Context, ownerIDStr, resumeIDStr, newTitle string) (DetailDTO, error) {
	ownerID, resumeID, err := parseOwnerAndResumeID(ownerIDStr, resumeIDStr)
	if err != nil {
		return DetailDTO{}, err
	}
	return s.createWithinQuota(ctx, ownerID, func(repo domainresume.Repository) (*domainresume.Resume, error) {
		src, err := findOwnedFromRepo(ctx, repo, ownerID, resumeID)
		if err != nil {
			return nil, err
		}
		title := strings.TrimSpace(newTitle)
		if title == "" {
			title = src.Title() + " (副本)"
		}
		doc := src.DraftDoc()
		theme := src.ThemeConfig()
		return domainresume.NewResume(ownerID, title, src.Locale(), src.TemplateID(), &doc, &theme, s.now())
	})
}

// GetMine 获取本人指定简历的完整工作稿与发布状态。
func (s *Service) GetMine(ctx context.Context, ownerIDStr, resumeIDStr string) (DetailDTO, error) {
	ownerID, resumeID, err := parseOwnerAndResumeID(ownerIDStr, resumeIDStr)
	if err != nil {
		return DetailDTO{}, err
	}
	r, err := s.findOwned(ctx, ownerID, resumeID)
	if err != nil {
		return DetailDTO{}, err
	}
	return toDetailDTO(r), nil
}

// Save 保存本人简历工作稿（乐观锁校验，不改动线上发布版）。
func (s *Service) Save(ctx context.Context, input SaveInput) (DetailDTO, error) {
	ownerID, resumeID, err := parseOwnerAndResumeID(input.OwnerID, input.ResumeID)
	if err != nil {
		return DetailDTO{}, err
	}
	if input.ExpectedVersion < 1 {
		return DetailDTO{}, shared.BadRequest("expected_version 必须大于 0")
	}
	r, err := s.findOwned(ctx, ownerID, resumeID)
	if err != nil {
		return DetailDTO{}, err
	}
	if r.Version() != input.ExpectedVersion {
		return DetailDTO{}, domainresume.ErrVersionConflict
	}
	if err := r.SaveDraft(input.Title, input.Locale, input.TemplateID, input.ThemeConfig, input.DraftDoc, s.now()); err != nil {
		return DetailDTO{}, err
	}
	if err := s.repo.SaveDraftWithVersion(ctx, r, input.ExpectedVersion); err != nil {
		return DetailDTO{}, err
	}
	s.syncResumeRefs(ctx, r, false, "简历工作稿变更")
	return toDetailDTO(r), nil
}

// Delete 软删除本人简历；若为公开主简历则拒绝删除，防止误清公开入口。
func (s *Service) Delete(ctx context.Context, ownerIDStr, resumeIDStr string, expectedVersion int64) error {
	ownerID, resumeID, err := parseOwnerAndResumeID(ownerIDStr, resumeIDStr)
	if err != nil {
		return err
	}
	if expectedVersion < 1 {
		return shared.BadRequest("expected_version 必须大于 0")
	}
	r, err := s.findOwned(ctx, ownerID, resumeID)
	if err != nil {
		return err
	}
	if r.Version() != expectedVersion {
		return domainresume.ErrVersionConflict
	}
	if r.IsPrimaryPublic() {
		return domainresume.ErrCannotDeletePrimary
	}
	if err := s.repo.SoftDelete(ctx, resumeID, expectedVersion); err != nil {
		return err
	}
	s.syncResumeRefs(ctx, r, true, "简历软删除")
	return nil
}

// Publish 校验工作稿并原子发布，同时生成一条不可变历史快照并清理超限旧快照。
func (s *Service) Publish(ctx context.Context, input PublishInput) (DetailDTO, error) {
	ownerID, resumeID, err := parseOwnerAndResumeID(input.OwnerID, input.ResumeID)
	if err != nil {
		return DetailDTO{}, err
	}
	if input.ExpectedVersion < 1 {
		return DetailDTO{}, shared.BadRequest("expected_version 必须大于 0")
	}

	var updated *domainresume.Resume
	var createdRev *domainresume.Revision
	err = s.uow.WithinTransaction(ctx, func(txCtx context.Context, repo domainresume.Repository, revRepo domainresume.RevisionRepository, _ domainresume.ShareLinkRepository) error {
		r, findErr := findOwnedFromRepo(txCtx, repo, ownerID, resumeID)
		if findErr != nil {
			return findErr
		}
		if r.Version() != input.ExpectedVersion {
			return domainresume.ErrVersionConflict
		}
		nextNo, noErr := revRepo.NextRevisionNo(txCtx, resumeID)
		if noErr != nil {
			return noErr
		}
		rev, pubErr := r.Publish(nextNo, input.Note, s.now())
		if pubErr != nil {
			return pubErr
		}
		if saveErr := repo.SaveWithVersion(txCtx, r, input.ExpectedVersion); saveErr != nil {
			return saveErr
		}
		if revErr := revRepo.Create(txCtx, rev); revErr != nil {
			return revErr
		}
		if pruneErr := revRepo.PruneOld(txCtx, resumeID, domainresume.MaxRevisionsPerResume); pruneErr != nil {
			return pruneErr
		}
		updated = r
		createdRev = rev
		return nil
	})
	if err != nil {
		return DetailDTO{}, err
	}
	s.syncResumeRefs(ctx, updated, false, "简历发布")
	s.syncResumeRevisionRef(ctx, createdRev)
	return toDetailDTO(updated), nil
}

// SetPrimary 原子设置或取消本人公开主简历，并可选更新公开脱敏策略与 PDF 开关。
func (s *Service) SetPrimary(ctx context.Context, input SetPrimaryInput) (DetailDTO, error) {
	ownerID, resumeID, err := parseOwnerAndResumeID(input.OwnerID, input.ResumeID)
	if err != nil {
		return DetailDTO{}, err
	}
	if input.ExpectedVersion < 1 {
		return DetailDTO{}, shared.BadRequest("expected_version 必须大于 0")
	}

	var updated *domainresume.Resume
	err = s.uow.WithinTransaction(ctx, func(txCtx context.Context, repo domainresume.Repository, _ domainresume.RevisionRepository, _ domainresume.ShareLinkRepository) error {
		r, findErr := findOwnedFromRepo(txCtx, repo, ownerID, resumeID)
		if findErr != nil {
			return findErr
		}
		if r.Version() != input.ExpectedVersion {
			return domainresume.ErrVersionConflict
		}
		if setErr := r.SetPrimaryPublic(input.Enabled, input.PublicPrivacyMask, input.PublicAllowPDF, s.now()); setErr != nil {
			return setErr
		}
		if input.Enabled {
			if clearErr := repo.ClearPrimaryPublicByOwner(txCtx, ownerID, resumeID); clearErr != nil {
				return clearErr
			}
		}
		if saveErr := repo.SaveWithVersion(txCtx, r, input.ExpectedVersion); saveErr != nil {
			return saveErr
		}
		updated = r
		return nil
	})
	if err != nil {
		return DetailDTO{}, err
	}
	return toDetailDTO(updated), nil
}

// ListRevisions 列出本人指定简历的历史发布快照。
func (s *Service) ListRevisions(ctx context.Context, ownerIDStr, resumeIDStr string) ([]RevisionDTO, error) {
	ownerID, resumeID, err := parseOwnerAndResumeID(ownerIDStr, resumeIDStr)
	if err != nil {
		return nil, err
	}
	if _, err := s.findOwned(ctx, ownerID, resumeID); err != nil {
		return nil, err
	}
	revs, err := s.revRepo.ListByResume(ctx, resumeID, domainresume.MaxRevisionsPerResume)
	if err != nil {
		return nil, err
	}
	out := make([]RevisionDTO, 0, len(revs))
	for _, rv := range revs {
		out = append(out, toRevisionDTO(rv))
	}
	return out, nil
}

// RestoreRevision 将指定历史快照恢复到当前工作稿（需乐观锁校验，不改动线上发布版）。
func (s *Service) RestoreRevision(ctx context.Context, ownerIDStr, resumeIDStr, revIDStr string, expectedVersion int64) (DetailDTO, error) {
	ownerID, resumeID, err := parseOwnerAndResumeID(ownerIDStr, resumeIDStr)
	if err != nil {
		return DetailDTO{}, err
	}
	revID, err := shared.ParseID(revIDStr)
	if err != nil {
		return DetailDTO{}, domainresume.ErrRevisionNotFound
	}
	if expectedVersion < 1 {
		return DetailDTO{}, shared.BadRequest("expected_version 必须大于 0")
	}

	r, err := s.findOwned(ctx, ownerID, resumeID)
	if err != nil {
		return DetailDTO{}, err
	}
	if r.Version() != expectedVersion {
		return DetailDTO{}, domainresume.ErrVersionConflict
	}
	rev, err := s.revRepo.FindByID(ctx, resumeID, revID)
	if err != nil {
		return DetailDTO{}, err
	}
	r.RestoreFromRevision(rev, s.now())
	if err := s.repo.SaveDraftWithVersion(ctx, r, expectedVersion); err != nil {
		return DetailDTO{}, err
	}
	s.syncResumeRefs(ctx, r, false, "恢复简历历史版本")
	return toDetailDTO(r), nil
}

// ExportJSON 导出本人简历的标准 Schema v1 JSON 备份（target 支持 draft/published，默认 draft）。
func (s *Service) ExportJSON(ctx context.Context, ownerIDStr, resumeIDStr, target string) (ExportJSONDTO, error) {
	ownerID, resumeID, err := parseOwnerAndResumeID(ownerIDStr, resumeIDStr)
	if err != nil {
		return ExportJSONDTO{}, err
	}
	r, err := s.findOwned(ctx, ownerID, resumeID)
	if err != nil {
		return ExportJSONDTO{}, err
	}
	snapshot := domainresume.Snapshot{Presentation: r.DraftPresentation(), Document: r.DraftDoc()}
	if strings.EqualFold(strings.TrimSpace(target), "published") {
		if !r.IsPublished() {
			return ExportJSONDTO{}, domainresume.ErrNotPublished
		}
		snapshot = *r.Published()
	}
	return ExportJSONDTO{
		SchemaVersion: domainresume.CurrentSchemaVersion,
		ExportedAt:    s.now().Format(time.RFC3339),
		Title:         snapshot.Title,
		Locale:        snapshot.Locale,
		TemplateID:    snapshot.TemplateID,
		ThemeConfig:   snapshot.ThemeConfig,
		Document:      snapshot.Document,
	}, nil
}

// ImportJSON 从标准 Schema v1 JSON 导入并创建一份新的简历草稿。
func (s *Service) ImportJSON(ctx context.Context, ownerIDStr string, payload ExportJSONDTO) (DetailDTO, error) {
	if payload.SchemaVersion != 0 && payload.SchemaVersion != domainresume.CurrentSchemaVersion {
		return DetailDTO{}, shared.Validation("不支持的简历导入 JSON 版本，仅支持 schema_version=1")
	}
	doc := payload.Document
	if doc.SchemaVersion == 0 {
		doc.SchemaVersion = domainresume.CurrentSchemaVersion
	}
	theme := payload.ThemeConfig
	return s.Create(ctx, CreateInput{
		OwnerID:    ownerIDStr,
		Title:      payload.Title,
		Locale:     payload.Locale,
		TemplateID: payload.TemplateID,
		Theme:      &theme,
		Document:   &doc,
	})
}

// GetPublicByUsername 查询指定用户的公开主简历（仅返回发布态且已完成服务端隐私脱敏）。
func (s *Service) GetPublicByUsername(ctx context.Context, rawUsername string) (PublicResumeDTO, error) {
	username, err := domainuser.ParseUsername(strings.TrimSpace(rawUsername))
	if err != nil {
		return PublicResumeDTO{}, domainresume.ErrPublicNotFound
	}
	u, err := s.users.FindByUsername(ctx, username)
	if err != nil {
		if errors.Is(err, domainuser.ErrNotFound) {
			return PublicResumeDTO{}, domainresume.ErrPublicNotFound
		}
		return PublicResumeDTO{}, err
	}
	if !u.CanLogin() {
		return PublicResumeDTO{}, domainresume.ErrPublicNotFound
	}
	r, err := s.repo.FindPrimaryPublicByOwner(ctx, u.GetID())
	if err != nil {
		if errors.Is(err, domainresume.ErrNotFound) || errors.Is(err, domainresume.ErrPublicNotFound) {
			return PublicResumeDTO{}, domainresume.ErrPublicNotFound
		}
		return PublicResumeDTO{}, err
	}
	maskedDoc := r.PublicView()
	if maskedDoc == nil {
		return PublicResumeDTO{}, domainresume.ErrPublicNotFound
	}
	pub := r.Published()
	publishedAt := r.PublishedAt().UTC()
	return PublicResumeDTO{
		ID:          r.GetID().String(),
		Title:       pub.Title,
		Locale:      pub.Locale,
		TemplateID:  pub.TemplateID,
		ThemeConfig: pub.ThemeConfig,
		Document:    *maskedDoc,
		AllowPDF:    r.PublicAllowPDF(),
		PublishedAt: publishedAt.Format(time.RFC3339),
		UpdatedAt:   publishedAt,
		Owner:       buildPublicOwnerDTO(u),
	}, nil
}

// GetSiteDefaultPublic 读取后台配置的站点 /resume 默认公开主简历。
func (s *Service) GetSiteDefaultPublic(ctx context.Context) (PublicResumeDTO, error) {
	cfg, err := s.readSiteConfig(ctx)
	if err != nil {
		return PublicResumeDTO{}, err
	}
	if cfg.DefaultUsername == "" {
		return PublicResumeDTO{}, domainresume.ErrPublicNotFound
	}
	return s.GetPublicByUsername(ctx, cfg.DefaultUsername)
}

// AdminGetSettings 获取后台简历治理配置。
func (s *Service) AdminGetSettings(ctx context.Context) (AdminSettingsDTO, error) {
	cfg, err := s.readSiteConfig(ctx)
	if err != nil {
		return AdminSettingsDTO{}, err
	}
	return AdminSettingsDTO{
		DefaultUsername: cfg.DefaultUsername,
		MaxPerUser:      cfg.MaxPerUser,
	}, nil
}

// AdminUpdateSettings 更新站点默认 /resume 绑定用户及单用户最大配额，并在发生变更时记录审计事件。
func (s *Service) AdminUpdateSettings(ctx context.Context, input UpdateAdminSettingsInput) (AdminSettingsDTO, error) {
	if s.settings == nil {
		return AdminSettingsDTO{}, shared.Internal("站点配置存储未初始化", nil)
	}
	before, err := s.readSiteConfig(ctx)
	if err != nil {
		return AdminSettingsDTO{}, err
	}
	kvs := make(map[string]string, 2)
	if input.DefaultUsername != nil {
		trimmed := strings.TrimSpace(*input.DefaultUsername)
		if trimmed != "" {
			uname, err := domainuser.ParseUsername(trimmed)
			if err != nil {
				return AdminSettingsDTO{}, shared.Validation("默认绑定的用户名格式无效")
			}
			u, err := s.users.FindByUsername(ctx, uname)
			if err != nil {
				if errors.Is(err, domainuser.ErrNotFound) {
					return AdminSettingsDTO{}, shared.Validation("指定绑定的用户不存在")
				}
				return AdminSettingsDTO{}, err
			}
			if !u.CanLogin() {
				return AdminSettingsDTO{}, shared.Validation("无法绑定已禁用或已注销的用户")
			}
			trimmed = u.Username().String()
		}
		kvs[domainresume.SettingKeyDefaultUsername] = trimmed
	}
	if input.MaxPerUser != nil {
		if *input.MaxPerUser < 1 || *input.MaxPerUser > domainresume.MaxAllowedQuota {
			return AdminSettingsDTO{}, shared.Validation("单用户简历配额需在 1 到 100 之间")
		}
		kvs[domainresume.SettingKeyMaxPerUser] = strconv.Itoa(*input.MaxPerUser)
	}
	if len(kvs) > 0 {
		if err := s.settings.UpsertMany(ctx, kvs); err != nil {
			return AdminSettingsDTO{}, shared.Internal("保存简历治理配置失败", err)
		}
	}
	after, err := s.AdminGetSettings(ctx)
	if err != nil {
		return AdminSettingsDTO{}, err
	}
	if s.bus != nil && (before.DefaultUsername != after.DefaultUsername || before.MaxPerUser != after.MaxPerUser) {
		evt := domainresume.NewResumeSettingsUpdated(
			before.DefaultUsername, after.DefaultUsername,
			before.MaxPerUser, after.MaxPerUser,
		)
		_ = s.bus.Publish(ctx, []shared.DomainEvent{evt})
	}
	return after, nil
}

// AdminListPublic 分页列出全站当前已设为公开主简历的条目，供治理巡检。
func (s *Service) AdminListPublic(ctx context.Context, search string, q shared.PageQuery) (shared.PageResult[AdminPublicResumeDTO], error) {
	page, err := s.repo.FindPublicPage(ctx, strings.TrimSpace(search), q)
	if err != nil {
		return shared.PageResult[AdminPublicResumeDTO]{}, err
	}
	ownerIDs := make([]shared.ID, 0, len(page.Items))
	seen := make(map[shared.ID]bool, len(page.Items))
	for _, r := range page.Items {
		if !seen[r.OwnerID()] {
			seen[r.OwnerID()] = true
			ownerIDs = append(ownerIDs, r.OwnerID())
		}
	}
	ownerMap := make(map[shared.ID]*domainuser.User, len(ownerIDs))
	if len(ownerIDs) > 0 && s.users != nil {
		users, uErr := s.users.FindByIDsForDisplay(ctx, ownerIDs)
		if uErr != nil {
			return shared.PageResult[AdminPublicResumeDTO]{}, uErr
		}
		for _, u := range users {
			ownerMap[u.GetID()] = u
		}
	}

	now := s.now()
	var activeShareMap map[shared.ID]int64
	if s.shares != nil && len(page.Items) > 0 {
		ids := make([]shared.ID, 0, len(page.Items))
		for _, r := range page.Items {
			ids = append(ids, r.GetID())
		}
		if m, mErr := s.shares.CountActiveByResumeIDs(ctx, ids, now); mErr == nil {
			activeShareMap = m
		}
	}

	items := make([]AdminPublicResumeDTO, 0, len(page.Items))
	for _, r := range page.Items {
		var owner PublicOwnerDTO
		if u, ok := ownerMap[r.OwnerID()]; ok {
			owner = buildPublicOwnerDTO(u)
		}
		pub := r.Published()
		var shareViews, shareDownloads int64
		if s.shares != nil {
			if links, lErr := s.shares.ListByResume(ctx, r.GetID()); lErr == nil {
				for _, lk := range links {
					shareViews += lk.ViewCount()
					shareDownloads += lk.DownloadCount()
				}
			}
		}
		items = append(items, AdminPublicResumeDTO{
			ID:                 r.GetID().String(),
			Title:              pub.Title,
			Locale:             pub.Locale,
			TemplateID:         pub.TemplateID,
			PublicAllowPDF:     r.PublicAllowPDF(),
			ActiveShareCount:   activeShareMap[r.GetID()],
			ShareViewCount:     shareViews,
			ShareDownloadCount: shareDownloads,
			PublishedAt:        formatOptTime(r.PublishedAt()),
			UpdatedAt:          *r.PublishedAt(),
			Owner:              owner,
			OwnerID:            r.OwnerID().String(),
		})
	}
	return shared.NewPageResult(q.Normalize(), items, page.Total), nil
}

// AdminGetMemberDetail 返回指定成员的简历与私密短链治理详情（只暴露标题、状态与统计，不含正文）。
func (s *Service) AdminGetMemberDetail(ctx context.Context, userIDStr string) (AdminMemberDetailDTO, error) {
	ownerID, err := shared.ParseID(userIDStr)
	if err != nil {
		return AdminMemberDetailDTO{}, domainuser.ErrNotFound
	}
	u, err := s.users.FindByID(ctx, ownerID)
	if err != nil {
		return AdminMemberDetailDTO{}, err
	}
	cfg, err := s.readSiteConfig(ctx)
	if err != nil {
		return AdminMemberDetailDTO{}, err
	}
	list, err := s.repo.ListByOwner(ctx, ownerID)
	if err != nil {
		return AdminMemberDetailDTO{}, err
	}
	resumes := make([]AdminMemberResumeMetaDTO, 0, len(list))
	for _, r := range list {
		title := r.Title()
		tplID := r.TemplateID()
		if pub := r.Published(); pub != nil && r.IsPrimaryPublic() {
			title = pub.Title
			tplID = pub.TemplateID
		}
		resumes = append(resumes, AdminMemberResumeMetaDTO{
			ID:              r.GetID().String(),
			Title:           title,
			TemplateID:      tplID,
			IsPublished:     r.IsPublished(),
			IsPrimaryPublic: r.IsPrimaryPublic(),
			PublicAllowPDF:  r.PublicAllowPDF(),
			PublishedAt:     formatOptTime(r.PublishedAt()),
			UpdatedAt:       r.UpdatedAt(),
		})
	}

	now := s.now()
	shareItems := []AdminMemberShareMetaDTO{}
	var activeShareCount int64
	if s.shares != nil {
		if links, lErr := s.shares.ListByOwner(ctx, ownerID); lErr == nil {
			shareItems = make([]AdminMemberShareMetaDTO, 0, len(links))
			for _, lk := range links {
				active := lk.IsActive(now)
				if active {
					activeShareCount++
				}
				shareItems = append(shareItems, AdminMemberShareMetaDTO{
					ID:             lk.ID().String(),
					ResumeID:       lk.ResumeID().String(),
					TokenPreview:   redactShareToken(lk.Token()),
					Label:          lk.Label(),
					HasPasscode:    lk.HasPasscode(),
					AllowPDF:       lk.AllowPDF(),
					IsActive:       active,
					ExpiresAt:      formatOptTime(lk.ExpiresAt()),
					RevokedAt:      formatOptTime(lk.RevokedAt()),
					ViewCount:      lk.ViewCount(),
					DownloadCount:  lk.DownloadCount(),
					LastAccessedAt: formatOptTime(lk.LastAccessedAt()),
				})
			}
		}
	}

	return AdminMemberDetailDTO{
		Owner:            buildPublicOwnerDTO(u),
		OwnerID:          ownerID.String(),
		MaxPerUser:       cfg.MaxPerUser,
		Resumes:          resumes,
		ShareLinks:       shareItems,
		ActiveShareCount: activeShareCount,
	}, nil
}

// redactShareToken 将私密短链令牌脱敏为不可复原的前缀预览，避免只读治理权限（resume:view）泄露可访问的 bearer token。
func redactShareToken(token string) string {
	cleaned := strings.TrimSpace(token)
	if len(cleaned) < 8 {
		return "••••"
	}
	return cleaned[:4] + "••••"
}

// AdminUnpublish 管理员紧急下架某份违规公开简历，同事务停用其全部私密短链并发布审计事件。
func (s *Service) AdminUnpublish(ctx context.Context, resumeIDStr, reason string) error {
	resumeID, err := shared.ParseID(resumeIDStr)
	if err != nil {
		return domainresume.ErrNotFound
	}
	now := s.now()
	var updated *domainresume.Resume
	err = s.uow.WithinTransaction(ctx, func(txCtx context.Context, repo domainresume.Repository, _ domainresume.RevisionRepository, shareRepo domainresume.ShareLinkRepository) error {
		r, findErr := repo.FindByID(txCtx, resumeID)
		if findErr != nil {
			return findErr
		}
		expectedVersion := r.Version()
		if unpubErr := r.UnpublishByAdmin(reason, now); unpubErr != nil {
			return unpubErr
		}
		if saveErr := repo.SaveWithVersion(txCtx, r, expectedVersion); saveErr != nil {
			return saveErr
		}
		// 下架公开主简历时在同一事务内停用该简历名下全部私密分享短链（恢复公开不会自动恢复短链）；
		// 若短链吊销失败，事务整体回滚并返回错误，避免出现已下架但旧短链可在重发后复活的半完成状态。
		if s.shares != nil && shareRepo != nil {
			if _, revErr := shareRepo.RevokeAllByResume(txCtx, resumeID, now); revErr != nil {
				return shared.Internal("停用简历私密分享短链失败", revErr)
			}
		}
		updated = r
		return nil
	})
	if err != nil {
		return err
	}
	s.syncResumeRefs(ctx, updated, false, "管理员下架简历")
	if s.bus != nil && updated != nil {
		if events := updated.PullEvents(); len(events) > 0 {
			_ = s.bus.Publish(ctx, events)
		}
	}
	return nil
}

func (s *Service) createWithinQuota(ctx context.Context, ownerID shared.ID, build func(domainresume.Repository) (*domainresume.Resume, error)) (DetailDTO, error) {
	cfg, err := s.readSiteConfig(ctx)
	if err != nil {
		return DetailDTO{}, err
	}
	var entity *domainresume.Resume
	err = s.uow.WithinCreationQuota(ctx, ownerID, cfg.MaxPerUser, func(repo domainresume.Repository) error {
		r, err := build(repo)
		if err != nil {
			return err
		}
		entity = r
		return repo.Create(ctx, r)
	})
	if err != nil {
		return DetailDTO{}, err
	}
	s.syncResumeRefs(ctx, entity, false, "创建简历")
	return toDetailDTO(entity), nil
}

func (s *Service) readSiteConfig(ctx context.Context) (domainresume.SiteConfig, error) {
	cfg := domainresume.SiteConfig{
		MaxPerUser: domainresume.DefaultMaxPerUser,
	}
	if s.settings == nil {
		return cfg, nil
	}
	m, err := s.settings.GetAll(ctx)
	if err != nil {
		return cfg, shared.Internal("读取简历配置失败", err)
	}
	cfg.DefaultUsername = strings.TrimSpace(m[domainresume.SettingKeyDefaultUsername])
	if raw := strings.TrimSpace(m[domainresume.SettingKeyMaxPerUser]); raw != "" {
		if v, convErr := strconv.Atoi(raw); convErr == nil && v >= 1 && v <= domainresume.MaxAllowedQuota {
			cfg.MaxPerUser = v
		}
	}
	return cfg, nil
}

func (s *Service) findOwned(ctx context.Context, ownerID, resumeID shared.ID) (*domainresume.Resume, error) {
	return findOwnedFromRepo(ctx, s.repo, ownerID, resumeID)
}

func findOwnedFromRepo(ctx context.Context, repo domainresume.Repository, ownerID, resumeID shared.ID) (*domainresume.Resume, error) {
	r, err := repo.FindByID(ctx, resumeID)
	if err != nil {
		return nil, err
	}
	if !r.OwnerID().Equal(ownerID) {
		return nil, domainresume.ErrNotFound
	}
	return r, nil
}

func parseOwnerAndResumeID(ownerIDStr, resumeIDStr string) (shared.ID, shared.ID, error) {
	ownerID, err := shared.ParseID(ownerIDStr)
	if err != nil {
		return shared.ID{}, shared.ID{}, shared.Unauthorized("无效的用户会话")
	}
	resumeID, err := shared.ParseID(resumeIDStr)
	if err != nil {
		return shared.ID{}, shared.ID{}, domainresume.ErrNotFound
	}
	return ownerID, resumeID, nil
}

func buildPublicOwnerDTO(u *domainuser.User) PublicOwnerDTO {
	if u == nil {
		return PublicOwnerDTO{}
	}
	display := u.DisplayName().String()
	if display == "" {
		display = u.Username().String()
	}
	return PublicOwnerDTO{
		Username:    u.Username().String(),
		DisplayName: display,
		AvatarURL:   u.AvatarURL(),
	}
}
