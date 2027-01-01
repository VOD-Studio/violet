package model

import (
	"encoding/json"
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

// ChatConversation 聊天会话持久化模型。
type ChatConversation struct {
	ID              uuid.UUID  `gorm:"type:uuid;primaryKey" json:"id"`
	Kind            string     `gorm:"type:varchar(16);not null" json:"kind"`
	OwnerID         uuid.UUID  `gorm:"type:uuid;column:owner_id;not null" json:"owner_id"`
	Title           string     `gorm:"type:varchar(80);not null;default:''" json:"title"`
	LastMessageAt   *time.Time `gorm:"column:last_message_at" json:"last_message_at,omitempty"`
	Description     string     `gorm:"type:varchar(200);not null;default:''" json:"description"`
	ArchivedAt      *time.Time `gorm:"column:archived_at" json:"archived_at,omitempty"`
	OnlyAdminsSpeak bool       `gorm:"column:only_admins_speak;not null;default:false" json:"-"`
	SlowModeSeconds int        `gorm:"column:slow_mode_seconds;not null;default:0" json:"-"`
	JoinApproval    bool       `gorm:"column:join_approval;not null;default:false" json:"-"`
	CreatedAt       time.Time  `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
	UpdatedAt       time.Time  `gorm:"not null;default:CURRENT_TIMESTAMP" json:"updated_at"`
}

// TableName 显式指定表名。
func (ChatConversation) TableName() string { return "chat_conversations" }

// ChatConversationMember 会话成员持久化模型。
type ChatConversationMember struct {
	ConversationID uuid.UUID  `gorm:"type:uuid;column:conversation_id;primaryKey" json:"conversation_id"`
	UserID         uuid.UUID  `gorm:"type:uuid;column:user_id;primaryKey" json:"user_id"`
	Role           string     `gorm:"type:varchar(16);not null" json:"role"`
	JoinedAt       time.Time  `gorm:"not null;default:CURRENT_TIMESTAMP" json:"joined_at"`
	LeftAt         *time.Time `gorm:"column:left_at" json:"left_at,omitempty"`
	IsMuted        bool       `gorm:"column:is_muted;not null;default:false" json:"is_muted"`
	Silenced       bool       `gorm:"column:silenced;not null;default:false" json:"silenced"`
	SilencedUntil  *time.Time `gorm:"column:silenced_until" json:"-"`
	SilencedReason string     `gorm:"column:silenced_reason;not null;default:''" json:"-"`
	PinnedAt       *time.Time `gorm:"column:pinned_at" json:"-"`
	Removed        bool       `gorm:"column:removed;not null;default:false" json:"-"`
	RemovedBy      *uuid.UUID `gorm:"type:uuid;column:removed_by" json:"-"`
	InvitedBy      *uuid.UUID `gorm:"type:uuid;column:invited_by" json:"-"`
}

// TableName 显式指定表名。
func (ChatConversationMember) TableName() string { return "chat_conversation_members" }

func (m ChatConversationMember) IsSilencedAt(now time.Time) bool {
	return m.Silenced && (m.SilencedUntil == nil || m.SilencedUntil.After(now))
}

// ChatDirectPair 一对一会话唯一配对持久化模型。
type ChatDirectPair struct {
	ConversationID uuid.UUID `gorm:"type:uuid;column:conversation_id;primaryKey" json:"conversation_id"`
	UserAID        uuid.UUID `gorm:"type:uuid;column:user_a_id;not null" json:"user_a_id"`
	UserBID        uuid.UUID `gorm:"type:uuid;column:user_b_id;not null" json:"user_b_id"`
}

// TableName 显式指定表名。
func (ChatDirectPair) TableName() string { return "chat_direct_pairs" }

// ChatMessage 聊天消息持久化模型。
type ChatMessage struct {
	ID             uuid.UUID       `gorm:"type:uuid;primaryKey" json:"id"`
	ConversationID uuid.UUID       `gorm:"type:uuid;column:conversation_id;not null" json:"conversation_id"`
	SenderID       uuid.UUID       `gorm:"type:uuid;column:sender_id;not null" json:"sender_id"`
	MessageType    string          `gorm:"type:varchar(16);column:message_type;not null" json:"message_type"`
	Content        string          `gorm:"type:text;not null;default:''" json:"content"`
	Sticker        bool            `gorm:"column:sticker;not null;default:false" json:"sticker"`
	SharedTweetID  *uuid.UUID      `gorm:"type:uuid;column:shared_tweet_id" json:"shared_tweet_id,omitempty"`
	MusicShare     *ChatMusicShare `gorm:"column:music_share;type:jsonb;serializer:json" json:"music_share,omitempty"`
	ReplyToID      *uuid.UUID      `gorm:"type:uuid;column:reply_to_id" json:"reply_to_id,omitempty"`
	ForwardedFrom  *uuid.UUID      `gorm:"type:uuid;column:forwarded_from" json:"-"`
	IdempotencyKey string          `gorm:"type:varchar(128);column:idempotency_key;not null" json:"-"`
	DeletedAt      *time.Time      `gorm:"column:deleted_at" json:"deleted_at,omitempty"`
	DeletedBy      *uuid.UUID      `gorm:"type:uuid;column:deleted_by" json:"deleted_by,omitempty"`
	Cleared        bool            `gorm:"column:cleared;not null;default:false" json:"-"`
	EditedAt       *time.Time      `gorm:"column:edited_at" json:"edited_at,omitempty"`
	BotStatus      *string         `gorm:"column:bot_status" json:"bot_status,omitempty"`
	BotThinking    string          `gorm:"column:bot_thinking" json:"-"`
	BotToolCalls   datatypes.JSON  `gorm:"column:bot_tool_calls;type:jsonb;not null;default:'[]'" json:"-"`
	BotDetails     datatypes.JSON  `gorm:"column:bot_details;type:jsonb;not null;default:'{}'" json:"-"`
	BotRevision    int64           `gorm:"column:bot_revision" json:"bot_revision"`
	BotUpdatedAt   *time.Time      `gorm:"column:bot_updated_at" json:"bot_updated_at,omitempty"`
	CreatedAt      time.Time       `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
	UpdatedAt      time.Time       `gorm:"not null;default:CURRENT_TIMESTAMP" json:"updated_at"`
}

// TableName 显式指定表名。
func (ChatMessage) TableName() string { return "chat_messages" }

// ChatMessagePin 置顶消息持久化模型。
type ChatMessagePin struct {
	MessageID      uuid.UUID  `gorm:"type:uuid;column:message_id;primaryKey"`
	ConversationID uuid.UUID  `gorm:"type:uuid;column:conversation_id;not null"`
	PinnedBy       *uuid.UUID `gorm:"type:uuid;column:pinned_by"`
	PinnedAt       time.Time  `gorm:"column:pinned_at;not null"`
}

// TableName 显式指定表名。
func (ChatMessagePin) TableName() string { return "chat_message_pins" }

type ChatMusicShare struct {
	TrackID    string   `json:"track_id"`
	Title      string   `json:"title"`
	Artists    []string `json:"artists"`
	DurationMS int64    `json:"duration_ms"`
	CoverURL   string   `json:"cover_url"`
}

// ChatMessageMedia 聊天消息图片媒体关联持久化模型；position 为输入流中的占位符顺序。
type ChatMessageMedia struct {
	MessageID uuid.UUID `gorm:"type:uuid;column:message_id;primaryKey" json:"message_id"`
	MediaID   uuid.UUID `gorm:"type:uuid;column:media_id;primaryKey" json:"media_id"`
	Position  int16     `gorm:"column:position;not null" json:"position"`
}

// TableName 显式指定表名。
func (ChatMessageMedia) TableName() string { return "chat_message_media" }

// ChatMessageReaction 聊天消息反应持久化模型。
type ChatMessageReaction struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	MessageID uuid.UUID `gorm:"type:uuid;column:message_id;not null" json:"message_id"`
	EmojiID   int32     `gorm:"column:emoji_id;not null" json:"emoji_id"`
	UserID    uuid.UUID `gorm:"type:uuid;column:user_id;not null" json:"user_id"`
	CreatedAt time.Time `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
}

// TableName 显式指定表名。
func (ChatMessageReaction) TableName() string { return "chat_message_reactions" }

// ChatReadPosition 用户阅读位置持久化模型。
type ChatReadPosition struct {
	ConversationID uuid.UUID  `gorm:"type:uuid;column:conversation_id;primaryKey" json:"conversation_id"`
	UserID         uuid.UUID  `gorm:"type:uuid;column:user_id;primaryKey" json:"user_id"`
	LastMessageID  *uuid.UUID `gorm:"type:uuid;column:last_message_id" json:"last_message_id,omitempty"`
	ReadAt         *time.Time `gorm:"column:read_at" json:"read_at,omitempty"`
}

// TableName 显式指定表名。
func (ChatReadPosition) TableName() string { return "chat_read_positions" }

// ChatEvent 用户聊天事件持久化模型。
type ChatEvent struct {
	Sequence  int64          `gorm:"primaryKey;autoIncrement" json:"sequence"`
	UserID    uuid.UUID      `gorm:"type:uuid;column:user_id;not null;index" json:"user_id"`
	EventType string         `gorm:"type:varchar(40);column:event_type;not null" json:"event_type"`
	Payload   datatypes.JSON `gorm:"type:jsonb;not null;default:'{}'" json:"payload"`
	CreatedAt time.Time      `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
}

// TableName 显式指定表名。
func (ChatEvent) TableName() string { return "chat_events" }

// ChatPushSubscription 浏览器推送订阅持久化模型。
type ChatPushSubscription struct {
	UserID      uuid.UUID `gorm:"type:uuid;column:user_id;not null;index" json:"user_id"`
	Endpoint    string    `gorm:"type:text;primaryKey" json:"endpoint"`
	P256DH      string    `gorm:"type:text;column:p256dh;not null" json:"p256dh"`
	Auth        string    `gorm:"type:text;not null" json:"auth"`
	UserAgent   string    `gorm:"type:text;column:user_agent;not null;default:''" json:"user_agent"`
	ShowPreview bool      `gorm:"column:show_preview;not null;default:false" json:"show_preview"`
	CreatedAt   time.Time `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
	UpdatedAt   time.Time `gorm:"not null;default:CURRENT_TIMESTAMP" json:"updated_at"`
}

// TableName 显式指定表名。
func (ChatPushSubscription) TableName() string { return "chat_push_subscriptions" }

// ChatBot 自动账号持久化模型（对应 chat_bots 表）。
//
// enabled 刻意不带 gorm default tag：带 default 时 GORM 建插会跳过 false 零值，
// 使「创建即停用」被 DB 默认值静默改成启用。token_hash 与 token_encrypted 两列已停用，不再读写。
type ChatBot struct {
	ID                      uuid.UUID  `gorm:"type:uuid;primaryKey" json:"id"`
	UserID                  uuid.UUID  `gorm:"type:uuid;column:user_id;uniqueIndex;not null" json:"user_id"`
	Name                    string     `gorm:"type:varchar(80);not null" json:"name"`
	Description             string     `gorm:"type:varchar(240);not null;default:''" json:"description"`
	AvatarID                *uuid.UUID `gorm:"type:uuid;column:avatar_id" json:"avatar_id,omitempty"`
	Enabled                 bool       `gorm:"column:enabled;not null" json:"enabled"`
	ShowThinking            bool       `gorm:"column:show_thinking;not null" json:"show_thinking"`
	ThinkingDefaultExpanded bool       `gorm:"column:thinking_default_expanded;not null" json:"thinking_default_expanded"`
	CreatedAt               time.Time  `gorm:"not null;default:CURRENT_TIMESTAMP" json:"created_at"`
	UpdatedAt               time.Time  `gorm:"not null;default:CURRENT_TIMESTAMP" json:"updated_at"`
}

// TableName 显式指定表名。
func (ChatBot) TableName() string { return "chat_bots" }

// ChatUserSettings 用户的聊天设置，目前只有在线状态是否对其他成员隐身。
type ChatUserSettings struct {
	UserID     uuid.UUID `gorm:"type:uuid;column:user_id;primaryKey"`
	HideOnline bool      `gorm:"column:hide_online;not null"`
	UpdatedAt  time.Time `gorm:"not null;default:CURRENT_TIMESTAMP"`
}

func (ChatUserSettings) TableName() string { return "chat_user_settings" }

// ChatPoll 本站计票的投票持久化模型。
type ChatPoll struct {
	MessageID   uuid.UUID       `gorm:"type:uuid;column:message_id;primaryKey"`
	Question    string          `gorm:"column:question;not null"`
	Options     json.RawMessage `gorm:"type:jsonb;column:options;not null"`
	MultiSelect bool            `gorm:"column:multi_select;not null"`
	ClosedAt    *time.Time      `gorm:"column:closed_at"`
}

// TableName 显式指定表名。
func (ChatPoll) TableName() string { return "chat_polls" }

// ChatPollVote 投票选择持久化模型。
type ChatPollVote struct {
	MessageID uuid.UUID       `gorm:"type:uuid;column:message_id;primaryKey"`
	UserID    uuid.UUID       `gorm:"type:uuid;column:user_id;primaryKey"`
	OptionIDs json.RawMessage `gorm:"type:jsonb;column:option_ids;not null"`
	VotedAt   time.Time       `gorm:"column:voted_at;not null"`
}

// TableName 显式指定表名。
func (ChatPollVote) TableName() string { return "chat_poll_votes" }

// ChatMessageVideo 视频消息一档清晰度的持久化模型。
type ChatMessageVideo struct {
	MessageID uuid.UUID  `gorm:"type:uuid;column:message_id;primaryKey"`
	Quality   string     `gorm:"type:varchar(16);column:quality;primaryKey"`
	MediaID   *uuid.UUID `gorm:"type:uuid;column:media_id"`
}

// TableName 显式指定表名。
func (ChatMessageVideo) TableName() string { return "chat_message_videos" }
