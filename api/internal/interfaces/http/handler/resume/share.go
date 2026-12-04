package resume

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	appresume "violet-api/internal/application/resume"
	domainresume "violet-api/internal/domain/resume"
	"violet-api/internal/domain/shared"
	ifmw "violet-api/internal/interfaces/http/middleware"
	"violet-api/internal/interfaces/http/response"
	"violet-api/internal/middleware"
)

type resumeShareService interface {
	ListShares(ctx context.Context, ownerID, resumeID string) ([]appresume.ShareLinkDTO, error)
	CreateShare(ctx context.Context, input appresume.CreateShareInput) (appresume.ShareLinkDTO, error)
	UpdateShare(ctx context.Context, input appresume.UpdateShareInput) (appresume.ShareLinkDTO, error)
	RevokeShare(ctx context.Context, ownerID, resumeID, shareID string) error
	GetSharedResume(ctx context.Context, token, proofCookie string) (appresume.SharedResumeDTO, error)
	VerifySharedPasscode(ctx context.Context, token, passcode string) (appresume.ShareCookieSpec, error)
	ResolveAuthorizedForPDF(ctx context.Context, token, proofCookie string) (*domainresume.ShareLink, *domainresume.Resume, error)
}

type createShareRequest struct {
	Label       string                    `json:"label"`
	Passcode    string                    `json:"passcode"` // 空串表示不设访问码；非空需 4–64 字符
	PrivacyMask *domainresume.PrivacyMask `json:"privacy_mask"`
	AllowPDF    *bool                     `json:"allow_pdf"` // 省略默认 true
	// ExpiresAt 显式过期时间（RFC3339），同时传入时优先于 ExpiresInDays；两者均空表示永不过期。
	ExpiresAt *string `json:"expires_at"`
	// ExpiresInDays 便捷有效天数（1–3650），按当前 UTC 时间往后推算。
	ExpiresInDays *int `json:"expires_in_days"`
}

type updateShareRequest struct {
	Label         *string                   `json:"label"`
	Passcode      *string                   `json:"passcode"`       // 非空重设新访问码；nil/空串保留原值
	ClearPasscode bool                      `json:"clear_passcode"` // true 时移除访问码，优先于 Passcode
	PrivacyMask   *domainresume.PrivacyMask `json:"privacy_mask"`
	AllowPDF      *bool                     `json:"allow_pdf"`
	ExpiresAt     *string                   `json:"expires_at"`      // RFC3339，优先于 ExpiresInDays
	ExpiresInDays *int                      `json:"expires_in_days"` // 1–3650 天
	ClearExpiry   bool                      `json:"clear_expiry"`    // true 时改为永不过期，优先于 ExpiresAt/ExpiresInDays
}

type verifySharePasscodeRequest struct {
	Passcode string `json:"passcode"`
}

// ListShares 列出本人简历的全部私密分享短链及统计。
func (h *Handler) ListShares(w http.ResponseWriter, r *http.Request) {
	if h.shares == nil {
		response.RespondOK(w, []appresume.ShareLinkDTO{})
		return
	}
	items, err := h.shares.ListShares(r.Context(), ifmw.GetUserIDFromContext(r), r.PathValue("id"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, items)
}

// CreateShare 为本人已发布简历签发一条独立私密分享短链。
func (h *Handler) CreateShare(w http.ResponseWriter, r *http.Request) {
	if h.shares == nil {
		response.RespondError(w, r, shared.Internal("短链分享服务未装配", nil))
		return
	}
	var req createShareRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	expiresAt, err := parseShareExpiry(req.ExpiresAt, req.ExpiresInDays)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	dto, err := h.shares.CreateShare(r.Context(), appresume.CreateShareInput{
		OwnerID:     ifmw.GetUserIDFromContext(r),
		ResumeID:    r.PathValue("id"),
		Label:       req.Label,
		Passcode:    req.Passcode,
		PrivacyMask: req.PrivacyMask,
		AllowPDF:    req.AllowPDF,
		ExpiresAt:   expiresAt,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

// UpdateShare 更新指定私密分享短链的脱敏规则、访问码、有效期或 PDF 下载开关。
func (h *Handler) UpdateShare(w http.ResponseWriter, r *http.Request) {
	if h.shares == nil {
		response.RespondError(w, r, shared.Internal("短链分享服务未装配", nil))
		return
	}
	var req updateShareRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	expiresAt, err := parseShareExpiry(req.ExpiresAt, req.ExpiresInDays)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	dto, err := h.shares.UpdateShare(r.Context(), appresume.UpdateShareInput{
		OwnerID:       ifmw.GetUserIDFromContext(r),
		ResumeID:      r.PathValue("id"),
		ShareID:       r.PathValue("shareId"),
		Label:         req.Label,
		PrivacyMask:   req.PrivacyMask,
		AllowPDF:      req.AllowPDF,
		ExpiresAt:     expiresAt,
		ClearExpiry:   req.ClearExpiry,
		Passcode:      req.Passcode,
		ClearPasscode: req.ClearPasscode,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// RevokeShare 立即吊销指定私密分享短链。
func (h *Handler) RevokeShare(w http.ResponseWriter, r *http.Request) {
	if h.shares == nil {
		response.RespondError(w, r, shared.Internal("短链分享服务未装配", nil))
		return
	}
	if err := h.shares.RevokeShare(
		r.Context(),
		ifmw.GetUserIDFromContext(r),
		r.PathValue("id"),
		r.PathValue("shareId"),
	); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

// GetSharedResume 访客读取私密分享短链；过期/吊销/不存在统一返回 404，受访问码保护时返回门禁信息。
func (h *Handler) GetSharedResume(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Robots-Tag", "noindex, nofollow, noarchive")
	w.Header().Set("Cache-Control", "private, no-store")
	if h.shares == nil {
		response.RespondError(w, r, domainresume.ErrShareNotFound)
		return
	}
	token := r.PathValue("token")
	proof := readShareProofCookie(r, token)
	dto, err := h.shares.GetSharedResume(r.Context(), token, proof)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// VerifySharedPasscode 校验私密短链访问码，成功后下发作用域受限的短期 HttpOnly Cookie。
func (h *Handler) VerifySharedPasscode(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Robots-Tag", "noindex, nofollow, noarchive")
	w.Header().Set("Cache-Control", "private, no-store")
	if h.shares == nil {
		response.RespondError(w, r, domainresume.ErrShareNotFound)
		return
	}
	var req verifySharePasscodeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	token := r.PathValue("token")
	cookieSpec, err := h.shares.VerifySharedPasscode(r.Context(), token, req.Passcode)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     cookieSpec.Name,
		Value:    cookieSpec.Value,
		Path:     "/api/v1/resumes/shared/" + strings.TrimSpace(token),
		Domain:   h.cookieCfg.Domain,
		MaxAge:   cookieSpec.MaxAge,
		HttpOnly: true,
		Secure:   h.cookieCfg.Secure,
		SameSite: h.cookieCfg.SameSiteMode(),
	})
	response.RespondOK(w, map[string]bool{"verified": true})
}

// GetSharedPDF 导出私密分享短链对应的脱敏 PDF（严格校验访问码凭证、allow_pdf 与该短链独立 PrivacyMask）。
func (h *Handler) GetSharedPDF(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Robots-Tag", "noindex, nofollow, noarchive")
	if h.shares == nil {
		response.RespondError(w, r, domainresume.ErrShareNotFound)
		return
	}
	if h.exporter == nil {
		response.RespondError(w, r, domainresume.ErrPDFRendererUnavailable)
		return
	}
	token := r.PathValue("token")
	proof := readShareProofCookie(r, token)
	link, resEntity, err := h.shares.ResolveAuthorizedForPDF(r.Context(), token, proof)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}

	userID := ifmw.GetUserIDFromContext(r)
	identity := middleware.IPIdentity(r)
	authenticated := false
	if userID != "" {
		identity = userID
		authenticated = true
	}
	pdfRes, err := h.exporter.ExportSharedPDF(r.Context(), link, resEntity, identity, authenticated)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	writePDFResponse(w, pdfRes)
}

func readShareProofCookie(r *http.Request, token string) string {
	cookie, err := r.Cookie(appresume.ShareCookieName(token))
	if err != nil {
		return ""
	}
	return cookie.Value
}

func parseShareExpiry(expiresAtStr *string, expiresInDays *int) (*time.Time, error) {
	if expiresAtStr != nil && strings.TrimSpace(*expiresAtStr) != "" {
		t, err := time.Parse(time.RFC3339, strings.TrimSpace(*expiresAtStr))
		if err != nil {
			return nil, shared.Validation("expires_at 必须是 RFC3339 时间格式")
		}
		u := t.UTC()
		return &u, nil
	}
	if expiresInDays != nil {
		if *expiresInDays <= 0 || *expiresInDays > 3650 {
			return nil, shared.Validation("有效天数需在 1 到 3650 之间")
		}
		t := time.Now().UTC().Add(time.Duration(*expiresInDays) * 24 * time.Hour)
		return &t, nil
	}
	return nil, nil
}
