package model

import (
	"time"

	"github.com/google/uuid"
)

// ChatBotQueue 排在后面等灵伴回应的一条消息。
type ChatBotQueue struct {
	MessageID      uuid.UUID `gorm:"type:uuid;column:message_id;primaryKey"`
	ConversationID uuid.UUID `gorm:"type:uuid;column:conversation_id;not null"`
	UpdatedAt      time.Time `gorm:"column:updated_at;not null;autoUpdateTime:false"`
}

// TableName 显式指定表名。
func (ChatBotQueue) TableName() string { return "chat_bot_queue" }
