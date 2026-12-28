package gorm

import (
	"context"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	appmofubot "violet-api/internal/application/mofubot"
	"violet-api/internal/domain/shared"
)

const chatBotPauses = "chat_bot_pauses"

type ChatBotPauses struct{ db *gorm.DB }

type chatBotPause struct {
	BotUserID uuid.UUID
	Peer      string
	RoomID    *uuid.UUID
	Function  string
}

func NewChatBotPauses(db *gorm.DB) *ChatBotPauses { return &ChatBotPauses{db: db} }

func (r *ChatBotPauses) Pauses(ctx context.Context, bot shared.ID, peer string, room shared.ID) (map[string]appmofubot.GrantPause, error) {
	q := r.db.WithContext(ctx).Table(chatBotPauses).Where("bot_user_id = ? AND peer = ?", bot.UUID(), peer)
	if room.IsZero() {
		q = q.Where("room_id IS NULL")
	} else {
		q = q.Where("(room_id IS NULL OR room_id = ?)", room.UUID())
	}
	var rows []chatBotPause
	if err := q.Select("room_id", "function").Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make(map[string]appmofubot.GrantPause, len(rows))
	for _, row := range rows {
		pause := out[row.Function]
		if row.RoomID == nil {
			pause.Site = true
		} else {
			pause.Room = true
		}
		out[row.Function] = pause
	}
	return out, nil
}

func (r *ChatBotPauses) SetPaused(ctx context.Context, bot shared.ID, peer string, room shared.ID, functions []string, paused bool) error {
	q := r.db.WithContext(ctx).Table(chatBotPauses)
	if paused {
		var roomID *uuid.UUID
		if !room.IsZero() {
			id := room.UUID()
			roomID = &id
		}
		rows := make([]chatBotPause, len(functions))
		for i, name := range functions {
			rows[i] = chatBotPause{BotUserID: bot.UUID(), Peer: peer, RoomID: roomID, Function: name}
		}
		return q.Clauses(clause.OnConflict{DoNothing: true}).Create(&rows).Error
	}
	q = q.Where("bot_user_id = ? AND peer = ? AND function IN ?", bot.UUID(), peer, functions)
	if room.IsZero() {
		q = q.Where("room_id IS NULL")
	} else {
		q = q.Where("room_id = ?", room.UUID())
	}
	return q.Delete(&chatBotPause{}).Error
}
