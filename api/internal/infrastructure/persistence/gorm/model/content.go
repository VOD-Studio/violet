package model

import (
	"time"

	"github.com/google/uuid"
	"github.com/lib/pq"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// Post 文章表持久化模型
type Post struct {
	ID          uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	Title       string    `gorm:"type:varchar(255);not null" json:"title"`
	Slug        string    `gorm:"type:varchar(255)" json:"slug"`
	ContentMD   string    `gorm:"type:text;column:content_md" json:"content_md"`
	ContentHTML string    `gorm:"type:text;column:content_html" json:"content_html"`
	Excerpt     string    `gorm:"type:text" json:"excerpt"`
	CoverImage  string    `gorm:"type:text;column:cover_image" json:"cover_image"`
	Status      string    `gorm:"type:varchar(20);default:draft" json:"status"`
	AuthorID    uuid.UUID `gorm:"type:uuid;column:author_id" json:"author_id"`
	ViewCount   int       `gorm:"default:0" json:"view_count"`
	IsFeatured  bool      `gorm:"default:false" json:"is_featured"`
	// SortOrder 的序列默认值由 SQL 迁移维护；AutoMigrate 与正文保存不得覆盖。
	SortOrder        int64      `gorm:"not null;-:migration" json:"-"`
	ShowSignature    bool       `gorm:"default:false;column:show_signature" json:"show_signature"`
	AllowComments    bool       `gorm:"not null;column:allow_comments" json:"allow_comments"`
	AllowAnnotations bool       `gorm:"not null;column:allow_annotations" json:"allow_annotations"`
	SEOTitle         string     `gorm:"type:varchar(255);column:seo_title" json:"seo_title"`
	SEODescription   string     `gorm:"type:text;column:seo_description" json:"seo_description"`
	PublishedAt      *time.Time `gorm:"column:published_at" json:"published_at,omitempty"`
	ScheduledAt      *time.Time `gorm:"column:scheduled_at" json:"scheduled_at,omitempty"`
	CanonicalURL     *string    `gorm:"type:text;column:canonical_url" json:"canonical_url,omitempty"`
	// 章节归属三列（migration 102，PRD-0021）：series_id 单值即一章只属一书。
	// post 域聚合不感知书——Save 时 Omit 三列防全量覆盖（见 post_repo.Save）；
	// 归属写路径在 series 仓储（map Updates 直写）。
	SeriesID        *uuid.UUID `gorm:"type:uuid;column:series_id" json:"series_id,omitempty"`
	SeriesSectionID *uuid.UUID `gorm:"type:uuid;column:series_section_id" json:"series_section_id,omitempty"`
	ChapterOrder    *int       `gorm:"column:chapter_order" json:"chapter_order,omitempty"`
	CreatedAt       time.Time  `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
	UpdatedAt       time.Time  `gorm:"not null;default:CURRENT_TIMESTAMP" json:"updated_at"`
	// 软删除：GORM 识别 gorm.DeletedAt 后 Delete 自动改 UPDATE，查询自动过滤 deleted_at IS NULL。
	// 不加 index tag，索引由 migration 038 以部分索引建立，避免 AutoMigrate 建全表索引覆盖。
	DeletedAt gorm.DeletedAt `gorm:"column:deleted_at" json:"deleted_at,omitempty"`

	// 多对多关联标签
	Tags []Tag `gorm:"many2many:post_tags;"`
}

func (Post) TableName() string { return "posts" }

// PostVersion 文章历史版本表
type PostVersion struct {
	ID          uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()" json:"id"`
	PostID      uuid.UUID `gorm:"type:uuid;column:post_id;index;not null" json:"post_id"`
	Title       string    `gorm:"type:varchar(255);not null" json:"title"`
	ContentMD   string    `gorm:"type:text;column:content_md" json:"content_md"`
	ContentHTML string    `gorm:"type:text;column:content_html" json:"content_html"`
	Excerpt     string    `gorm:"type:text" json:"excerpt"`
	CoverImage  string    `gorm:"type:text;column:cover_image" json:"cover_image"`
	Tags        string    `gorm:"type:jsonb" json:"tags"`                               // JSON array of tag names
	EditorID    uuid.UUID `gorm:"type:uuid;column:editor_id;not null" json:"editor_id"` // 编辑这一版的操作人，与 Post.AuthorID（所有者）区分
	Summary     string    `gorm:"type:varchar(255)" json:"summary"`
	CreatedAt   time.Time `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
}

func (PostVersion) TableName() string { return "post_versions" }

// Tag 标签表持久化模型
type Tag struct {
	ID        int32     `gorm:"primaryKey;autoIncrement" json:"id"`
	Name      string    `gorm:"type:varchar(50);unique" json:"name"`
	Slug      string    `gorm:"type:varchar(50);unique" json:"slug"`
	CreatedAt time.Time `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
}

func (Tag) TableName() string { return "tags" }

// PostView 文章浏览记录表（供 admin 趋势统计）
type PostView struct {
	ID        int64     `gorm:"primaryKey;autoIncrement" json:"id"`
	PostID    uuid.UUID `gorm:"type:uuid;column:post_id;index" json:"post_id"`
	IPAddress string    `gorm:"type:varchar(45);column:ip_address" json:"ip_address"`
	UserAgent string    `gorm:"type:text;column:user_agent" json:"user_agent"`
	CreatedAt time.Time `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
}

func (PostView) TableName() string { return "post_views" }

// Comment 评论表持久化模型
type Comment struct {
	ID       uuid.UUID  `gorm:"type:uuid;primaryKey" json:"id"`
	PostID   uuid.UUID  `gorm:"type:uuid;column:post_id" json:"post_id"`
	ParentID *uuid.UUID `gorm:"type:uuid;column:parent_id" json:"parent_id,omitempty"`
	Path     string     `gorm:"type:text" json:"path"`
	Depth    int16      `gorm:"type:smallint" json:"depth"`
	// CreatedBy 登录评论者的 user id（双轨认证，PRD-0001）。
	// 匿名为 nil；非空表示登录评论（批注强制非空）。对应 comments.created_by 列。
	CreatedBy   *uuid.UUID `gorm:"type:uuid;column:created_by" json:"created_by,omitempty"`
	AuthorName  string     `gorm:"type:varchar(100);column:author_name" json:"author_name"`
	AuthorEmail string     `gorm:"type:varchar(255);column:author_email" json:"author_email"`
	AuthorURL   string     `gorm:"type:text;column:author_url" json:"author_url"`
	AvatarURL   string     `gorm:"type:varchar(512);column:avatar_url" json:"avatar_url"`
	Body        string     `gorm:"type:text" json:"body"`
	Pictures    []byte     `gorm:"type:jsonb;default:'[]'" json:"pictures"`

	// anchor 5 列：选区批注锚点（PRD-0001 Issue-0003）。
	// 全部 nullable，自由评论全空，批注全有；DB CHECK 约束保证 anchor 非空时 created_by 非空。
	AnchorBlockID       *string `gorm:"type:varchar(16);column:anchor_block_id" json:"anchor_block_id,omitempty"`
	AnchorStartOffset   *int    `gorm:"column:anchor_start_offset" json:"anchor_start_offset,omitempty"`
	AnchorEndOffset     *int    `gorm:"column:anchor_end_offset" json:"anchor_end_offset,omitempty"`
	AnchorSelectedText  *string `gorm:"type:text;column:anchor_selected_text" json:"anchor_selected_text,omitempty"`
	AnchorBlockTextHash *string `gorm:"type:varchar(16);column:anchor_block_text_hash" json:"anchor_block_text_hash,omitempty"`

	Status    string `gorm:"type:varchar(20);default:pending" json:"status"`
	IPHash    string `gorm:"type:varchar(64);column:ip_hash" json:"ip_hash"`
	UserAgent string `gorm:"type:text;column:user_agent" json:"user_agent"`
	// IsAI MCP/AI agent 发表标记（comments.is_ai）；展示专用头像与 AI 徽章。
	IsAI bool `gorm:"column:is_ai;not null;default:false" json:"is_ai"`
	// ModerationHits 落库时命中的真实风控规则摘要数组（JSONB）
	ModerationHits []byte    `gorm:"type:jsonb;column:moderation_hits;not null;default:'[]'" json:"moderation_hits"`
	CreatedAt      time.Time `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
	UpdatedAt      time.Time `gorm:"not null;default:CURRENT_TIMESTAMP" json:"updated_at"`
}

func (Comment) TableName() string { return "comments" }

// CommentReaction 评论反应表
type CommentReaction struct {
	ID        uuid.UUID  `gorm:"type:uuid;primaryKey" json:"id"`
	CommentID uuid.UUID  `gorm:"type:uuid;column:comment_id;uniqueIndex:unique_user_reaction" json:"comment_id"`
	EmojiID   int32      `gorm:"column:emoji_id;uniqueIndex:unique_user_reaction" json:"emoji_id"`
	UserID    *uuid.UUID `gorm:"type:uuid;column:user_id;uniqueIndex:unique_user_reaction" json:"user_id,omitempty"`
	IPHash    string     `gorm:"type:varchar(64);column:ip_hash" json:"ip_hash"`
	CreatedAt time.Time  `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
}

func (CommentReaction) TableName() string { return "comment_reactions" }

// Announcement 公告表
type Announcement struct {
	ID          int32                       `gorm:"primaryKey;autoIncrement" json:"id"`
	Title       string                      `gorm:"type:varchar(255);not null" json:"title"`
	Content     string                      `gorm:"type:text;not null" json:"content"`
	Type        string                      `gorm:"type:varchar(20);default:info" json:"type"`
	Display     string                      `gorm:"type:varchar(20);default:banner" json:"display"`
	IsActive    bool                        `gorm:"default:true" json:"is_active"`
	StartTime   *time.Time                  `gorm:"column:start_time" json:"start_time,omitempty"`
	EndTime     *time.Time                  `gorm:"column:end_time" json:"end_time,omitempty"`
	SortOrder   int                         `gorm:"default:0" json:"sort_order"`
	Affects     datatypes.JSONSlice[string] `gorm:"type:jsonb" json:"affects,omitempty"`
	ContentMD   string                      `gorm:"type:text;column:content_md" json:"content_md,omitempty"`
	ContentHTML string                      `gorm:"type:text;column:content_html" json:"content_html,omitempty"`
	CoverImage  string                      `gorm:"type:text;column:cover_image" json:"cover_image,omitempty"`
	Excerpt     string                      `gorm:"type:text" json:"excerpt,omitempty"`
	LinkURL     string                      `gorm:"type:text;not null;default:''" json:"link_url,omitempty"`
	LinkText    string                      `gorm:"type:text;not null;default:''" json:"link_text,omitempty"`
	CreatedBy   *uuid.UUID                  `gorm:"type:uuid;column:created_by" json:"created_by,omitempty"`
	CreatedAt   time.Time                   `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
	UpdatedAt   time.Time                   `gorm:"not null;default:CURRENT_TIMESTAMP" json:"updated_at"`
}

func (Announcement) TableName() string { return "announcements" }

// Project 项目表
type Project struct {
	ID          uuid.UUID      `gorm:"type:uuid;primaryKey" json:"id"`
	Title       string         `gorm:"type:varchar(255);not null" json:"title"`
	Slug        string         `gorm:"type:varchar(255);not null;uniqueIndex:projects_slug_key" json:"slug"`
	Description string         `gorm:"type:text" json:"description"`
	URL         string         `gorm:"type:text" json:"url"`
	GithubURL   string         `gorm:"type:text;column:github_url" json:"github_url"`
	ImageURL    string         `gorm:"type:text;column:image_url" json:"image_url"`
	DocsURL     string         `gorm:"type:text;column:docs_url;not null;default:''" json:"docs_url"`
	Status      string         `gorm:"type:text;not null;default:active" json:"status"`
	TechStack   pq.StringArray `gorm:"type:text[];column:tech_stack" json:"tech_stack"`
	SortOrder   int            `gorm:"default:0" json:"sort_order"`
	CreatedAt   time.Time      `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
	UpdatedAt   time.Time      `gorm:"not null;default:CURRENT_TIMESTAMP" json:"updated_at"`
}

func (Project) TableName() string { return "projects" }

// EmojiGroup 表情分组表
type EmojiGroup struct {
	ID        int32     `gorm:"primaryKey;autoIncrement" json:"id"`
	Name      string    `gorm:"type:varchar(50);unique" json:"name"`
	Source    string    `gorm:"type:varchar(30);default:system" json:"source"`
	CoverURL  string    `gorm:"type:varchar(500);column:cover_url" json:"cover_url"`
	SortOrder int       `gorm:"default:0" json:"sort_order"`
	IsEnabled bool      `gorm:"default:true" json:"is_enabled"`
	Type      int       `gorm:"type:smallint;default:2" json:"type"`
	Meta      []byte    `gorm:"type:jsonb" json:"meta"`
	CreatedAt time.Time `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
	UpdatedAt time.Time `gorm:"not null;default:CURRENT_TIMESTAMP" json:"updated_at"`

	Emojis []Emoji `gorm:"foreignKey:GroupID"`
}

func (EmojiGroup) TableName() string { return "emoji_groups" }

// Emoji 表情表
type Emoji struct {
	ID          int32     `gorm:"primaryKey;autoIncrement" json:"id"`
	GroupID     int32     `gorm:"column:group_id" json:"group_id"`
	Name        string    `gorm:"type:varchar(50)" json:"name"`
	URL         string    `gorm:"type:varchar(500)" json:"url"`
	SourceURL   string    `gorm:"type:varchar(500);column:source_url" json:"source_url"`
	GifURL      string    `gorm:"type:varchar(500);column:gif_url" json:"gif_url"`
	TextContent string    `gorm:"type:varchar(50);column:text_content" json:"text_content"`
	SortOrder   int       `gorm:"default:0" json:"sort_order"`
	Meta        []byte    `gorm:"type:jsonb" json:"meta"`
	CreatedAt   time.Time `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`

	Group *EmojiGroup `gorm:"foreignKey:GroupID"`
}

func (Emoji) TableName() string { return "emojis" }

// File 文件表
type File struct {
	ID                     uuid.UUID  `gorm:"type:uuid;primaryKey" json:"id"`
	OwnerID                uuid.UUID  `gorm:"type:uuid;column:owner_id" json:"owner_id"`
	Purpose                string     `gorm:"type:varchar(20)" json:"purpose"`
	OriginalName           string     `gorm:"type:varchar(255);column:original_name" json:"original_name"`
	Path                   string     `gorm:"type:varchar(500)" json:"path"`
	URL                    string     `gorm:"type:varchar(500)" json:"url"`
	Size                   int64      `gorm:"type:bigint" json:"size"`
	MimeType               string     `gorm:"type:varchar(100);column:mime_type" json:"mime_type"`
	FileHash               string     `gorm:"type:varchar(64);column:file_hash" json:"file_hash"`
	Width                  *int       `gorm:"type:integer" json:"width,omitempty"`
	Height                 *int       `gorm:"type:integer" json:"height,omitempty"`
	Thumbnail              string     `gorm:"type:varchar(500)" json:"thumbnail"`
	Status                 string     `gorm:"type:varchar(20);default:pending" json:"status"`
	RefCount               int        `gorm:"default:0" json:"ref_count"`
	AltText                string     `gorm:"type:varchar(500);column:alt_text;default:''" json:"alt_text"`
	Category               string     `gorm:"type:varchar(50);column:category;default:''" json:"category"`
	DeletedAt              *time.Time `gorm:"column:deleted_at" json:"deleted_at,omitempty"`
	LastDereferencedAt     *time.Time `gorm:"column:last_dereferenced_at" json:"last_dereferenced_at,omitempty"`
	LastDereferencedReason string     `gorm:"type:varchar(120);column:last_dereferenced_reason;not null;default:''" json:"last_dereferenced_reason"`
	RefVerifiedAt          *time.Time `gorm:"column:ref_verified_at" json:"ref_verified_at,omitempty"`
	CreatedAt              time.Time  `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
	UpdatedAt              time.Time  `gorm:"not null;default:CURRENT_TIMESTAMP" json:"updated_at"`
}

func (File) TableName() string { return "files" }

// FileStatus 文件状态常量
type FileStatus string

const (
	FileStatusPending    FileStatus = "pending"
	FileStatusProcessing FileStatus = "processing"
	FileStatusReady      FileStatus = "ready"
	FileStatusFailed     FileStatus = "failed"
	FileStatusDeleting   FileStatus = "deleting"
	FileStatusDeleted    FileStatus = "deleted"
)

// SessionStatus 上传会话状态类型
type SessionStatus string

const (
	SessionStatusActive    SessionStatus = "active"
	SessionStatusMerging   SessionStatus = "merging"
	SessionStatusCompleted SessionStatus = "completed"
	SessionStatusExpired   SessionStatus = "expired"
	SessionStatusCancelled SessionStatus = "cancelled"
)

// UploadSession 分片上传会话 PO
type UploadSession struct {
	ID             uuid.UUID                `gorm:"type:uuid;primaryKey;default:gen_random_uuid()" json:"uploadId"`
	UserID         uuid.UUID                `gorm:"type:uuid;not null;index" json:"userId"`
	FileName       string                   `gorm:"size:255;not null" json:"fileName"`
	FileSize       int64                    `gorm:"not null" json:"fileSize"`
	FileHash       string                   `gorm:"size:64;not null;index" json:"fileHash"`
	MimeType       string                   `gorm:"size:100;not null" json:"mimeType"`
	Purpose        string                   `gorm:"column:purpose;size:20;not null;default:material" json:"purpose"`
	ChunkSize      int                      `gorm:"not null;default:5242880" json:"chunkSize"`
	TotalChunks    int                      `gorm:"not null" json:"totalChunks"`
	UploadedChunks datatypes.JSONSlice[int] `gorm:"type:jsonb;not null" json:"uploadedChunks"`
	Status         SessionStatus            `gorm:"size:20;not null;default:active;index" json:"status"`
	TmpPath        string                   `gorm:"size:500;not null" json:"-"`
	ResultFileID   *uuid.UUID               `gorm:"type:uuid;column:result_file_id" json:"resultFileId,omitempty"`
	ExpiresAt      time.Time                `gorm:"not null;index" json:"expiresAt"`
	CreatedAt      time.Time                `json:"createdAt"`
	UpdatedAt      time.Time                `json:"updatedAt"`
}

func (UploadSession) TableName() string { return "upload_sessions" }
