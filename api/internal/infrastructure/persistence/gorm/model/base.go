// Package model 定义 GORM 表模型（持久化模型，区别于领域实体）。
//
// 持久化模型（PO, Persistence Object）与领域实体（domain.User）分离：
//   - 领域实体表达业务概念，无 GORM tag
//   - 持久化模型表达表结构，带 GORM tag
//
// repository 实现负责两者互转：
//   - 加载：PO → 领域实体（ReconstructUser）
//   - 保存：领域实体 → PO
package model

import (
	"time"

	"github.com/google/uuid"
)

// BaseModel 公共字段基类，可被各 PO 嵌入
//
// 提供 id / created_at / updated_at，对应大多数表的标准字段。
// 使用 uuid.UUID 而非 string，保证类型安全。
type BaseModel struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	CreatedAt time.Time `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
	UpdatedAt time.Time `gorm:"not null;default:CURRENT_TIMESTAMP" json:"updated_at"`
}

// User 用户表持久化模型
//
// 对应数据库 users 表，与 internal/model.User（DTO）和 domain/user.User（领域实体）三分离：
//   - 本模型（PO）：表结构，带 GORM tag，用于持久化
//   - domain/user.User：领域实体，含业务方法，无 tag
//   - internal/model.User（旧 DTO）：API 响应，将逐步废弃
type User struct {
	BaseModel
	Username                 string  `gorm:"type:varchar(32);not null" json:"username"`
	DisplayName              string  `gorm:"type:varchar(32);default:''" json:"display_name"`
	Email                    string  `gorm:"type:varchar(255);not null" json:"email"`
	FederationID             *string `gorm:"column:federation_id" json:"-"`
	FederationIsBot          bool    `gorm:"column:federation_is_bot;not null;default:false" json:"-"`
	FederationBadges         []byte  `gorm:"column:federation_badges;type:jsonb;not null;default:'[]'" json:"-"`
	PasswordHash             string  `gorm:"type:varchar(255);not null" json:"-"`
	AvatarURL                string  `gorm:"type:text" json:"avatar_url"`
	CoverURL                 string  `gorm:"type:text;not null;default:''" json:"cover_url"`
	Bio                      string  `gorm:"type:text" json:"bio"`
	Location                 string  `gorm:"type:varchar(100);not null;default:''" json:"location"`
	Website                  string  `gorm:"type:text;not null;default:''" json:"website"`
	PublicReadingPreferences []byte  `gorm:"type:jsonb;not null;default:'[]'" json:"public_reading_preferences"`
	ProfileHideComments      bool    `gorm:"not null;default:false" json:"profile_hide_comments"`
	ProfileHideAnnotations   bool    `gorm:"not null;default:false" json:"profile_hide_annotations"`
	Role                     string  `gorm:"type:varchar(32);not null;default:'user'" json:"role"`
	// IsRoot root 用户标志位，区分 root 与被委派超管
	IsRoot        bool `gorm:"column:is_root;not null;default:false" json:"is_root"`
	EmailVerified bool `gorm:"not null;default:false" json:"email_verified"`
	IsActive      bool `gorm:"not null;default:false" json:"is_active"`
	// GoogleID/GithubID/Email/Username 的唯一性由 migration 部分唯一索引保证
	// （WHERE deleted_at IS NULL，注销即释放身份），模型不带 unique tag 防 AutoMigrate 重建全量索引
	GoogleID    *string `gorm:"type:varchar(255)" json:"google_id"`
	GithubID    *string `gorm:"type:varchar(255)" json:"github_id"`
	GithubLogin *string `gorm:"type:varchar(39)" json:"github_login,omitempty"`
	RoleID      *int32  `gorm:"index" json:"role_id,omitempty"`
	// DeletedAt 软删除时间戳，NULL=活跃。查询过滤由仓储显式控制（不用 gorm.DeletedAt
	// 的全局过滤：展示路径需要「含已删」查询与登录路径的「排除已删」并存）
	DeletedAt *time.Time `gorm:"column:deleted_at" json:"deleted_at,omitempty"`
}

// TableName 显式指定表名（GORM 默认会复数化为 users，此处显式表达意图）
func (User) TableName() string { return "users" }
