package model

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

// Resume 简历主表 GORM 持久化模型。
type Resume struct {
	ID                uuid.UUID      `gorm:"type:uuid;primaryKey"`
	OwnerID           uuid.UUID      `gorm:"type:uuid;column:owner_id;not null;index"`
	Title             string         `gorm:"type:varchar(120);not null;default:''"`
	Locale            string         `gorm:"type:varchar(35);not null;default:'zh-CN'"`
	TemplateID        string         `gorm:"type:varchar(40);column:template_id;not null;default:'classic-mono'"`
	ThemeConfig       datatypes.JSON `gorm:"column:theme_config;not null"`
	SchemaVersion     int            `gorm:"column:schema_version;not null;default:1"`
	DraftDoc          datatypes.JSON `gorm:"column:draft_doc;not null"`
	PublishedDoc      datatypes.JSON `gorm:"column:published_doc"`
	PublishedHash     string         `gorm:"type:varchar(64);column:published_hash;not null;default:''"`
	IsPrimaryPublic   bool           `gorm:"column:is_primary_public;not null;default:false"`
	PublicPrivacyMask datatypes.JSON `gorm:"column:public_privacy_mask;not null"`
	PublicAllowPDF    bool           `gorm:"column:public_allow_pdf;not null;default:true"`
	Version           int64          `gorm:"not null;default:1"`
	PublishedAt       *time.Time     `gorm:"column:published_at"`
	CreatedAt         time.Time      `gorm:"column:created_at;not null;default:CURRENT_TIMESTAMP"`
	UpdatedAt         time.Time      `gorm:"column:updated_at;not null;default:CURRENT_TIMESTAMP"`
	DeletedAt         *time.Time     `gorm:"column:deleted_at;index"`
}

func (Resume) TableName() string { return "resumes" }

// ResumeRevision 简历历史发布快照表 GORM 持久化模型。
type ResumeRevision struct {
	ID          uuid.UUID      `gorm:"type:uuid;primaryKey"`
	ResumeID    uuid.UUID      `gorm:"type:uuid;column:resume_id;not null;index"`
	RevisionNo  int            `gorm:"column:revision_no;not null"`
	Note        string         `gorm:"type:varchar(200);not null;default:''"`
	Title       string         `gorm:"type:varchar(120);not null"`
	Locale      string         `gorm:"type:varchar(35);not null"`
	TemplateID  string         `gorm:"type:varchar(40);column:template_id;not null;default:'classic-mono'"`
	ThemeConfig datatypes.JSON `gorm:"column:theme_config;not null"`
	DocSnapshot datatypes.JSON `gorm:"column:doc_snapshot;not null"`
	ContentHash string         `gorm:"type:varchar(64);column:content_hash;not null"`
	CreatedAt   time.Time      `gorm:"column:created_at;not null;default:CURRENT_TIMESTAMP"`
}

func (ResumeRevision) TableName() string { return "resume_revisions" }

// ResumePDFExport 简历 PDF 渲染内容寻址缓存表 GORM 模型。
type ResumePDFExport struct {
	ID           uuid.UUID `gorm:"type:uuid;primaryKey"`
	ResumeID     uuid.UUID `gorm:"type:uuid;column:resume_id;not null;index"`
	CacheKey     string    `gorm:"type:varchar(64);column:cache_key;not null;uniqueIndex"`
	Status       string    `gorm:"type:varchar(20);not null;default:'ready'"`
	StorageKey   string    `gorm:"type:varchar(255);column:storage_key;not null;default:''"`
	FileSize     int64     `gorm:"column:file_size;not null;default:0"`
	PageCount    int       `gorm:"column:page_count;not null;default:0"`
	ErrorMessage string    `gorm:"type:text;column:error_message;not null;default:''"`
	ExpiresAt    time.Time `gorm:"column:expires_at;not null;index"`
	CreatedAt    time.Time `gorm:"column:created_at;not null;default:CURRENT_TIMESTAMP"`
	UpdatedAt    time.Time `gorm:"column:updated_at;not null;default:CURRENT_TIMESTAMP"`
}

func (ResumePDFExport) TableName() string { return "resume_pdf_exports" }

// ResumeShareLink 简历私密分享短链 GORM 持久化模型。
type ResumeShareLink struct {
	ID             uuid.UUID      `gorm:"type:uuid;primaryKey"`
	ResumeID       uuid.UUID      `gorm:"type:uuid;column:resume_id;not null;index"`
	OwnerID        uuid.UUID      `gorm:"type:uuid;column:owner_id;not null;index"`
	Token          string         `gorm:"type:varchar(64);not null;uniqueIndex"`
	Label          string         `gorm:"type:varchar(120);not null;default:''"`
	PasscodeHash   string         `gorm:"type:varchar(255);column:passcode_hash;not null;default:''"`
	PrivacyMask    datatypes.JSON `gorm:"column:privacy_mask;not null"`
	AllowPDF       bool           `gorm:"column:allow_pdf;not null"`
	ExpiresAt      *time.Time     `gorm:"column:expires_at"`
	RevokedAt      *time.Time     `gorm:"column:revoked_at"`
	ViewCount      int64          `gorm:"column:view_count;not null;default:0"`
	DownloadCount  int64          `gorm:"column:download_count;not null;default:0"`
	LastAccessedAt *time.Time     `gorm:"column:last_accessed_at"`
	CreatedAt      time.Time      `gorm:"column:created_at;not null;default:CURRENT_TIMESTAMP"`
	UpdatedAt      time.Time      `gorm:"column:updated_at;not null;default:CURRENT_TIMESTAMP"`
}

func (ResumeShareLink) TableName() string { return "resume_share_links" }
