package resume

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	domainresume "violet-api/internal/domain/resume"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

const (
	// ShareAccessCookieTTL 访问码校验通过后下发 Cookie 的默认有效期（2 小时）。
	ShareAccessCookieTTL = 2 * time.Hour
	// shareCookiePrefix 短链访问码凭证 Cookie 名前缀。
	shareCookiePrefix = "violet_rshare_"
)

// ShareLinkDTO 个人工作区管理私密分享短链时返回的 DTO（不含 passcode_hash）。
type ShareLinkDTO struct {
	ID       string `json:"id"`
	ResumeID string `json:"resume_id"`
	// Token 高熵短链令牌，拼在前端 /r/{token} 路径下。
	Token string `json:"token"`
	// Label 投递备注标签；空串表示未填写备注。
	Label string `json:"label"`
	// HasPasscode 是否启用了访问码（不暴露哈希或明文）。
	HasPasscode bool                     `json:"has_passcode"`
	PrivacyMask domainresume.PrivacyMask `json:"privacy_mask"`
	AllowPDF    bool                     `json:"allow_pdf"`
	// ExpiresAt 过期时间（RFC3339）；nil 表示永不过期。
	ExpiresAt *string `json:"expires_at"`
	// RevokedAt 手动吊销时间（RFC3339）；非 nil 表示已立即失效。
	RevokedAt *string `json:"revoked_at"`
	// IsActive 当前时刻是否有效（未吊销且未过期）。
	IsActive      bool  `json:"is_active"`
	ViewCount     int64 `json:"view_count"`
	DownloadCount int64 `json:"download_count"`
	// LastAccessedAt 最近一次成功浏览或导出 PDF 时间（RFC3339）；从未访问为 nil。
	LastAccessedAt *string   `json:"last_accessed_at"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

// CreateShareInput 新建私密分享短链入参。
type CreateShareInput struct {
	OwnerID  string
	ResumeID string
	Label    string
	// Passcode 可选访问码明文（4–64 字符）；空串表示不设访问码。
	Passcode string
	// PrivacyMask 独立脱敏规则；nil 时回退为 DefaultPublicPrivacyMask。
	PrivacyMask *domainresume.PrivacyMask
	// AllowPDF 是否允许导出 PDF；nil 时默认 true。
	AllowPDF *bool
	// ExpiresAt 过期时间（UTC）；nil 表示永不过期，非 nil 时须晚于当前时间。
	ExpiresAt *time.Time
}

// UpdateShareInput 更新私密分享短链配置入参（PATCH 语义：指针为 nil 时保留原值）。
type UpdateShareInput struct {
	OwnerID     string
	ResumeID    string
	ShareID     string
	Label       *string
	PrivacyMask *domainresume.PrivacyMask
	AllowPDF    *bool
	// ExpiresAt 新过期时间；ClearExpiry 为 true 时忽略本字段。
	ExpiresAt *time.Time
	// ClearExpiry 为 true 时清除过期时间改为永不过期。
	ClearExpiry bool
	// Passcode 重设新访问码（4–64 字符）；ClearPasscode 为 true 时忽略，nil 或空串保留原访问码。
	Passcode *string
	// ClearPasscode 为 true 时移除访问码限制。
	ClearPasscode bool
}

// SharedResumeDTO 访客访问 `/api/v1/resumes/shared/{token}` 时的响应 DTO。
//
// 当 `RequiresPasscode == true` 时，`Resume` 恒为 nil 且 `AllowPDF` 为 false，
// 避免在未通过访问码校验前泄露任何简历正文、作者名或下载权限。
type SharedResumeDTO struct {
	// RequiresPasscode 为 true 表示尚未通过访问码校验，前端应渲染门禁输入页。
	RequiresPasscode bool `json:"requires_passcode"`
	// Label 作者设置的分享备注，锁定态亦允许展示供访客确认来源。
	Label string `json:"label"`
	// AllowPDF 是否允许下载 PDF；锁定态恒为 false。
	AllowPDF bool `json:"allow_pdf"`
	// Watermark 该短链配置的页脚水印；锁定态或未配置为空串。
	Watermark string `json:"watermark,omitempty"`
	// ExpiresAt 过期时间（RFC3339）；nil 表示永不过期。
	ExpiresAt *string `json:"expires_at"`
	// Resume 已按短链 PrivacyMask 裁剪后的发布版简历；锁定态恒为 nil。
	Resume *PublicResumeDTO `json:"resume"`
}

// ShareCookieSpec 访问码校验通过后由 HTTP 层下发的短期 HttpOnly Cookie 描述。
type ShareCookieSpec struct {
	// Name 作用域隔离的 Cookie 名（violet_rshare_<token前缀>）。
	Name string
	// Value HMAC-SHA256 签名凭证（格式：<expUnix>.<hexMAC>），与当前 passcode_hash 绑定。
	Value string
	// MaxAge Cookie 有效秒数（上限 2 小时，不超过短链自身剩余有效期）。
	MaxAge int
}

// ShareService 编排私密短链分享的签发、更新、吊销、访问码验证与安全读取。
type ShareService struct {
	repo       domainresume.Repository
	shares     domainresume.ShareLinkRepository
	users      domainuser.UserRepository
	signingKey []byte
	now        func() time.Time
}

// NewShareService 构造私密短链分享服务。signingKey 为空时自动生成进程内随机密钥（仅限开发/测试）。
func NewShareService(
	repo domainresume.Repository,
	shares domainresume.ShareLinkRepository,
	users domainuser.UserRepository,
	signingKey []byte,
) *ShareService {
	key := make([]byte, len(signingKey))
	copy(key, signingKey)
	if len(key) == 0 {
		key = make([]byte, 32)
		_, _ = rand.Read(key)
	}
	return &ShareService{
		repo:       repo,
		shares:     shares,
		users:      users,
		signingKey: key,
		now:        func() time.Time { return time.Now().UTC() },
	}
}

// ShareCookieName 根据短链 token 推导作用域隔离的 Cookie 名（仅取安全前缀字符）。
func ShareCookieName(token string) string {
	cleaned := strings.TrimSpace(token)
	if len(cleaned) > 10 {
		cleaned = cleaned[:10]
	}
	return shareCookiePrefix + cleaned
}

// ListShares 列出某份简历的全部私密分享短链及访问统计。
func (s *ShareService) ListShares(ctx context.Context, ownerIDStr, resumeIDStr string) ([]ShareLinkDTO, error) {
	ownerID, resumeID, err := parseOwnerAndResumeID(ownerIDStr, resumeIDStr)
	if err != nil {
		return nil, err
	}
	if _, err := findOwnedFromRepo(ctx, s.repo, ownerID, resumeID); err != nil {
		return nil, err
	}
	items, err := s.shares.ListByResume(ctx, resumeID)
	if err != nil {
		return nil, err
	}
	now := s.now()
	out := make([]ShareLinkDTO, 0, len(items))
	for _, item := range items {
		out = append(out, toShareLinkDTO(item, now))
	}
	return out, nil
}

// CreateShare 为已发布简历创建一条独立的私密分享短链。
func (s *ShareService) CreateShare(ctx context.Context, input CreateShareInput) (ShareLinkDTO, error) {
	ownerID, resumeID, err := parseOwnerAndResumeID(input.OwnerID, input.ResumeID)
	if err != nil {
		return ShareLinkDTO{}, err
	}
	r, err := findOwnedFromRepo(ctx, s.repo, ownerID, resumeID)
	if err != nil {
		return ShareLinkDTO{}, err
	}
	if r.PublishedDoc() == nil {
		return ShareLinkDTO{}, domainresume.ErrShareNotPublished
	}
	now := s.now()
	activeCount, err := s.shares.CountActiveByResume(ctx, resumeID, now)
	if err != nil {
		return ShareLinkDTO{}, err
	}
	if activeCount >= domainresume.MaxSharesPerResume {
		return ShareLinkDTO{}, domainresume.ErrShareQuotaExceeded
	}

	mask := domainresume.DefaultPublicPrivacyMask()
	if input.PrivacyMask != nil {
		mask = *input.PrivacyMask
	}
	allowPDF := true
	if input.AllowPDF != nil {
		allowPDF = *input.AllowPDF
	}

	link, err := domainresume.NewShareLink(
		resumeID, ownerID, input.Label, input.Passcode, mask, allowPDF, input.ExpiresAt, now,
	)
	if err != nil {
		return ShareLinkDTO{}, err
	}
	if err := s.shares.Create(ctx, link); err != nil {
		return ShareLinkDTO{}, err
	}
	return toShareLinkDTO(link, now), nil
}

// UpdateShare 更新私密分享短链的脱敏规则、PDF 开关、有效期或访问码。
func (s *ShareService) UpdateShare(ctx context.Context, input UpdateShareInput) (ShareLinkDTO, error) {
	ownerID, resumeID, err := parseOwnerAndResumeID(input.OwnerID, input.ResumeID)
	if err != nil {
		return ShareLinkDTO{}, err
	}
	shareID, err := shared.ParseID(input.ShareID)
	if err != nil {
		return ShareLinkDTO{}, domainresume.ErrShareNotFound
	}
	if _, err := findOwnedFromRepo(ctx, s.repo, ownerID, resumeID); err != nil {
		return ShareLinkDTO{}, err
	}
	link, err := s.shares.FindByID(ctx, shareID)
	if err != nil {
		return ShareLinkDTO{}, err
	}
	if link.OwnerID() != ownerID || link.ResumeID() != resumeID {
		return ShareLinkDTO{}, domainresume.ErrShareNotFound
	}

	now := s.now()
	if err := link.UpdateConfig(
		input.Label,
		input.PrivacyMask,
		input.AllowPDF,
		input.ExpiresAt,
		input.ClearExpiry,
		input.Passcode,
		input.ClearPasscode,
		now,
	); err != nil {
		return ShareLinkDTO{}, err
	}
	if err := s.shares.Update(ctx, link); err != nil {
		return ShareLinkDTO{}, err
	}
	return toShareLinkDTO(link, now), nil
}

// RevokeShare 立即吊销私密分享短链；吊销后访问该 token 统一返回 404。
func (s *ShareService) RevokeShare(ctx context.Context, ownerIDStr, resumeIDStr, shareIDStr string) error {
	ownerID, resumeID, err := parseOwnerAndResumeID(ownerIDStr, resumeIDStr)
	if err != nil {
		return err
	}
	shareID, err := shared.ParseID(shareIDStr)
	if err != nil {
		return domainresume.ErrShareNotFound
	}
	if _, err := findOwnedFromRepo(ctx, s.repo, ownerID, resumeID); err != nil {
		return err
	}
	link, err := s.shares.FindByID(ctx, shareID)
	if err != nil {
		return err
	}
	if link.OwnerID() != ownerID || link.ResumeID() != resumeID {
		return domainresume.ErrShareNotFound
	}
	link.Revoke(s.now())
	return s.shares.Update(ctx, link)
}

// GetSharedResume 获取私密短链对应的脱敏发布版简历；若受访问码保护且未验证，仅返回门禁元信息。
func (s *ShareService) GetSharedResume(ctx context.Context, token, proofCookie string) (SharedResumeDTO, error) {
	now := s.now()
	link, r, owner, err := s.loadActiveShare(ctx, token, now)
	if err != nil {
		return SharedResumeDTO{}, err
	}

	if link.HasPasscode() && !s.VerifyAccessProof(link, proofCookie, now) {
		return SharedResumeDTO{
			RequiresPasscode: true,
			Label:            link.Label(),
			AllowPDF:         false,
			ExpiresAt:        formatOptionalTime(link.ExpiresAt()),
			Resume:           nil,
		}, nil
	}

	maskedDoc := domainresume.ApplyPrivacyMask(*r.PublishedDoc(), link.PrivacyMask())
	_ = s.shares.IncrementView(ctx, link.ID(), now)

	pubDTO := buildPublicDTOWithMask(r, owner, maskedDoc, link.AllowPDF())
	return SharedResumeDTO{
		RequiresPasscode: false,
		Label:            link.Label(),
		AllowPDF:         link.AllowPDF(),
		Watermark:        link.PrivacyMask().Watermark,
		ExpiresAt:        formatOptionalTime(link.ExpiresAt()),
		Resume:           &pubDTO,
	}, nil
}

// VerifySharedPasscode 校验访客提交的访问码并返回作用域受限的短期 HttpOnly Cookie 描述。
func (s *ShareService) VerifySharedPasscode(ctx context.Context, token, passcode string) (ShareCookieSpec, error) {
	now := s.now()
	link, _, _, err := s.loadActiveShare(ctx, token, now)
	if err != nil {
		return ShareCookieSpec{}, err
	}
	if link.HasPasscode() && !link.VerifyPasscode(passcode) {
		return ShareCookieSpec{}, domainresume.ErrSharePasscodeInvalid
	}

	ttl := ShareAccessCookieTTL
	if exp := link.ExpiresAt(); exp != nil {
		if rem := exp.Sub(now); rem < ttl {
			ttl = rem
		}
	}
	if ttl < time.Second {
		return ShareCookieSpec{}, domainresume.ErrShareNotFound
	}

	expAt := now.Add(ttl)
	return ShareCookieSpec{
		Name:   ShareCookieName(link.Token()),
		Value:  s.SignAccessProof(link, expAt),
		MaxAge: int(ttl.Seconds()),
	}, nil
}

// ResolveAuthorizedForPDF 校验短链有效性、访问码凭证与 allow_pdf 开关，供 ExportService 导出脱敏 PDF。
func (s *ShareService) ResolveAuthorizedForPDF(ctx context.Context, token, proofCookie string) (*domainresume.ShareLink, *domainresume.Resume, error) {
	now := s.now()
	link, r, _, err := s.loadActiveShare(ctx, token, now)
	if err != nil {
		return nil, nil, err
	}
	if link.HasPasscode() && !s.VerifyAccessProof(link, proofCookie, now) {
		return nil, nil, domainresume.ErrSharePasscodeRequired
	}
	if !link.AllowPDF() {
		return nil, nil, domainresume.ErrPDFNotAllowed
	}
	return link, r, nil
}

// SignAccessProof 签发与短链 token 及当前 passcode_hash 强绑定的 HMAC-SHA256 凭证。
// 作者一旦修改/重设访问码，旧 Cookie 立刻自动失效。
func (s *ShareService) SignAccessProof(link *domainresume.ShareLink, expAt time.Time) string {
	expStr := strconv.FormatInt(expAt.Unix(), 10)
	sig := s.computeProofMAC(link, expStr)
	return expStr + "." + sig
}

// VerifyAccessProof 常量时间校验访客 Cookie 中的访问码凭证。
func (s *ShareService) VerifyAccessProof(link *domainresume.ShareLink, rawProof string, now time.Time) bool {
	parts := strings.Split(strings.TrimSpace(rawProof), ".")
	if len(parts) != 2 {
		return false
	}
	expUnix, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil || expUnix <= now.Unix() {
		return false
	}
	expected := s.computeProofMAC(link, parts[0])
	return hmac.Equal([]byte(parts[1]), []byte(expected))
}

func (s *ShareService) computeProofMAC(link *domainresume.ShareLink, expStr string) string {
	mac := hmac.New(sha256.New, s.signingKey)
	msg := fmt.Sprintf("resume-share-v1|%s|%s|%s|%s",
		link.ID().String(), link.Token(), link.PasscodeHash(), expStr)
	_, _ = mac.Write([]byte(msg))
	return hex.EncodeToString(mac.Sum(nil))
}

// loadActiveShare 统一解析有效短链；不存在、已过期、已吊销、简历未发布或账号已禁用一律返回 ErrShareNotFound（404）。
func (s *ShareService) loadActiveShare(ctx context.Context, rawToken string, now time.Time) (*domainresume.ShareLink, *domainresume.Resume, *domainuser.User, error) {
	token := strings.TrimSpace(rawToken)
	if token == "" || len(token) > 64 {
		return nil, nil, nil, domainresume.ErrShareNotFound
	}
	link, err := s.shares.FindByToken(ctx, token)
	if err != nil {
		if errors.Is(err, domainresume.ErrShareNotFound) {
			return nil, nil, nil, domainresume.ErrShareNotFound
		}
		return nil, nil, nil, err
	}
	if !link.IsActive(now) {
		return nil, nil, nil, domainresume.ErrShareNotFound
	}
	r, err := s.repo.FindByID(ctx, link.ResumeID())
	if err != nil {
		if errors.Is(err, domainresume.ErrNotFound) {
			return nil, nil, nil, domainresume.ErrShareNotFound
		}
		return nil, nil, nil, err
	}
	if r.PublishedDoc() == nil {
		return nil, nil, nil, domainresume.ErrShareNotFound
	}
	owner, err := s.users.FindByID(ctx, r.OwnerID())
	if err != nil {
		if errors.Is(err, domainuser.ErrNotFound) {
			return nil, nil, nil, domainresume.ErrShareNotFound
		}
		return nil, nil, nil, err
	}
	if !owner.CanLogin() {
		return nil, nil, nil, domainresume.ErrShareNotFound
	}
	return link, r, owner, nil
}

func buildPublicDTOWithMask(r *domainresume.Resume, owner *domainuser.User, maskedDoc domainresume.Document, allowPDF bool) PublicResumeDTO {
	pubAt := ""
	if t := r.PublishedAt(); t != nil {
		pubAt = t.UTC().Format(time.RFC3339)
	}
	displayName := strings.TrimSpace(owner.DisplayName().String())
	if displayName == "" {
		displayName = owner.Username().String()
	}
	pub := r.Published()
	title, locale, tplID, theme := r.Title(), r.Locale(), r.TemplateID(), r.ThemeConfig()
	if pub != nil {
		title = pub.Title
		locale = pub.Locale
		tplID = pub.TemplateID
		theme = pub.ThemeConfig
	}
	return PublicResumeDTO{
		ID:          r.GetID().String(),
		Title:       title,
		Locale:      locale,
		TemplateID:  tplID,
		ThemeConfig: theme,
		Document:    maskedDoc,
		AllowPDF:    allowPDF,
		PublishedAt: pubAt,
		UpdatedAt:   r.UpdatedAt(),
		Owner: PublicOwnerDTO{
			Username:    owner.Username().String(),
			DisplayName: displayName,
			AvatarURL:   owner.AvatarURL(),
		},
	}
}

func toShareLinkDTO(link *domainresume.ShareLink, now time.Time) ShareLinkDTO {
	return ShareLinkDTO{
		ID:             link.ID().String(),
		ResumeID:       link.ResumeID().String(),
		Token:          link.Token(),
		Label:          link.Label(),
		HasPasscode:    link.HasPasscode(),
		PrivacyMask:    link.PrivacyMask(),
		AllowPDF:       link.AllowPDF(),
		ExpiresAt:      formatOptionalTime(link.ExpiresAt()),
		RevokedAt:      formatOptionalTime(link.RevokedAt()),
		IsActive:       link.IsActive(now),
		ViewCount:      link.ViewCount(),
		DownloadCount:  link.DownloadCount(),
		LastAccessedAt: formatOptionalTime(link.LastAccessedAt()),
		CreatedAt:      link.CreatedAt(),
		UpdatedAt:      link.UpdatedAt(),
	}
}

func formatOptionalTime(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := t.UTC().Format(time.RFC3339)
	return &s
}
