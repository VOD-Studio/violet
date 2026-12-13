package gorm

import (
	"context"
	"errors"
	"net/url"
	"strings"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	domainchatreaction "violet-api/internal/domain/chatreaction"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// ChatMessageReactionStore 实现聊天消息反应存储端口。
type ChatMessageReactionStore struct {
	db                          *gorm.DB
	hasFederationReactionsTable bool
}

// NewChatMessageReactionStore 创建聊天消息反应存储。
func NewChatMessageReactionStore(db *gorm.DB) *ChatMessageReactionStore {
	return &ChatMessageReactionStore{
		db:                          db,
		hasFederationReactionsTable: db != nil && db.Migrator().HasTable("chat_federation_reactions"),
	}
}

// ListByMessages 批量查询消息反应，并标记当前用户已添加的表情。
func (s *ChatMessageReactionStore) ListByMessages(ctx context.Context, messageIDs []domainshared.ID, viewerUserID domainshared.ID) (map[string][]domainchatreaction.AggregatedReaction, error) {
	result := make(map[string][]domainchatreaction.AggregatedReaction, len(messageIDs))
	if len(messageIDs) == 0 {
		return result, nil
	}

	ids := make([]uuid.UUID, 0, len(messageIDs))
	for _, messageID := range messageIDs {
		ids = append(ids, messageID.UUID())
	}
	var rows []struct {
		MessageID uuid.UUID `gorm:"column:message_id"`
		EmojiID   int32     `gorm:"column:emoji_id"`
		EmojiName string    `gorm:"column:emoji_name"`
		EmojiURL  string    `gorm:"column:emoji_url"`
		GifURL    string    `gorm:"column:gif_url"`
		Count     int64     `gorm:"column:count"`
		SelfInt   int       `gorm:"column:self_int"`
	}
	if err := s.db.WithContext(ctx).
		Table("chat_message_reactions cmr").
		Select("cmr.message_id, cmr.emoji_id, e.name AS emoji_name, e.url AS emoji_url, e.gif_url AS gif_url, COUNT(*) AS count, MAX(CASE WHEN cmr.user_id = ? THEN 1 ELSE 0 END) AS self_int", viewerUserID.UUID()).
		Joins("LEFT JOIN emojis e ON e.id = cmr.emoji_id").
		Where("cmr.message_id IN ?", ids).
		Group("cmr.message_id, cmr.emoji_id, e.name, e.url, e.gif_url").
		Order("cmr.message_id, count DESC, cmr.emoji_id ASC").
		Scan(&rows).Error; err != nil {
		return nil, domainshared.Internal("查询聊天消息反应失败", err)
	}
	type reactionKey struct {
		messageID uuid.UUID
		emojiID   int32
	}
	recentUsers := make(map[reactionKey][]domainchatreaction.RecentUser, len(rows))
	if len(rows) > 0 {
		var users []struct {
			MessageID uuid.UUID
			EmojiID   int32
			UserID    uuid.UUID
			Name      string
		}
		ranked := s.db.WithContext(ctx).
			Table("chat_message_reactions cmr").
			Select(`
				cmr.message_id,
				cmr.emoji_id,
				cmr.user_id,
				COALESCE(NULLIF(u.display_name, ''), u.username) AS name,
				ROW_NUMBER() OVER (
					PARTITION BY cmr.message_id, cmr.emoji_id
					ORDER BY cmr.created_at DESC, cmr.id DESC
				) AS recent_rank
			`).
			Joins("JOIN users u ON u.id = cmr.user_id AND u.deleted_at IS NULL").
			Where("cmr.message_id IN ?", ids)
		if err := s.db.WithContext(ctx).Table("(?) AS ranked", ranked).
			Where("recent_rank <= ?", 3).
			Order("message_id, emoji_id, recent_rank").
			Scan(&users).Error; err != nil {
			return nil, domainshared.Internal("查询聊天消息最近回应者失败", err)
		}
		for _, user := range users {
			key := reactionKey{messageID: user.MessageID, emojiID: user.EmojiID}
			if recentUsers[key] == nil {
				recentUsers[key] = make([]domainchatreaction.RecentUser, 0, 3)
			}
			recentUsers[key] = append(recentUsers[key], domainchatreaction.RecentUser{
				ID:   user.UserID.String(),
				Name: user.Name,
			})
		}
	}
	for _, row := range rows {
		key := row.MessageID.String()
		users := recentUsers[reactionKey{messageID: row.MessageID, emojiID: row.EmojiID}]
		if users == nil {
			users = []domainchatreaction.RecentUser{}
		}
		result[key] = append(result[key], domainchatreaction.AggregatedReaction{
			EmojiID:     row.EmojiID,
			EmojiName:   row.EmojiName,
			EmojiURL:    row.EmojiURL,
			GifURL:      row.GifURL,
			Count:       row.Count,
			Self:        row.SelfInt > 0,
			RecentUsers: users,
		})
	}
	if err := s.appendUnmatchedFederatedReactions(ctx, ids, result); err != nil {
		return nil, err
	}
	return result, nil
}

// appendUnmatchedFederatedReactions 合并对端独有（未命中本站 emojis 表）的活跃联邦表情反应，
// 若携带 Kizuna v0.1.1 媒体元数据则通过本站同源联邦媒体代理展示图片。
func (s *ChatMessageReactionStore) appendUnmatchedFederatedReactions(
	ctx context.Context,
	ids []uuid.UUID,
	result map[string][]domainchatreaction.AggregatedReaction,
) error {
	if !s.hasFederationReactionsTable {
		return nil
	}
	var remoteRows []struct {
		MessageID      uuid.UUID `gorm:"column:message_id"`
		ConversationID uuid.UUID `gorm:"column:conversation_id"`
		Emoji          string    `gorm:"column:emoji"`
		MediaID        string    `gorm:"column:media_id"`
		MediaAlt       string    `gorm:"column:media_alt"`
		UserID         uuid.UUID `gorm:"column:user_id"`
		UserName       string    `gorm:"column:user_name"`
	}
	if err := s.db.WithContext(ctx).
		Table("chat_federation_reactions fr").
		Select(`fr.message_id, m.conversation_id, fr.emoji, fr.media_id, fr.media_alt, fr.user_id,
			COALESCE(NULLIF(u.display_name, ''), u.username) AS user_name`).
		Joins("JOIN chat_messages m ON m.id = fr.message_id AND m.deleted_at IS NULL").
		Joins("JOIN users u ON u.id = fr.user_id AND u.deleted_at IS NULL").
		Where("fr.message_id IN ? AND fr.active = true", ids).
		Where(`NOT EXISTS (
			SELECT 1 FROM chat_message_reactions cmr
			JOIN emojis e ON e.id = cmr.emoji_id
			WHERE cmr.message_id = fr.message_id AND cmr.user_id = fr.user_id
			  AND (e.text_content = fr.emoji OR e.name = trim(both ':' from fr.emoji) OR e.name = '[' || trim(both ':' from fr.emoji) || ']')
		)`).
		Order("fr.message_id, fr.seq DESC").
		Scan(&remoteRows).Error; err != nil {
		return domainshared.Internal("查询联邦消息反应失败", err)
	}
	if len(remoteRows) == 0 {
		return nil
	}
	type groupKey struct {
		messageID uuid.UUID
		emoji     string
	}
	type remoteGroup struct {
		conversationID uuid.UUID
		emoji          string
		mediaID        string
		mediaAlt       string
		count          int64
		recent         []domainchatreaction.RecentUser
	}
	groups := make(map[groupKey]*remoteGroup, len(remoteRows))
	order := make([]groupKey, 0, len(remoteRows))
	for _, row := range remoteRows {
		gk := groupKey{messageID: row.MessageID, emoji: row.Emoji}
		g, ok := groups[gk]
		if !ok {
			g = &remoteGroup{
				conversationID: row.ConversationID,
				emoji:          row.Emoji,
				mediaID:        row.MediaID,
				mediaAlt:       row.MediaAlt,
			}
			groups[gk] = g
			order = append(order, gk)
		}
		if g.mediaID == "" && row.MediaID != "" {
			g.mediaID = row.MediaID
			g.mediaAlt = row.MediaAlt
		}
		g.count++
		if len(g.recent) < 3 {
			g.recent = append(g.recent, domainchatreaction.RecentUser{
				ID:   row.UserID.String(),
				Name: row.UserName,
			})
		}
	}
	for _, gk := range order {
		g := groups[gk]
		name := strings.TrimSpace(g.mediaAlt)
		if name == "" {
			name = g.emoji
		}
		emojiURL := ""
		if g.mediaID != "" {
			emojiURL = "/api/v1/chat/conversations/" + g.conversationID.String() +
				"/messages/" + gk.messageID.String() + "/federated-media/" + url.PathEscape(g.mediaID)
		}
		key := gk.messageID.String()
		result[key] = append(result[key], domainchatreaction.AggregatedReaction{
			EmojiID:     0,
			EmojiName:   name,
			EmojiURL:    emojiURL,
			Count:       g.count,
			Self:        false,
			RecentUsers: g.recent,
		})
	}
	return nil
}

// Add 在消息行锁内幂等添加反应，个人满额时替换最早选择，并校验最终消息表情种类数。
func (s *ChatMessageReactionStore) Add(ctx context.Context, messageID, userID domainshared.ID, emojiID int32) error {
	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var message model.ChatMessage
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id, message_type, deleted_at").Where("id = ?", messageID.UUID()).Take(&message).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return domainshared.NotFound("消息")
			}
			return err
		}
		if message.DeletedAt != nil || message.MessageType == "system" {
			return domainshared.BadRequest("该消息不支持表情")
		}

		var existing int64
		if err := tx.Model(&model.ChatMessageReaction{}).
			Where("message_id = ? AND user_id = ? AND emoji_id = ?", messageID.UUID(), userID.UUID(), emojiID).
			Count(&existing).Error; err != nil {
			return err
		}
		if existing > 0 {
			return nil
		}

		var count int64
		if err := tx.Model(&model.ChatMessageReaction{}).
			Where("message_id = ? AND user_id = ?", messageID.UUID(), userID.UUID()).
			Count(&count).Error; err != nil {
			return err
		}
		if count >= domainchatreaction.MaxReactionsPerMessagePerUser {
			var oldest model.ChatMessageReaction
			if err := tx.Select("id").
				Where("message_id = ? AND user_id = ?", messageID.UUID(), userID.UUID()).
				Order("created_at ASC, id ASC").Take(&oldest).Error; err != nil {
				return err
			}
			if err := tx.Delete(&oldest).Error; err != nil {
				return err
			}
		}

		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&model.ChatMessageReaction{
			ID: uuid.New(), MessageID: messageID.UUID(), EmojiID: emojiID, UserID: userID.UUID(),
		}).Error; err != nil {
			return err
		}
		var distinctCount int64
		if err := tx.Model(&model.ChatMessageReaction{}).
			Where("message_id = ?", messageID.UUID()).
			Distinct("emoji_id").Count(&distinctCount).Error; err != nil {
			return err
		}
		if distinctCount > domainchatreaction.MaxReactionKindsPerMessage {
			return domainchatreaction.ErrMessageReactionLimitReached
		}
		return nil
	})
}

// Remove 移除当前用户对消息的指定表情反应。
func (s *ChatMessageReactionStore) Remove(ctx context.Context, messageID, userID domainshared.ID, emojiID int32) error {
	return s.db.WithContext(ctx).
		Where("message_id = ? AND user_id = ? AND emoji_id = ?", messageID.UUID(), userID.UUID(), emojiID).
		Delete(&model.ChatMessageReaction{}).Error
}

// RemoveByMessage 清理已删除消息的全部反应。
func (s *ChatMessageReactionStore) RemoveByMessage(ctx context.Context, messageID domainshared.ID) error {
	return s.db.WithContext(ctx).
		Where("message_id = ?", messageID.UUID()).
		Delete(&model.ChatMessageReaction{}).Error
}

var _ domainchatreaction.Store = (*ChatMessageReactionStore)(nil)
