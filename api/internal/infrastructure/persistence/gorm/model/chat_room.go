package model

import (
	"time"

	"github.com/google/uuid"
)

// ChatRoomBan 不能再加入房间的人。
type ChatRoomBan struct {
	ConversationID uuid.UUID  `gorm:"type:uuid;column:conversation_id;primaryKey"`
	UserID         uuid.UUID  `gorm:"type:uuid;column:user_id;primaryKey"`
	BannedBy       *uuid.UUID `gorm:"type:uuid;column:banned_by"`
	CreatedAt      time.Time  `gorm:"not null"`
}

// TableName 显式指定表名。
func (ChatRoomBan) TableName() string { return "chat_room_bans" }

// ChatJoinRequest 等待同意的加入申请。
type ChatJoinRequest struct {
	ConversationID uuid.UUID `gorm:"type:uuid;column:conversation_id;primaryKey"`
	UserID         uuid.UUID `gorm:"type:uuid;column:user_id;primaryKey"`
	InvitedBy      uuid.UUID `gorm:"type:uuid;column:invited_by;not null"`
	CreatedAt      time.Time `gorm:"not null"`
}

// TableName 显式指定表名。
func (ChatJoinRequest) TableName() string { return "chat_join_requests" }

// ChatMessageReport 对一条消息的举报。
type ChatMessageReport struct {
	MessageID      uuid.UUID  `gorm:"type:uuid;column:message_id;primaryKey"`
	ReporterID     uuid.UUID  `gorm:"type:uuid;column:reporter_id;primaryKey"`
	ConversationID uuid.UUID  `gorm:"type:uuid;column:conversation_id;not null"`
	Reason         string     `gorm:"column:reason;not null"`
	CreatedAt      time.Time  `gorm:"not null"`
	ResolvedAt     *time.Time `gorm:"column:resolved_at"`
}

// TableName 显式指定表名。
func (ChatMessageReport) TableName() string { return "chat_message_reports" }

// ChatRoomLog 房间操作记录。
type ChatRoomLog struct {
	ID             int64      `gorm:"primaryKey;autoIncrement"`
	ConversationID uuid.UUID  `gorm:"type:uuid;column:conversation_id;not null"`
	ActorID        *uuid.UUID `gorm:"type:uuid;column:actor_id"`
	Action         string     `gorm:"column:action;not null"`
	TargetID       *uuid.UUID `gorm:"type:uuid;column:target_id"`
	Detail         string     `gorm:"column:detail;not null"`
	CreatedAt      time.Time  `gorm:"not null"`
}

// TableName 显式指定表名。
func (ChatRoomLog) TableName() string { return "chat_room_logs" }
