package resume

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"

	"violet-api/internal/domain/shared"
)

const (
	// MaxSharesPerResume 单份简历最多可创建的生效中私密分享链接数。
	MaxSharesPerResume = 50
	// MaxShareLabelLength 分享链接备注标签最大字符数。
	MaxShareLabelLength = 120
	// MinSharePasscodeLength 分享链接访问码最小长度。
	MinSharePasscodeLength = 4
	// MaxSharePasscodeLength 分享链接访问码最大字符数（通过 SHA-256 预哈希绕过 bcrypt 72 字节上限）。
	MaxSharePasscodeLength = 64
	// ShareTokenRandomBytes 短链 token 随机熵字节数（24 字节 = 192 bit，base64url 编码为 32 字符）。
	ShareTokenRandomBytes = 24
	// sharePasscodeBcryptCost 访问码哈希成本（兼顾校验响应速度与离线抗爆破）。
	sharePasscodeBcryptCost = 10
	// sharePasscodeHashPrefix 标识经 SHA-256 预哈希再做 bcrypt 的存储格式，避免多字节 Unicode 访问码触发 bcrypt 72 字节限制。
	sharePasscodeHashPrefix = "sha256-bcrypt:"
)

// 私密短链分享相关领域错误。
var (
	// ErrShareNotFound 链接不存在、已过期、已吊销或关联简历未发布时统一返回，防止探测枚举。
	ErrShareNotFound = shared.NotFound("分享链接")
	// ErrShareQuotaExceeded 单份简历生效中的分享链接数量超过上限。
	ErrShareQuotaExceeded = shared.BadRequest("该简历的分享链接数量已达上限")
	// ErrShareNotPublished 尚未发布简历时禁止签发私密短链。
	ErrShareNotPublished = shared.BadRequest("简历尚未发布，请先发布后再创建分享链接")
	// ErrSharePasscodeRequired 受访问码保护的链接在未完成验证前禁止读取内容或导出 PDF。
	ErrSharePasscodeRequired = shared.NewError("SHARE_PASSCODE_REQUIRED", "该分享链接需要访问码验证")
	// ErrSharePasscodeInvalid 访问码校验失败。
	ErrSharePasscodeInvalid = shared.NewError("SHARE_PASSCODE_INVALID", "访问码错误，请核对后重试")
)

// ShareLink 简历私密分享短链实体：每条短链独立持有高熵 token、脱敏策略、访问码哈希与访问统计。
type ShareLink struct {
	// id 分享链接唯一标识。
	id shared.ID
	// resumeID 所属简历 ID。
	resumeID shared.ID
	// ownerID 归属用户 ID。
	ownerID shared.ID
	// token 不可预测的高熵 URL 短链令牌。
	token string
	// label 供作者区分投递对象的备注标签（如「字节跳动 - 后端」）。
	label string
	// passcodeHash 可选访问码的 bcrypt 哈希；空串表示无需访问码。
	passcodeHash string
	// privacyMask 该短链独立生效的服务端脱敏规则与页脚水印。
	privacyMask PrivacyMask
	// allowPDF 是否允许访客通过该短链下载 PDF。
	allowPDF bool
	// expiresAt 过期时间；nil 表示永不过期。
	expiresAt *time.Time
	// revokedAt 手动吊销时间；非 nil 表示已立即失效。
	revokedAt *time.Time
	// viewCount 累计成功打开查看次数。
	viewCount int64
	// downloadCount 累计成功导出 PDF 次数。
	downloadCount int64
	// lastAccessedAt 最近一次访问或下载时间。
	lastAccessedAt *time.Time
	// createdAt 创建时间。
	createdAt time.Time
	// updatedAt 最近更新时间。
	updatedAt time.Time
}

// GenerateShareToken 生成 192 bit 高熵 URL 安全随机短链 token（32 字符 base64url 无填充）。
func GenerateShareToken() (string, error) {
	buf := make([]byte, ShareTokenRandomBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

// passcodeBcryptDigest 对访问码做 SHA-256 预哈希并 base64 编码为固定 44 字节 ASCII 串，
// 使任意 4–64 字符的 Unicode 访问码（含中文、Emoji 等超过 72 UTF-8 字节的输入）均不触发 bcrypt 72 字节上限且无 NUL 截断风险。
func passcodeBcryptDigest(code string) []byte {
	sum := sha256.Sum256([]byte(code))
	out := make([]byte, base64.StdEncoding.EncodedLen(len(sum)))
	base64.StdEncoding.Encode(out, sum[:])
	return out
}

// HashSharePasscode 校验访问码字符数并生成预哈希 bcrypt 凭证；空串返回空串（无访问码）。
func HashSharePasscode(raw string) (string, error) {
	code := strings.TrimSpace(raw)
	if code == "" {
		return "", nil
	}
	n := utf8.RuneCountInString(code)
	if n < MinSharePasscodeLength || n > MaxSharePasscodeLength {
		return "", shared.Validation("访问码长度需在 4 到 64 个字符之间")
	}
	hashed, err := bcrypt.GenerateFromPassword(passcodeBcryptDigest(code), sharePasscodeBcryptCost)
	if err != nil {
		return "", err
	}
	return sharePasscodeHashPrefix + string(hashed), nil
}

// NewShareLink 创建一条新的简历私密分享短链。
func NewShareLink(
	resumeID, ownerID shared.ID,
	label, passcode string,
	mask PrivacyMask,
	allowPDF bool,
	expiresAt *time.Time,
	now time.Time,
) (*ShareLink, error) {
	if resumeID.IsZero() || ownerID.IsZero() {
		return nil, shared.BadRequest("简历 ID 与归属用户 ID 不能为空")
	}
	cleanLabel, err := normalizeShareLabel(label)
	if err != nil {
		return nil, err
	}
	if expiresAt != nil && !expiresAt.After(now) {
		return nil, shared.Validation("有效期必须晚于当前时间")
	}
	passcodeHash, err := HashSharePasscode(passcode)
	if err != nil {
		return nil, err
	}
	token, err := GenerateShareToken()
	if err != nil {
		return nil, err
	}
	return &ShareLink{
		id:           shared.NewID(),
		resumeID:     resumeID,
		ownerID:      ownerID,
		token:        token,
		label:        cleanLabel,
		passcodeHash: passcodeHash,
		privacyMask:  mask.Normalize(),
		allowPDF:     allowPDF,
		expiresAt:    cloneTimePtr(expiresAt),
		createdAt:    now,
		updatedAt:    now,
	}, nil
}

// ReconstituteShareLink 从持久化存储还原 ShareLink 实体。
func ReconstituteShareLink(
	id, resumeID, ownerID shared.ID,
	token, label, passcodeHash string,
	mask PrivacyMask,
	allowPDF bool,
	expiresAt, revokedAt *time.Time,
	viewCount, downloadCount int64,
	lastAccessedAt *time.Time,
	createdAt, updatedAt time.Time,
) *ShareLink {
	return &ShareLink{
		id:             id,
		resumeID:       resumeID,
		ownerID:        ownerID,
		token:          token,
		label:          label,
		passcodeHash:   passcodeHash,
		privacyMask:    mask.Normalize(),
		allowPDF:       allowPDF,
		expiresAt:      cloneTimePtr(expiresAt),
		revokedAt:      cloneTimePtr(revokedAt),
		viewCount:      viewCount,
		downloadCount:  downloadCount,
		lastAccessedAt: cloneTimePtr(lastAccessedAt),
		createdAt:      createdAt,
		updatedAt:      updatedAt,
	}
}

func (s *ShareLink) ID() shared.ID              { return s.id }
func (s *ShareLink) ResumeID() shared.ID        { return s.resumeID }
func (s *ShareLink) OwnerID() shared.ID         { return s.ownerID }
func (s *ShareLink) Token() string              { return s.token }
func (s *ShareLink) Label() string              { return s.label }
func (s *ShareLink) PasscodeHash() string       { return s.passcodeHash }
func (s *ShareLink) HasPasscode() bool          { return s.passcodeHash != "" }
func (s *ShareLink) PrivacyMask() PrivacyMask   { return s.privacyMask }
func (s *ShareLink) AllowPDF() bool             { return s.allowPDF }
func (s *ShareLink) ExpiresAt() *time.Time      { return cloneTimePtr(s.expiresAt) }
func (s *ShareLink) RevokedAt() *time.Time      { return cloneTimePtr(s.revokedAt) }
func (s *ShareLink) ViewCount() int64           { return s.viewCount }
func (s *ShareLink) DownloadCount() int64       { return s.downloadCount }
func (s *ShareLink) LastAccessedAt() *time.Time { return cloneTimePtr(s.lastAccessedAt) }
func (s *ShareLink) CreatedAt() time.Time       { return s.createdAt }
func (s *ShareLink) UpdatedAt() time.Time       { return s.updatedAt }

// IsRevoked 返回该链接是否已被手动吊销。
func (s *ShareLink) IsRevoked() bool {
	return s.revokedAt != nil
}

// IsExpired 返回该链接在 now 时刻是否已过期。
func (s *ShareLink) IsExpired(now time.Time) bool {
	return s.expiresAt != nil && !s.expiresAt.After(now)
}

// IsActive 返回该链接在 now 时刻是否有效（未吊销且未过期）。
func (s *ShareLink) IsActive(now time.Time) bool {
	return !s.IsRevoked() && !s.IsExpired(now)
}

// VerifyPasscode 校验访客提交的访问码是否匹配（兼容历史裸 bcrypt 哈希与新版 sha256-bcrypt 前缀格式）。
func (s *ShareLink) VerifyPasscode(raw string) bool {
	if !s.HasPasscode() {
		return true
	}
	code := strings.TrimSpace(raw)
	if code == "" {
		return false
	}
	if rawHash, ok := strings.CutPrefix(s.passcodeHash, sharePasscodeHashPrefix); ok {
		return bcrypt.CompareHashAndPassword([]byte(rawHash), passcodeBcryptDigest(code)) == nil
	}
	if len(code) > 72 {
		return false
	}
	return bcrypt.CompareHashAndPassword([]byte(s.passcodeHash), []byte(code)) == nil
}

// UpdateConfig 更新分享链接的备注、脱敏规则、PDF 权限、有效期与访问码。
// clearPasscode 为 true 时清除访问码；newPasscode 非空时重设访问码哈希；
// clearExpiry 为 true 时改为永不过期；expiresAt 非 nil 时更新有效期。
func (s *ShareLink) UpdateConfig(
	label *string,
	mask *PrivacyMask,
	allowPDF *bool,
	expiresAt *time.Time,
	clearExpiry bool,
	newPasscode *string,
	clearPasscode bool,
	now time.Time,
) error {
	if s.IsRevoked() {
		return shared.Conflict("已吊销的分享链接不可修改，请重新创建")
	}
	if label != nil {
		cleanLabel, err := normalizeShareLabel(*label)
		if err != nil {
			return err
		}
		s.label = cleanLabel
	}
	if mask != nil {
		s.privacyMask = mask.Normalize()
	}
	if allowPDF != nil {
		s.allowPDF = *allowPDF
	}
	if clearExpiry {
		s.expiresAt = nil
	} else if expiresAt != nil {
		if !expiresAt.After(now) {
			return shared.Validation("有效期必须晚于当前时间")
		}
		s.expiresAt = cloneTimePtr(expiresAt)
	}
	if clearPasscode {
		s.passcodeHash = ""
	} else if newPasscode != nil && strings.TrimSpace(*newPasscode) != "" {
		hash, err := HashSharePasscode(*newPasscode)
		if err != nil {
			return err
		}
		s.passcodeHash = hash
	}
	s.updatedAt = now
	return nil
}

// Revoke 立即吊销该分享链接；重复吊销幂等。
func (s *ShareLink) Revoke(now time.Time) {
	if s.revokedAt != nil {
		return
	}
	t := now
	s.revokedAt = &t
	s.updatedAt = now
}

func normalizeShareLabel(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if utf8.RuneCountInString(trimmed) > MaxShareLabelLength {
		return "", shared.Validation("分享备注不能超过 120 个字符")
	}
	return trimmed, nil
}

func cloneTimePtr(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	v := *t
	return &v
}

// ShareLinkRepository 持久化简历私密分享短链的仓储端口。
type ShareLinkRepository interface {
	// Create 新建一条分享链接记录。
	Create(ctx context.Context, link *ShareLink) error
	// Update 更新分享链接配置或吊销状态。
	Update(ctx context.Context, link *ShareLink) error
	// FindByID 按 ID 查找分享链接；不存在返回 ErrShareNotFound。
	FindByID(ctx context.Context, id shared.ID) (*ShareLink, error)
	// FindByToken 按高熵 token 查找分享链接；不存在返回 ErrShareNotFound。
	FindByToken(ctx context.Context, token string) (*ShareLink, error)
	// ListByResume 列出某份简历的全部短链（按创建时间倒序）。
	ListByResume(ctx context.Context, resumeID shared.ID) ([]*ShareLink, error)
	// ListByOwner 列出某位成员名下全部简历的短链元数据（按创建时间倒序，供后台成员详情抽屉只读展示）。
	ListByOwner(ctx context.Context, ownerID shared.ID) ([]*ShareLink, error)
	// CountActiveByResume 统计某份简历当前未吊销且未过期的有效短链数量。
	CountActiveByResume(ctx context.Context, resumeID shared.ID, now time.Time) (int64, error)
	// CountActiveByResumeIDs 批量统计多份简历的有效短链数量，供工作区列表展示。
	CountActiveByResumeIDs(ctx context.Context, resumeIDs []shared.ID, now time.Time) (map[shared.ID]int64, error)
	// RevokeAllByResume 立即吊销某份简历下所有尚未吊销的私密短链，返回本次吊销条数（下架公开主简历联动）。
	RevokeAllByResume(ctx context.Context, resumeID shared.ID, now time.Time) (int64, error)
	// IncrementView 原子累加浏览计数并刷新最近访问时间。
	IncrementView(ctx context.Context, id shared.ID, now time.Time) error
	// IncrementDownload 原子累加 PDF 下载计数并刷新最近访问时间。
	IncrementDownload(ctx context.Context, id shared.ID, now time.Time) error
}
