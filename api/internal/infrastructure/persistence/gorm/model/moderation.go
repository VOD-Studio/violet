package model

import (
	"time"

	"github.com/google/uuid"
)

// ModerationScenePolicy 场景风控策略持久化模型。
type ModerationScenePolicy struct {
	Scene                  string    `gorm:"type:text;primaryKey"`
	Enabled                bool      `gorm:"not null;default:true"`
	ExemptAdmin            bool      `gorm:"not null;default:true"`
	ProhibitedAction       string    `gorm:"type:text;not null"`
	SensitiveAction        string    `gorm:"type:text;not null"`
	MildAction             string    `gorm:"type:text;not null"`
	AdAction               string    `gorm:"type:text;not null"`
	BlacklistAction        string    `gorm:"type:text;not null"`
	MaxLinks               int       `gorm:"not null;default:2"`
	TrustApprovedThreshold int       `gorm:"not null;default:0"`
	LLMEnabled             bool      `gorm:"not null;default:false"`
	LLMFallbackAction      string    `gorm:"type:text;not null;default:'review'"`
	UpdatedAt              time.Time `gorm:"not null"`
}

func (ModerationScenePolicy) TableName() string { return "moderation_scene_policies" }

// ModerationTerm 敏感词 / 白名单词 / 自定义正则持久化模型。
type ModerationTerm struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	Kind      string    `gorm:"type:text;not null"`
	Pattern   string    `gorm:"type:text;not null"`
	Category  string    `gorm:"type:text;not null;default:'custom'"`
	Severity  string    `gorm:"type:text;not null;default:'review'"`
	Enabled   bool      `gorm:"not null;default:true"`
	Source    string    `gorm:"type:text;not null;default:'custom'"`
	Note      string    `gorm:"type:text;not null;default:''"`
	CreatedAt time.Time `gorm:"not null"`
	UpdatedAt time.Time `gorm:"not null"`
}

func (ModerationTerm) TableName() string { return "moderation_terms" }

// ModerationBlacklist 黑名单持久化模型。
type ModerationBlacklist struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	Kind      string    `gorm:"type:text;not null"`
	Value     string    `gorm:"type:text;not null"`
	Reason    string    `gorm:"type:text;not null;default:''"`
	Enabled   bool      `gorm:"not null;default:true"`
	CreatedAt time.Time `gorm:"not null"`
	UpdatedAt time.Time `gorm:"not null"`
}

func (ModerationBlacklist) TableName() string { return "moderation_blacklist" }
