package model

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

// MediaReference 权威素材引用记录表（media_references）。
type MediaReference struct {
	ID         uuid.UUID `gorm:"type:uuid;primaryKey"`
	FileID     uuid.UUID `gorm:"type:uuid;column:file_id;not null;index"`
	OwnerType  string    `gorm:"type:varchar(40);column:owner_type;not null"`
	OwnerID    string    `gorm:"type:varchar(128);column:owner_id;not null"`
	Field      string    `gorm:"type:varchar(64);column:field;not null"`
	Protection string    `gorm:"type:varchar(24);column:protection;not null;default:'active'"`
	OwnerTitle string    `gorm:"type:varchar(255);column:owner_title;not null;default:''"`
	OwnerHref  string    `gorm:"type:varchar(255);column:owner_href;not null;default:''"`
	CreatedAt  time.Time `gorm:"column:created_at;not null;default:CURRENT_TIMESTAMP"`
	UpdatedAt  time.Time `gorm:"column:updated_at;not null;default:CURRENT_TIMESTAMP"`
}

func (MediaReference) TableName() string { return "media_references" }

// MediaReferenceAudit 全站素材引用核对与回填运行记录表（media_reference_audits）。
type MediaReferenceAudit struct {
	ID              uuid.UUID      `gorm:"type:uuid;primaryKey"`
	Status          string         `gorm:"type:varchar(20);not null"`
	StartedAt       time.Time      `gorm:"column:started_at;not null;default:CURRENT_TIMESTAMP"`
	CompletedAt     *time.Time     `gorm:"column:completed_at"`
	CheckedSources  datatypes.JSON `gorm:"column:checked_sources;type:jsonb;not null;default:'[]'"`
	FailedSources   datatypes.JSON `gorm:"column:failed_sources;type:jsonb;not null;default:'[]'"`
	ScannedFiles    int            `gorm:"column:scanned_files;not null;default:0"`
	TotalReferences int            `gorm:"column:total_references;not null;default:0"`
	UnresolvedCount int            `gorm:"column:unresolved_count;not null;default:0"`
	ErrorMessage    string         `gorm:"column:error_message;type:text;not null;default:''"`
}

func (MediaReferenceAudit) TableName() string { return "media_reference_audits" }

// MediaUnresolvedReference 核对中无法精确归一到 files.id 的本地或疑似外链路径记录表。
type MediaUnresolvedReference struct {
	ID              uuid.UUID  `gorm:"type:uuid;primaryKey"`
	AuditID         uuid.UUID  `gorm:"type:uuid;column:audit_id;not null;index"`
	OwnerType       string     `gorm:"type:varchar(40);column:owner_type;not null"`
	OwnerID         string     `gorm:"type:varchar(128);column:owner_id;not null"`
	Field           string     `gorm:"type:varchar(64);column:field;not null"`
	OwnerTitle      string     `gorm:"type:varchar(255);column:owner_title;not null;default:''"`
	OwnerHref       string     `gorm:"type:varchar(255);column:owner_href;not null;default:''"`
	RawURL          string     `gorm:"column:raw_url;type:text;not null"`
	CandidateFileID *uuid.UUID `gorm:"type:uuid;column:candidate_file_id"`
	Reason          string     `gorm:"type:varchar(255);not null;default:''"`
	CreatedAt       time.Time  `gorm:"column:created_at;not null;default:CURRENT_TIMESTAMP"`
}

func (MediaUnresolvedReference) TableName() string { return "media_unresolved_references" }
