package gorm

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func savePoll(tx *gorm.DB, message *domainchat.Message) error {
	poll := message.Poll()
	if poll == nil {
		return nil
	}
	options, err := json.Marshal(poll.Options)
	if err != nil {
		return err
	}
	return tx.Create(&model.ChatPoll{MessageID: message.ID().UUID(), Question: poll.Question, Options: options, MultiSelect: poll.MultiSelect}).Error
}

// FindPoll 读取消息的投票与全部票；消息不是投票或已删除时返回 nil。
func (r *ChatRepository) FindPoll(ctx context.Context, messageID domainshared.ID) (*domainchat.Poll, error) {
	var row model.ChatPoll
	err := r.db.WithContext(ctx).
		Where("message_id = ? AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.id = message_id AND m.deleted_at IS NULL)", messageID.UUID()).
		Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	poll := &domainchat.Poll{Question: row.Question, MultiSelect: row.MultiSelect, ClosedAt: row.ClosedAt}
	if err := json.Unmarshal(row.Options, &poll.Options); err != nil {
		return nil, err
	}
	var votes []model.ChatPollVote
	if err := r.db.WithContext(ctx).Where("message_id = ?", row.MessageID).Order("voted_at, user_id").Find(&votes).Error; err != nil {
		return nil, err
	}
	for _, vote := range votes {
		item := domainchat.PollVote{UserID: domainshared.IDFromUUID(vote.UserID)}
		if err := json.Unmarshal(vote.OptionIDs, &item.OptionIDs); err != nil {
			return nil, err
		}
		poll.Votes = append(poll.Votes, item)
	}
	return poll, nil
}

// SavePollVote 记下一个人的选择，换掉之前的；optionIDs 为空时收回。
func (r *ChatRepository) SavePollVote(ctx context.Context, messageID, userID domainshared.ID, optionIDs []string, now time.Time) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var poll model.ChatPoll
		// 与结束投票互斥，结束后的票不会落进来。
		if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).Take(&poll, "message_id = ?", messageID.UUID()).Error; err != nil {
			return err
		}
		if poll.ClosedAt != nil {
			return domainshared.Conflict("投票已经结束")
		}
		if len(optionIDs) == 0 {
			return tx.Delete(&model.ChatPollVote{}, "message_id = ? AND user_id = ?", messageID.UUID(), userID.UUID()).Error
		}
		body, err := json.Marshal(optionIDs)
		if err != nil {
			return err
		}
		return tx.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "message_id"}, {Name: "user_id"}},
			DoUpdates: clause.AssignmentColumns([]string{"option_ids", "voted_at"}),
		}).Create(&model.ChatPollVote{MessageID: messageID.UUID(), UserID: userID.UUID(), OptionIDs: body, VotedAt: now}).Error
	})
}

// ClosePoll 结束投票，已结束时不变。
func (r *ChatRepository) ClosePoll(ctx context.Context, messageID domainshared.ID, now time.Time) error {
	return r.db.WithContext(ctx).Model(&model.ChatPoll{}).Where("message_id = ? AND closed_at IS NULL", messageID.UUID()).Update("closed_at", now).Error
}
