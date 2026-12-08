// Package moderation 提供内容风控后台管理与试测沙箱的 HTTP 处理器。
package moderation

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/go-playground/validator/v10"

	appmod "violet-api/internal/application/moderation"
	domain "violet-api/internal/domain/moderation"
	"violet-api/internal/interfaces/http/response"
)

type moderationService interface {
	ListScenePolicies(ctx context.Context) ([]appmod.ScenePolicyView, error)
	UpdateScenePolicy(ctx context.Context, p domain.ScenePolicy) (appmod.ScenePolicyView, error)
	ListTerms(ctx context.Context, filter domain.TermFilter) ([]domain.Term, error)
	CreateTerm(ctx context.Context, in appmod.CreateTermInput) (domain.Term, error)
	UpdateTerm(ctx context.Context, in appmod.UpdateTermInput) (domain.Term, error)
	DeleteTerm(ctx context.Context, id string) error
	ResetBuiltinTerms(ctx context.Context) (appmod.ImportTermsResult, error)
	ImportTerms(ctx context.Context, in appmod.ImportTermsInput) (appmod.ImportTermsResult, error)
	ExportTerms(ctx context.Context, format string, filter domain.TermFilter) (string, string, error)
	ListBlacklist(ctx context.Context, filter domain.BlacklistFilter) ([]domain.BlacklistEntry, error)
	CreateBlacklistEntry(ctx context.Context, in appmod.CreateBlacklistInput) (domain.BlacklistEntry, error)
	UpdateBlacklistEntry(ctx context.Context, in appmod.UpdateBlacklistInput) (domain.BlacklistEntry, error)
	DeleteBlacklistEntry(ctx context.Context, id string) error
	TestEvaluate(ctx context.Context, in domain.CheckInput) (domain.Decision, error)
}

// Handler 内容风控管理 HTTP 处理器。
type Handler struct {
	svc      moderationService
	validate *validator.Validate
}

func NewHandler(svc *appmod.Service) *Handler {
	return &Handler{svc: svc, validate: validator.New()}
}

// ListPolicies 列出已接入业务的场景策略与合法动作。
func (h *Handler) ListPolicies(w http.ResponseWriter, r *http.Request) {
	items, err := h.svc.ListScenePolicies(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, items)
}

type updatePolicyRequest struct {
	Enabled                bool          `json:"enabled"`
	ExemptAdmin            bool          `json:"exempt_admin"`
	ProhibitedAction       domain.Action `json:"prohibited_action" validate:"required"`
	SensitiveAction        domain.Action `json:"sensitive_action" validate:"required"`
	MildAction             domain.Action `json:"mild_action" validate:"required"`
	AdAction               domain.Action `json:"ad_action" validate:"required"`
	BlacklistAction        domain.Action `json:"blacklist_action" validate:"required"`
	MaxLinks               int           `json:"max_links"`
	TrustApprovedThreshold int           `json:"trust_approved_threshold"`
	LLMEnabled             bool          `json:"llm_enabled"`
	LLMFallbackAction      domain.Action `json:"llm_fallback_action" validate:"required"`
}

// UpdatePolicy 更新单个场景的风控策略。
func (h *Handler) UpdatePolicy(w http.ResponseWriter, r *http.Request) {
	scene := domain.Scene(r.PathValue("scene"))
	var req updatePolicyRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	updated, err := h.svc.UpdateScenePolicy(r.Context(), domain.ScenePolicy{
		Scene:                  scene,
		Enabled:                req.Enabled,
		ExemptAdmin:            req.ExemptAdmin,
		ProhibitedAction:       req.ProhibitedAction,
		SensitiveAction:        req.SensitiveAction,
		MildAction:             req.MildAction,
		AdAction:               req.AdAction,
		BlacklistAction:        req.BlacklistAction,
		MaxLinks:               req.MaxLinks,
		TrustApprovedThreshold: req.TrustApprovedThreshold,
		LLMEnabled:             req.LLMEnabled,
		LLMFallbackAction:      req.LLMFallbackAction,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, updated)
}

type termResponse struct {
	*domain.Term
	ID string `json:"id"`
}

func termView(term *domain.Term) termResponse {
	return termResponse{Term: term, ID: term.ID.String()}
}

// ListTerms 列出词库、白名单与正则规则。
func (h *Handler) ListTerms(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	items, err := h.svc.ListTerms(r.Context(), domain.TermFilter{
		Kind:     domain.TermKind(q.Get("kind")),
		Category: domain.TermCategory(q.Get("category")),
		Source:   domain.TermSource(q.Get("source")),
		Query:    q.Get("q"),
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	out := make([]termResponse, len(items))
	for i := range items {
		out[i] = termView(&items[i])
	}
	response.RespondOK(w, out)
}

type createTermRequest struct {
	Kind     domain.TermKind     `json:"kind" validate:"required"`
	Pattern  string              `json:"pattern" validate:"required"`
	Category domain.TermCategory `json:"category"`
	Severity domain.TermSeverity `json:"severity"`
	Enabled  *bool               `json:"enabled"`
	Note     string              `json:"note"`
}

// CreateTerm 新增词条/白名单/正则。
func (h *Handler) CreateTerm(w http.ResponseWriter, r *http.Request) {
	var req createTermRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	item, err := h.svc.CreateTerm(r.Context(), appmod.CreateTermInput{
		Kind:     req.Kind,
		Pattern:  req.Pattern,
		Category: req.Category,
		Severity: req.Severity,
		Enabled:  req.Enabled,
		Note:     req.Note,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, termView(&item))
}

type updateTermRequest struct {
	Pattern  *string              `json:"pattern"`
	Category *domain.TermCategory `json:"category"`
	Severity *domain.TermSeverity `json:"severity"`
	Enabled  *bool                `json:"enabled"`
	Note     *string              `json:"note"`
}

// UpdateTerm 修改词条。
func (h *Handler) UpdateTerm(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var req updateTermRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	item, err := h.svc.UpdateTerm(r.Context(), appmod.UpdateTermInput{
		ID:       id,
		Pattern:  req.Pattern,
		Category: req.Category,
		Severity: req.Severity,
		Enabled:  req.Enabled,
		Note:     req.Note,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, termView(&item))
}

// DeleteTerm 删除词条。
func (h *Handler) DeleteTerm(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.DeleteTerm(r.Context(), r.PathValue("id")); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "规则已删除")
}

type importTermsRequest struct {
	Format          string              `json:"format"`
	Content         string              `json:"content" validate:"required"`
	DefaultKind     domain.TermKind     `json:"default_kind"`
	DefaultCategory domain.TermCategory `json:"default_category"`
	DefaultSeverity domain.TermSeverity `json:"default_severity"`
}

// ImportTerms 批量导入 TXT / CSV 词库。
func (h *Handler) ImportTerms(w http.ResponseWriter, r *http.Request) {
	var req importTermsRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	res, err := h.svc.ImportTerms(r.Context(), appmod.ImportTermsInput{
		Format:          req.Format,
		Content:         req.Content,
		DefaultKind:     req.DefaultKind,
		DefaultCategory: req.DefaultCategory,
		DefaultSeverity: req.DefaultSeverity,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, res)
}

// ExportTerms 导出词库（TXT / CSV）。
func (h *Handler) ExportTerms(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	format := q.Get("format")
	if format == "" {
		format = "csv"
	}
	body, contentType, err := h.svc.ExportTerms(r.Context(), format, domain.TermFilter{
		Kind:     domain.TermKind(q.Get("kind")),
		Category: domain.TermCategory(q.Get("category")),
		Source:   domain.TermSource(q.Get("source")),
		Query:    q.Get("q"),
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	ext := "csv"
	if format == "txt" {
		ext = "txt"
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Disposition", `attachment; filename="moderation-terms.`+ext+`"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(body))
}

// ResetBuiltinTerms 恢复缺失或停用的内置基础种子规则。
func (h *Handler) ResetBuiltinTerms(w http.ResponseWriter, r *http.Request) {
	res, err := h.svc.ResetBuiltinTerms(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, res)
}

type blacklistResponse struct {
	*domain.BlacklistEntry
	ID string `json:"id"`
}

func blacklistView(entry *domain.BlacklistEntry) blacklistResponse {
	return blacklistResponse{BlacklistEntry: entry, ID: entry.ID.String()}
}

// ListBlacklist 列出黑名单条目。
func (h *Handler) ListBlacklist(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	items, err := h.svc.ListBlacklist(r.Context(), domain.BlacklistFilter{
		Kind:  domain.BlacklistKind(q.Get("kind")),
		Query: q.Get("q"),
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	out := make([]blacklistResponse, len(items))
	for i := range items {
		out[i] = blacklistView(&items[i])
	}
	response.RespondOK(w, out)
}

type createBlacklistRequest struct {
	Kind    domain.BlacklistKind `json:"kind" validate:"required"`
	Value   string               `json:"value" validate:"required"`
	Reason  string               `json:"reason"`
	Enabled *bool                `json:"enabled"`
}

// CreateBlacklist 新增黑名单条目。
func (h *Handler) CreateBlacklist(w http.ResponseWriter, r *http.Request) {
	var req createBlacklistRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	entry, err := h.svc.CreateBlacklistEntry(r.Context(), appmod.CreateBlacklistInput{
		Kind:    req.Kind,
		Value:   req.Value,
		Reason:  req.Reason,
		Enabled: req.Enabled,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, blacklistView(&entry))
}

type updateBlacklistRequest struct {
	Value   *string `json:"value"`
	Reason  *string `json:"reason"`
	Enabled *bool   `json:"enabled"`
}

// UpdateBlacklist 修改黑名单条目。
func (h *Handler) UpdateBlacklist(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var req updateBlacklistRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	entry, err := h.svc.UpdateBlacklistEntry(r.Context(), appmod.UpdateBlacklistInput{
		ID:      id,
		Value:   req.Value,
		Reason:  req.Reason,
		Enabled: req.Enabled,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, blacklistView(&entry))
}

// DeleteBlacklist 删除黑名单条目。
func (h *Handler) DeleteBlacklist(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.DeleteBlacklistEntry(r.Context(), r.PathValue("id")); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "黑名单条目已删除")
}

type testEvaluateRequest struct {
	Scene         domain.Scene      `json:"scene" validate:"required"`
	Text          string            `json:"text"`
	Fields        map[string]string `json:"fields"`
	Links         []string          `json:"links"`
	Email         string            `json:"email"`
	IPHash        string            `json:"ip_hash"`
	Exempt        bool              `json:"exempt"`
	ApprovedCount int64             `json:"approved_count"`
}

// TestEvaluate 在线试测沙箱：不写入数据，实时返回命中规则与最终动作。
func (h *Handler) TestEvaluate(w http.ResponseWriter, r *http.Request) {
	var req testEvaluateRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.validate.Struct(req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	fields := req.Fields
	if len(fields) == 0 && req.Text != "" {
		fields = map[string]string{"body": req.Text}
	}
	actor := domain.ActorContext{
		Exempt:        req.Exempt,
		Email:         req.Email,
		IPHash:        req.IPHash,
		ApprovedCount: req.ApprovedCount,
	}
	if req.ApprovedCount > 0 {
		actor.UserID = "sandbox-user"
	}
	decision, err := h.svc.TestEvaluate(r.Context(), domain.CheckInput{
		Scene:  req.Scene,
		Fields: fields,
		Links:  req.Links,
		Actor:  actor,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, decision)
}
