// Package resume 实现多用户简历模块的应用层用例编排与对外 DTO。
package resume

import (
	"time"

	domainresume "violet-api/internal/domain/resume"
)

// SummaryDTO 个人工作区列表项 DTO。
type SummaryDTO struct {
	ID                    string                   `json:"id"`
	Title                 string                   `json:"title"`
	Locale                string                   `json:"locale"`
	TemplateID            string                   `json:"template_id"`
	ThemeConfig           domainresume.ThemeConfig `json:"theme_config"`
	DraftDoc              domainresume.Document    `json:"draft_doc"`
	IsPublished           bool                     `json:"is_published"`
	IsPrimaryPublic       bool                     `json:"is_primary_public"`
	HasUnpublishedChanges bool                     `json:"has_unpublished_changes"`
	PublicAllowPDF        bool                     `json:"public_allow_pdf"`
	ActiveShareCount      int64                    `json:"active_share_count"`
	Version               int64                    `json:"version"`
	PublishedAt           *string                  `json:"published_at"`
	CreatedAt             time.Time                `json:"created_at"`
	UpdatedAt             time.Time                `json:"updated_at"`
}

// QuotaDTO 当前用户的简历配额使用情况。
type QuotaDTO struct {
	Count      int64 `json:"count"`
	MaxPerUser int   `json:"max_per_user"`
}

// DetailDTO 本人工作区编辑详情 DTO（包含工作稿、发布元数据与脱敏设置）。
type DetailDTO struct {
	ID                    string                     `json:"id"`
	OwnerID               string                     `json:"owner_id"`
	Title                 string                     `json:"title"`
	Locale                string                     `json:"locale"`
	TemplateID            string                     `json:"template_id"`
	ThemeConfig           domainresume.ThemeConfig   `json:"theme_config"`
	DraftDoc              domainresume.Document      `json:"draft_doc"`
	PublishedDoc          *domainresume.Document     `json:"published_doc"`
	PublishedPresentation *domainresume.Presentation `json:"published_presentation"`
	PublishedHash         string                     `json:"published_hash"`
	IsPublished           bool                       `json:"is_published"`
	IsPrimaryPublic       bool                       `json:"is_primary_public"`
	HasUnpublishedChanges bool                       `json:"has_unpublished_changes"`
	PublicPrivacyMask     domainresume.PrivacyMask   `json:"public_privacy_mask"`
	PublicAllowPDF        bool                       `json:"public_allow_pdf"`
	Version               int64                      `json:"version"`
	PublishedAt           *string                    `json:"published_at"`
	CreatedAt             time.Time                  `json:"created_at"`
	UpdatedAt             time.Time                  `json:"updated_at"`
}

// PublicOwnerDTO 公开简历附带的作者基础展示信息。
type PublicOwnerDTO struct {
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	AvatarURL   string `json:"avatar_url"`
}

// PublicResumeDTO 对外公开访问的脱敏简历 DTO（仅含发布态裁剪后内容）。
type PublicResumeDTO struct {
	ID          string                   `json:"id"`
	Title       string                   `json:"title"`
	Locale      string                   `json:"locale"`
	TemplateID  string                   `json:"template_id"`
	ThemeConfig domainresume.ThemeConfig `json:"theme_config"`
	Document    domainresume.Document    `json:"document"`
	AllowPDF    bool                     `json:"allow_pdf"`
	PublishedAt string                   `json:"published_at"`
	UpdatedAt   time.Time                `json:"updated_at"`
	Owner       PublicOwnerDTO           `json:"owner"`
}

// RevisionDTO 历史发布快照 DTO。
type RevisionDTO struct {
	ID          string                   `json:"id"`
	RevisionNo  int                      `json:"revision_no"`
	Note        string                   `json:"note"`
	Title       string                   `json:"title"`
	Locale      string                   `json:"locale"`
	TemplateID  string                   `json:"template_id"`
	ThemeConfig domainresume.ThemeConfig `json:"theme_config"`
	DocSnapshot domainresume.Document    `json:"doc_snapshot"`
	ContentHash string                   `json:"content_hash"`
	CreatedAt   time.Time                `json:"created_at"`
}

// ExportJSONDTO Schema v1 标准 JSON 导入导出载荷。
type ExportJSONDTO struct {
	SchemaVersion int                      `json:"schema_version"`
	ExportedAt    string                   `json:"exported_at"`
	Title         string                   `json:"title"`
	Locale        string                   `json:"locale"`
	TemplateID    string                   `json:"template_id"`
	ThemeConfig   domainresume.ThemeConfig `json:"theme_config"`
	Document      domainresume.Document    `json:"document"`
}

// AdminSettingsDTO 后台简历治理配置 DTO。
type AdminSettingsDTO struct {
	// DefaultUsername 站点 /resume 快捷入口绑定的用户名；空串表示未绑定。
	DefaultUsername string `json:"default_username"`
	// MaxPerUser 每位注册用户允许创建的最大简历份数。
	MaxPerUser int `json:"max_per_user"`
}

// AdminPublicResumeDTO 后台公开主简历治理列表项（只暴露标题、状态与统计，不暴露正文）。
type AdminPublicResumeDTO struct {
	ID                 string         `json:"id"`
	Title              string         `json:"title"`
	Locale             string         `json:"locale"`
	TemplateID         string         `json:"template_id"`
	PublicAllowPDF     bool           `json:"public_allow_pdf"`
	ActiveShareCount   int64          `json:"active_share_count"`
	ShareViewCount     int64          `json:"share_view_count"`
	ShareDownloadCount int64          `json:"share_download_count"`
	PublishedAt        *string        `json:"published_at"`
	UpdatedAt          time.Time      `json:"updated_at"`
	Owner              PublicOwnerDTO `json:"owner"`
	OwnerID            string         `json:"owner_id"`
}

// AdminMemberResumeMetaDTO 后台成员详情抽屉中的单份简历元数据（不含工作稿与发布正文）。
type AdminMemberResumeMetaDTO struct {
	ID              string    `json:"id"`
	Title           string    `json:"title"`
	TemplateID      string    `json:"template_id"`
	IsPublished     bool      `json:"is_published"`
	IsPrimaryPublic bool      `json:"is_primary_public"`
	PublicAllowPDF  bool      `json:"public_allow_pdf"`
	PublishedAt     *string   `json:"published_at"`
	UpdatedAt       time.Time `json:"updated_at"`
}

// AdminMemberShareMetaDTO 后台成员详情抽屉中的只读私密短链统计（不含完整短链令牌与访问码哈希，后台不可单独吊销）。
type AdminMemberShareMetaDTO struct {
	ID       string `json:"id"`
	ResumeID string `json:"resume_id"`
	// TokenPreview 脱敏后的短链前缀预览（如 `aB3d••••`），仅用于人工核对，不可拼出有效访问路径。
	TokenPreview   string  `json:"token_preview"`
	Label          string  `json:"label"`
	HasPasscode    bool    `json:"has_passcode"`
	AllowPDF       bool    `json:"allow_pdf"`
	IsActive       bool    `json:"is_active"`
	ExpiresAt      *string `json:"expires_at"`
	RevokedAt      *string `json:"revoked_at"`
	ViewCount      int64   `json:"view_count"`
	DownloadCount  int64   `json:"download_count"`
	LastAccessedAt *string `json:"last_accessed_at"`
}

// AdminMemberDetailDTO 后台成员简历治理详情抽屉 DTO（严格遵守只看标题、状态与统计原则）。
type AdminMemberDetailDTO struct {
	Owner            PublicOwnerDTO             `json:"owner"`
	OwnerID          string                     `json:"owner_id"`
	MaxPerUser       int                        `json:"max_per_user"`
	Resumes          []AdminMemberResumeMetaDTO `json:"resumes"`
	ShareLinks       []AdminMemberShareMetaDTO  `json:"share_links"`
	ActiveShareCount int64                      `json:"active_share_count"`
}

func formatOptTime(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := t.UTC().Format(time.RFC3339)
	return &s
}

func toSummaryDTO(r *domainresume.Resume) SummaryDTO {
	return SummaryDTO{
		ID:                    r.GetID().String(),
		Title:                 r.Title(),
		Locale:                r.Locale(),
		TemplateID:            r.TemplateID(),
		ThemeConfig:           r.ThemeConfig(),
		DraftDoc:              r.DraftDoc(),
		IsPublished:           r.IsPublished(),
		IsPrimaryPublic:       r.IsPrimaryPublic(),
		HasUnpublishedChanges: r.HasUnpublishedChanges(),
		PublicAllowPDF:        r.PublicAllowPDF(),
		Version:               r.Version(),
		PublishedAt:           formatOptTime(r.PublishedAt()),
		CreatedAt:             r.CreatedAt(),
		UpdatedAt:             r.UpdatedAt(),
	}
}

func toDetailDTO(r *domainresume.Resume) DetailDTO {
	var presentation *domainresume.Presentation
	if pub := r.Published(); pub != nil {
		presentation = &pub.Presentation
	}
	return DetailDTO{
		ID:                    r.GetID().String(),
		OwnerID:               r.OwnerID().String(),
		Title:                 r.Title(),
		Locale:                r.Locale(),
		TemplateID:            r.TemplateID(),
		ThemeConfig:           r.ThemeConfig(),
		DraftDoc:              r.DraftDoc(),
		PublishedDoc:          r.PublishedDoc(),
		PublishedPresentation: presentation,
		PublishedHash:         r.PublishedHash(),
		IsPublished:           r.IsPublished(),
		IsPrimaryPublic:       r.IsPrimaryPublic(),
		HasUnpublishedChanges: r.HasUnpublishedChanges(),
		PublicPrivacyMask:     r.PublicPrivacyMask(),
		PublicAllowPDF:        r.PublicAllowPDF(),
		Version:               r.Version(),
		PublishedAt:           formatOptTime(r.PublishedAt()),
		CreatedAt:             r.CreatedAt(),
		UpdatedAt:             r.UpdatedAt(),
	}
}

func toRevisionDTO(rv *domainresume.Revision) RevisionDTO {
	snapshot := rv.Snapshot()
	return RevisionDTO{
		ID:          rv.ID().String(),
		RevisionNo:  rv.RevisionNo(),
		Note:        rv.Note(),
		Title:       snapshot.Title,
		Locale:      snapshot.Locale,
		TemplateID:  snapshot.TemplateID,
		ThemeConfig: snapshot.ThemeConfig,
		DocSnapshot: snapshot.Document,
		ContentHash: rv.ContentHash(),
		CreatedAt:   rv.CreatedAt(),
	}
}
