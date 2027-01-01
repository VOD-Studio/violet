package gorm

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/rs/zerolog/log"
	"gorm.io/datatypes"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// ChatRepository 聊天 GORM 仓储实现。
type ChatRepository struct {
	db                   *gorm.DB
	federationEmojiFiles *federationEmojiFiles
	fileLink             func(room, message, file uuid.UUID) string
}

// NewChatRepository 构造聊天仓储。
func NewChatRepository(db *gorm.DB) *ChatRepository { return &ChatRepository{db: db} }

// WithFederationFileLinks 让跨站文件消息附上下载链接，供不认识文件消息的站点显示。
func (r *ChatRepository) WithFederationFileLinks(link func(room, message, file uuid.UUID) string) {
	r.fileLink = link
}

// FindByIDForMember 按会话 ID 查找当前有效成员可见的会话。
func (r *ChatRepository) FindByIDForMember(ctx context.Context, conversationID, userID domainshared.ID) (*domainchat.Conversation, error) {
	var po model.ChatConversation
	err := r.db.WithContext(ctx).
		Table("chat_conversations c").
		Select("c.*").
		Joins("JOIN chat_conversation_members cm ON cm.conversation_id = c.id").
		Where("c.id = ? AND cm.user_id = ? AND cm.left_at IS NULL", conversationID.UUID(), userID.UUID()).
		Take(&po).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, domainchat.ErrConversationNotFound
	}
	if err != nil {
		return nil, err
	}
	return conversationToDomain(po), nil
}

// FindDirect 查找两个用户之间的现有私聊。
func (r *ChatRepository) FindDirect(ctx context.Context, userA, userB domainshared.ID) (*domainchat.Conversation, error) {
	a, b := orderedUUID(userA.UUID(), userB.UUID())
	var po model.ChatConversation
	err := r.db.WithContext(ctx).
		Table("chat_conversations c").
		Select("c.*").
		Joins("JOIN chat_direct_pairs dp ON dp.conversation_id = c.id").
		Where("dp.user_a_id = ? AND dp.user_b_id = ?", a, b).
		Take(&po).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, domainchat.ErrConversationNotFound
	}
	if err != nil {
		return nil, err
	}
	return conversationToDomain(po), nil
}

// ListForMember 列出当前有效成员加入的会话。
func (r *ChatRepository) ListForMember(ctx context.Context, userID domainshared.ID, cursor *domainchat.ConversationCursor, limit int) ([]*domainchat.Conversation, error) {
	var rows []conversationForMember
	q := r.db.WithContext(ctx).
		Table("chat_conversations c").
		Select(conversationForMemberColumns).
		Joins("JOIN chat_conversation_members cm ON cm.conversation_id = c.id").
		Where("cm.user_id = ? AND (cm.left_at IS NULL OR cm.removed)", userID.UUID()).
		Order("cm.pinned_at IS NOT NULL DESC, CASE WHEN cm.removed THEN cm.left_at ELSE c.updated_at END DESC, c.id DESC").
		Limit(limit)
	if cursor != nil {
		q = q.Where("(cm.pinned_at IS NOT NULL, CASE WHEN cm.removed THEN cm.left_at ELSE c.updated_at END, c.id) < (?, ?, ?)", cursor.Pinned, cursor.UpdatedAt, cursor.ID.UUID())
	}
	if err := q.Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]*domainchat.Conversation, 0, len(rows))
	for _, row := range rows {
		out = append(out, row.toDomain())
	}
	return out, nil
}

// SaveConversation 保存新会话及其成员。
func (r *ChatRepository) SaveConversation(ctx context.Context, conversation *domainchat.Conversation, members []*domainchat.Member) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(conversationToPO(conversation)).Error; err != nil {
			return err
		}
		for _, member := range members {
			if err := tx.Create(memberToPO(member)).Error; err != nil {
				return err
			}
		}
		if conversation.Kind() == domainchat.ConversationDirect && len(members) == 2 {
			a, b := orderedUUID(members[0].UserID().UUID(), members[1].UserID().UUID())
			return tx.Create(&model.ChatDirectPair{
				ConversationID: conversation.ID().UUID(), UserAID: a, UserBID: b,
			}).Error
		}
		return nil
	})
}

// DeleteConversation 删除已无成员的私有房间。
func (r *ChatRepository) DeleteConversation(ctx context.Context, conversationID domainshared.ID) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var messageIDs []uuid.UUID
		if err := tx.Model(&model.ChatMessage{}).
			Where("conversation_id = ?", conversationID.UUID()).
			Pluck("id", &messageIDs).Error; err != nil {
			return err
		}
		if err := tx.Where("id = ?", conversationID.UUID()).Delete(&model.ChatConversation{}).Error; err != nil {
			return err
		}
		if len(messageIDs) > 0 {
			ownerIDs := make([]string, 0, len(messageIDs))
			for _, mid := range messageIDs {
				ownerIDs = append(ownerIDs, mid.String())
			}
			var existing []model.MediaReference
			if err := tx.Where("owner_type = ? AND owner_id IN ?", "chat_message", ownerIDs).Find(&existing).Error; err == nil && len(existing) > 0 {
				affectedSet := make(map[uuid.UUID]struct{}, len(existing))
				for _, e := range existing {
					affectedSet[e.FileID] = struct{}{}
				}
				affectedIDs := sortedUUIDs(affectedSet)
				var lockedFiles []model.File
				if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id IN ?", affectedIDs).Order("id ASC").Find(&lockedFiles).Error; err != nil {
					return err
				}
				lockedByID := make(map[uuid.UUID]model.File, len(lockedFiles))
				for _, f := range lockedFiles {
					lockedByID[f.ID] = f
				}
				if err := tx.Where("owner_type = ? AND owner_id IN ?", "chat_message", ownerIDs).Delete(&model.MediaReference{}).Error; err != nil {
					return err
				}
				if err := recomputeFileRefCountsTx(tx, affectedIDs, lockedByID, "聊天会话解散", time.Now()); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

// RenameConversation 修改房间名称。
func (r *ChatRepository) RenameConversation(ctx context.Context, conversation *domainchat.Conversation) error {
	return r.db.WithContext(ctx).Model(&model.ChatConversation{}).
		Where("id = ?", conversation.ID().UUID()).
		Updates(map[string]any{"title": conversation.Title(), "updated_at": conversation.UpdatedAt}).Error
}

// ListMembers 列出会话成员。
func (r *ChatRepository) ListMembers(ctx context.Context, conversationID domainshared.ID, includeInactive bool) ([]*domainchat.Member, error) {
	var rows []model.ChatConversationMember
	q := r.db.WithContext(ctx).Where("conversation_id = ?", conversationID.UUID()).Order("joined_at ASC")
	if !includeInactive {
		q = q.Where("left_at IS NULL")
	}
	if err := q.Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]*domainchat.Member, 0, len(rows))
	for _, row := range rows {
		out = append(out, memberToDomain(row))
	}
	return out, nil
}

// FindMember 查找会话成员记录。
func (r *ChatRepository) FindMember(ctx context.Context, conversationID, userID domainshared.ID) (*domainchat.Member, error) {
	var row model.ChatConversationMember
	err := r.db.WithContext(ctx).
		Where("conversation_id = ? AND user_id = ?", conversationID.UUID(), userID.UUID()).
		Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, domainchat.ErrMemberNotFound
	}
	if err != nil {
		return nil, err
	}
	return memberToDomain(row), nil
}

// SaveMember 新增或重新激活成员，已经在里面的不变。
func (r *ChatRepository) SaveMember(ctx context.Context, member *domainchat.Member) error {
	po := memberToPO(member)
	return r.withFederationActor(ctx, po.ConversationID, func(tx *gorm.DB) error {
		var bans int64
		if err := tx.Model(&model.ChatRoomBan{}).Where("conversation_id = ? AND user_id = ?", po.ConversationID, po.UserID).Count(&bans).Error; err != nil {
			return err
		}
		if bans > 0 {
			return domainchat.ErrMemberBanned
		}
		return tx.Clauses(clause.OnConflict{
			Columns: []clause.Column{{Name: "conversation_id"}, {Name: "user_id"}},
			Where:   clause.Where{Exprs: []clause.Expression{clause.Expr{SQL: "chat_conversation_members.left_at IS NOT NULL"}}},
			DoUpdates: clause.Assignments(map[string]any{
				"role":       po.Role,
				"joined_at":  po.JoinedAt,
				"left_at":    nil,
				"is_muted":   po.IsMuted,
				"removed":    false,
				"removed_by": nil,
				"invited_by": po.InvitedBy,
			}),
		}).Create(po).Error
	})
}

// LeaveMember 标记成员离开。
func (r *ChatRepository) LeaveMember(ctx context.Context, conversationID, userID domainshared.ID, role domainchat.MemberRole, now time.Time) error {
	return r.withFederationActor(ctx, conversationID.UUID(), func(tx *gorm.DB) error {
		return updateMember(tx, conversationID, userID, role == domainchat.MemberOwner, map[string]any{"left_at": now})
	})
}

// updateMember 改一位还在的成员。allowOwner 为 false 时不动房主：核对身份之后，他可能刚接手房间。
func updateMember(tx *gorm.DB, conversationID, userID domainshared.ID, allowOwner bool, updates map[string]any) error {
	member := func() *gorm.DB {
		return tx.Model(&model.ChatConversationMember{}).
			Where("conversation_id = ? AND user_id = ? AND left_at IS NULL", conversationID.UUID(), userID.UUID())
	}
	q := member()
	if !allowOwner {
		q = q.Where("role <> ?", string(domainchat.MemberOwner))
	}
	result := q.Updates(updates)
	if result.Error != nil || result.RowsAffected > 0 {
		return result.Error
	}
	var active int64
	if err := member().Count(&active).Error; err != nil {
		return err
	}
	if active > 0 {
		return domainshared.Conflict("房主刚刚换了人，刷新后再试")
	}
	return domainchat.ErrMemberNotFound
}

func (r *ChatRepository) withFederationActor(ctx context.Context, room uuid.UUID, write func(*gorm.DB) error) error {
	db := r.db.WithContext(ctx)
	actor := domainchat.FederationActor(ctx)
	if actor.IsZero() || db.Name() != "postgres" {
		return write(db)
	}
	return db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("SELECT id FROM chat_conversations WHERE id = ? FOR NO KEY UPDATE", room).Error; err != nil {
			return err
		}
		if err := tx.Exec("SELECT set_config('violet.kizuna_actor', ?, true)", actor.String()).Error; err != nil {
			return err
		}
		return write(tx)
	})
}

// TransferOwnership 原子更新会话房主及成员角色。
func (r *ChatRepository) TransferOwnership(ctx context.Context, conversationID, previousOwnerID, nextOwnerID domainshared.ID, now time.Time) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		result := tx.Model(&model.ChatConversation{}).
			Where("id = ? AND owner_id = ?", conversationID.UUID(), previousOwnerID.UUID()).
			Updates(map[string]any{"owner_id": nextOwnerID.UUID(), "updated_at": now})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return domainchat.ErrConversationNotFound
		}
		if err := tx.Model(&model.ChatConversationMember{}).
			Where("conversation_id = ? AND user_id = ? AND left_at IS NULL", conversationID.UUID(), previousOwnerID.UUID()).
			Update("role", string(domainchat.MemberAdmin)).Error; err != nil {
			return err
		}
		// 会话那一行已经锁住；接手的人在这之前走了就整个撤回。
		return updateMember(tx, conversationID, nextOwnerID, true, map[string]any{"role": string(domainchat.MemberOwner)})
	})
}

// SetMemberSilenced 更新成员是否被房主禁言。
func (r *ChatRepository) SetMemberSilenced(ctx context.Context, conversationID, userID domainshared.ID, silenced bool) error {
	return r.SetMemberSilence(ctx, conversationID, userID, silenced, nil, "")
}

// SetMemberSilence 更新成员禁言状态、截止时间与原因，并透传跨站治理操作者。
func (r *ChatRepository) SetMemberSilence(ctx context.Context, conversationID, userID domainshared.ID, silenced bool, until *time.Time, reason string) error {
	updates := map[string]any{
		"silenced":        silenced,
		"silenced_until":  nil,
		"silenced_reason": "",
	}
	if silenced {
		updates["silenced_until"] = until
		updates["silenced_reason"] = reason
	}
	return r.withFederationActor(ctx, conversationID.UUID(), func(tx *gorm.DB) error {
		return updateMember(tx, conversationID, userID, false, updates)
	})
}

// SetMemberRole 更新成员的房间角色，并透传跨站治理操作者。
func (r *ChatRepository) SetMemberRole(ctx context.Context, conversationID, userID domainshared.ID, role domainchat.MemberRole) error {
	return r.withFederationActor(ctx, conversationID.UUID(), func(tx *gorm.DB) error {
		return updateMember(tx, conversationID, userID, false, map[string]any{"role": string(role)})
	})
}

// ListCoMemberIDs 列出与用户同在任一会话中的其他有效成员。
func (r *ChatRepository) ListCoMemberIDs(ctx context.Context, userID domainshared.ID) ([]domainshared.ID, error) {
	var ids []uuid.UUID
	err := r.db.WithContext(ctx).Model(&model.ChatConversationMember{}).
		Distinct("user_id").
		Where("left_at IS NULL AND user_id <> ? AND conversation_id IN (?)", userID.UUID(),
			r.db.Model(&model.ChatConversationMember{}).Select("conversation_id").
				Where("user_id = ? AND left_at IS NULL", userID.UUID())).
		Pluck("user_id", &ids).Error
	if err != nil {
		return nil, err
	}
	out := make([]domainshared.ID, 0, len(ids))
	for _, id := range ids {
		out = append(out, domainshared.IDFromUUID(id))
	}
	return out, nil
}

// SetMemberMuted 更新当前成员的会话通知静音状态。
func (r *ChatRepository) SetMemberMuted(ctx context.Context, conversationID, userID domainshared.ID, muted bool) error {
	return setMemberMuted(r.db.WithContext(ctx), conversationID.UUID(), userID.UUID(), muted)
}

func setMemberMuted(db *gorm.DB, conversationID, userID uuid.UUID, muted bool) error {
	result := db.Model(&model.ChatConversationMember{}).
		Where("conversation_id = ? AND user_id = ? AND left_at IS NULL", conversationID, userID).
		Update("is_muted", muted)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return domainchat.ErrMemberNotFound
	}
	return nil
}

// FindMessageByIdempotency 查找已发送消息。
func (r *ChatRepository) FindMessageByIdempotency(ctx context.Context, conversationID, senderID domainshared.ID, key string) (*domainchat.Message, error) {
	var po model.ChatMessage
	err := r.db.WithContext(ctx).Where("conversation_id = ? AND sender_id = ? AND idempotency_key = ?", conversationID.UUID(), senderID.UUID(), key).Take(&po).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, domainchat.ErrMessageNotFound
	}
	if err != nil {
		return nil, err
	}
	media, err := r.listMessageMedia(ctx, []uuid.UUID{po.ID})
	if err != nil {
		return nil, err
	}
	return messageToDomain(po, media[po.ID]), nil
}

// SaveMessage 保存消息、更新会话时间并写入每个成员的事件流。
func (r *ChatRepository) SaveMessage(ctx context.Context, message *domainchat.Message, recipientIDs []domainshared.ID, payload map[string]any) ([]domainchat.Event, error) {
	var events []domainchat.Event
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := takeTurn(ctx, tx, message); err != nil {
			return err
		}
		if ids := message.MediaIDs(); r.fileLink != nil && message.Type() == domainchat.MessageFile && len(ids) == 1 {
			// 出站触发器在提交时读取这个事务内变量。
			link := r.fileLink(message.ConversationID().UUID(), message.ID().UUID(), ids[0].UUID())
			if err := tx.Exec("SELECT set_config('violet.file_link', ?, true)", link).Error; err != nil {
				return err
			}
		}
		if err := tx.Create(messageToPO(message)).Error; err != nil {
			return err
		}
		if media := messageMediaToPOs(message); len(media) > 0 {
			if err := tx.Create(&media).Error; err != nil {
				return err
			}
		}
		if err := savePoll(tx, message); err != nil {
			return err
		}
		if err := saveVideoRenditions(tx, message); err != nil {
			return err
		}
		if err := r.saveFederationEmojiMedia(tx, message, false); err != nil {
			return err
		}
		if err := tx.Model(&model.ChatConversation{}).
			Where("id = ?", message.ConversationID().UUID()).
			Updates(map[string]any{"last_message_at": message.CreatedAt(), "updated_at": message.CreatedAt()}).Error; err != nil {
			return err
		}
		var err error
		eventPayload := map[string]any{
			"conversation_id": message.ConversationID().String(),
			"message_id":      message.ID().String(),
			"sender_id":       message.SenderID().String(),
			"message_type":    string(message.Type()),
		}
		if replyToID := message.ReplyToID(); replyToID != nil {
			eventPayload["reply_to_id"] = replyToID.String()
		}
		for key, value := range payload {
			eventPayload[key] = value
		}
		events, err = saveEvents(tx, recipientIDs, domainchat.EventMessageCreated, eventPayload)
		return err
	})
	return events, err
}

// SaveEvent 为指定用户追加聊天事件。
func (r *ChatRepository) SaveEvent(ctx context.Context, userIDs []domainshared.ID, eventType domainchat.ChatEventType, payload map[string]any) ([]domainchat.Event, error) {
	return saveEvents(r.db.WithContext(ctx), userIDs, eventType, payload)
}

func saveEvents(db *gorm.DB, userIDs []domainshared.ID, eventType domainchat.ChatEventType, payload map[string]any) ([]domainchat.Event, error) {
	if len(userIDs) == 0 {
		return nil, nil
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	seen := make(map[string]struct{}, len(userIDs))
	pos := make([]model.ChatEvent, 0, len(userIDs))
	for _, userID := range userIDs {
		if userID.IsZero() {
			continue
		}
		key := userID.String()
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		pos = append(pos, model.ChatEvent{UserID: userID.UUID(), EventType: string(eventType), Payload: datatypes.JSON(encoded)})
	}
	if len(pos) == 0 {
		return nil, nil
	}
	if err := db.Create(&pos).Error; err != nil {
		return nil, err
	}
	out := make([]domainchat.Event, 0, len(pos))
	for _, po := range pos {
		out = append(out, eventToDomain(po))
	}
	return out, nil
}

// ListMessages 按创建时间倒序列出消息历史。
func (r *ChatRepository) ListMessages(ctx context.Context, conversationID domainshared.ID, cursor *domainchat.MessageCursor, limit int) ([]*domainchat.Message, error) {
	var rows []model.ChatMessage
	q := r.db.WithContext(ctx).Where("conversation_id = ? AND NOT cleared", conversationID.UUID()).Order("created_at DESC, id DESC").Limit(limit)
	if cursor != nil {
		q = q.Where("(created_at < ?) OR (created_at = ? AND id < ?)", cursor.CreatedAt, cursor.CreatedAt, cursor.ID.UUID())
	}
	if err := q.Find(&rows).Error; err != nil {
		return nil, err
	}
	return r.messagesToDomain(ctx, rows)
}

func (r *ChatRepository) messagesToDomain(ctx context.Context, rows []model.ChatMessage) ([]*domainchat.Message, error) {
	messageIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		messageIDs = append(messageIDs, row.ID)
	}
	mediaByMessage, err := r.listMessageMedia(ctx, messageIDs)
	if err != nil {
		return nil, err
	}
	out := make([]*domainchat.Message, 0, len(rows))
	for _, row := range rows {
		out = append(out, messageToDomain(row, mediaByMessage[row.ID]))
	}
	return out, nil
}

// FindMessage 查找当前会话中的消息。
func (r *ChatRepository) FindMessage(ctx context.Context, conversationID, messageID domainshared.ID) (*domainchat.Message, error) {
	var po model.ChatMessage
	err := r.db.WithContext(ctx).Where("conversation_id = ? AND id = ?", conversationID.UUID(), messageID.UUID()).Take(&po).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, domainchat.ErrMessageNotFound
	}
	if err != nil {
		return nil, err
	}
	media, err := r.listMessageMedia(ctx, []uuid.UUID{po.ID})
	if err != nil {
		return nil, err
	}
	return messageToDomain(po, media[po.ID]), nil
}

// messageEventPayload 是编辑、删除与回复结束事件共用的载荷。
func messageEventPayload(message *domainchat.Message) map[string]any {
	return map[string]any{"conversation_id": message.ConversationID().String(), "message_id": message.ID().String()}
}

// DeleteMessage 保存删除状态与收件人事件，并取消它的置顶。
func (r *ChatRepository) DeleteMessage(ctx context.Context, message *domainchat.Message, recipientIDs []domainshared.ID) ([]domainchat.Event, error) {
	var deletedBy any
	if message.DeletedBy() != nil {
		deletedBy = message.DeletedBy().UUID()
	}
	var events []domainchat.Event
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&model.ChatMessage{}).
			Where("id = ? AND conversation_id = ?", message.ID().UUID(), message.ConversationID().UUID()).
			Updates(map[string]any{"deleted_at": message.DeletedAt(), "deleted_by": deletedBy, "updated_at": message.UpdatedAt}).Error; err != nil {
			return err
		}
		if err := tx.Delete(&model.ChatMessagePin{}, "message_id = ?", message.ID().UUID()).Error; err != nil {
			return err
		}
		payload := messageEventPayload(message)
		payload["is_recalled"] = message.IsRecalled()
		var err error
		events, err = saveEvents(tx, recipientIDs, domainchat.EventMessageDeleted, payload)
		return err
	})
	return events, err
}

// UpdateMessage 保存消息编辑结果与收件人事件：更新正文与编辑时间，并按新媒体列表整体重建关联行。
func (r *ChatRepository) UpdateMessage(ctx context.Context, message *domainchat.Message, recipientIDs []domainshared.ID) ([]domainchat.Event, error) {
	var events []domainchat.Event
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var row model.ChatMessage
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").
			Take(&row, "id = ? AND conversation_id = ?", message.ID().UUID(), message.ConversationID().UUID()).Error; err != nil {
			return err
		}
		if err := tx.Where("message_id = ?", message.ID().UUID()).Delete(&model.ChatMessageMedia{}).Error; err != nil {
			return err
		}
		if media := messageMediaToPOs(message); len(media) > 0 {
			if err := tx.Create(&media).Error; err != nil {
				return err
			}
		}
		if err := r.saveFederationEmojiMedia(tx, message, true); err != nil {
			return err
		}
		// The federation trigger snapshots attachments along with the edited content.
		if err := tx.Model(&row).Updates(map[string]any{"content": message.Content(), "edited_at": message.EditedAt(), "updated_at": message.UpdatedAt}).Error; err != nil {
			return err
		}
		var err error
		events, err = saveEvents(tx, recipientIDs, domainchat.EventMessageUpdated, messageEventPayload(message))
		return err
	})
	return events, err
}

// UpdateBotReply 见 ConversationRepository。完成时由触发器同步到其他站点。
func (r *ChatRepository) UpdateBotReply(ctx context.Context, message *domainchat.Message, recipientIDs []domainshared.ID) ([]domainchat.Event, error) {
	reply := message.BotReply()
	if reply == nil {
		return nil, domainshared.BadRequest("消息不是生成的回复")
	}
	var events []domainchat.Event
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if reply.Status() == domainchat.BotReplyCompleted {
			if err := r.saveFederationEmojiMedia(tx, message, true); err != nil {
				return err
			}
		}
		result := tx.Model(&model.ChatMessage{}).
			Where("id = ? AND conversation_id = ? AND bot_revision < ? AND bot_status IN ? AND deleted_at IS NULL",
				message.ID().UUID(), message.ConversationID().UUID(), reply.Revision(),
				[]string{string(domainchat.BotReplyPending), string(domainchat.BotReplyThinking), string(domainchat.BotReplyStreaming)}).
			Updates(map[string]any{
				"content": message.Content(), "bot_status": string(reply.Status()), "bot_tool_calls": botToolCallsToJSON(reply.ToolCalls()), "bot_details": botDetailsToJSON(reply.Details()),
				"bot_revision": reply.Revision(), "bot_updated_at": reply.UpdatedAt(), "updated_at": message.UpdatedAt,
			})
		if result.Error == nil && result.RowsAffected == 0 {
			return domainshared.Conflict("这条消息不能继续生成")
		}
		if result.Error != nil || !reply.Settled() {
			return result.Error
		}
		var err error
		events, err = saveEvents(tx, recipientIDs, domainchat.EventMessageUpdated, messageEventPayload(message))
		return err
	})
	return events, err
}

// SaveReadPosition 原子推进阅读位置并写入收件人事件，乱序请求不覆盖较新的水位与阅读时间。
func (r *ChatRepository) SaveReadPosition(ctx context.Context, position *domainchat.ReadPosition, recipientIDs []domainshared.ID, payload map[string]any) (bool, []domainchat.Event, error) {
	var advanced bool
	var events []domainchat.Event
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var err error
		if advanced, err = advanceReadPosition(tx, position); err != nil || !advanced {
			return err
		}
		events, err = saveEvents(tx, recipientIDs, domainchat.EventReadPositionAdvanced, payload)
		return err
	})
	if err != nil {
		return false, nil, err
	}
	return advanced, events, nil
}

func advanceReadPosition(db *gorm.DB, position *domainchat.ReadPosition) (bool, error) {
	po := readPositionToPO(position)
	result := db.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "conversation_id"}, {Name: "user_id"}},
		DoUpdates: clause.AssignmentColumns([]string{"last_message_id", "read_at"}),
		Where: clause.Where{Exprs: []clause.Expression{clause.Expr{SQL: `
excluded.last_message_id IS NOT NULL AND (
 chat_read_positions.last_message_id IS NULL OR EXISTS (
  SELECT 1 FROM chat_messages incoming, chat_messages current
  WHERE incoming.id = excluded.last_message_id
   AND current.id = chat_read_positions.last_message_id
   AND (incoming.created_at > current.created_at
    OR (incoming.created_at = current.created_at AND incoming.id > current.id))
 ))`}}},
	}).Create(po)
	return result.RowsAffected > 0, result.Error
}

// CountUnread 统计指定会话未读消息。
func (r *ChatRepository) CountUnread(ctx context.Context, conversationID, userID domainshared.ID) (int64, error) {
	var count int64
	err := r.db.WithContext(ctx).Raw(`
SELECT COUNT(*)
FROM chat_messages m
JOIN chat_conversation_members cm
  ON cm.conversation_id = m.conversation_id
 AND cm.user_id = ?
 AND cm.left_at IS NULL
LEFT JOIN chat_read_positions rp
  ON rp.conversation_id = m.conversation_id AND rp.user_id = cm.user_id
LEFT JOIN chat_messages lm ON lm.id = rp.last_message_id
WHERE m.conversation_id = ?
  AND m.sender_id <> ?
  AND m.deleted_at IS NULL
  AND (rp.last_message_id IS NULL OR m.created_at > lm.created_at OR (m.created_at = lm.created_at AND m.id > lm.id))
`, userID.UUID(), conversationID.UUID(), userID.UUID()).Scan(&count).Error
	return count, err
}

// CountUnreadByConversations 一次聚合多个会话的未读消息数，消除会话列表 N+1 查询。
func (r *ChatRepository) CountUnreadByConversations(ctx context.Context, conversationIDs []domainshared.ID, userID domainshared.ID) (map[string]int64, error) {
	out := make(map[string]int64, len(conversationIDs))
	if len(conversationIDs) == 0 {
		return out, nil
	}
	rawIDs := make([]uuid.UUID, 0, len(conversationIDs))
	for _, id := range conversationIDs {
		rawIDs = append(rawIDs, id.UUID())
	}
	var rows []struct {
		ConversationID uuid.UUID
		Count          int64
	}
	err := r.db.WithContext(ctx).Raw(`
SELECT m.conversation_id, COUNT(*) AS count
FROM chat_messages m
JOIN chat_conversation_members cm
  ON cm.conversation_id = m.conversation_id
 AND cm.user_id = ?
 AND cm.left_at IS NULL
LEFT JOIN chat_read_positions rp
  ON rp.conversation_id = m.conversation_id AND rp.user_id = cm.user_id
LEFT JOIN chat_messages lm ON lm.id = rp.last_message_id
WHERE m.conversation_id IN ?
  AND m.sender_id <> ?
  AND m.deleted_at IS NULL
  AND (rp.last_message_id IS NULL OR m.created_at > lm.created_at OR (m.created_at = lm.created_at AND m.id > lm.id))
GROUP BY m.conversation_id
`, userID.UUID(), rawIDs, userID.UUID()).Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		out[row.ConversationID.String()] = row.Count
	}
	return out, nil
}

// CountUnreadMentionsByConversations 一次聚合多个会话中未读且提及当前用户（含 @所有人）的非系统消息数。
func (r *ChatRepository) CountUnreadMentionsByConversations(ctx context.Context, conversationIDs []domainshared.ID, userID domainshared.ID) (map[string]int64, error) {
	out := make(map[string]int64, len(conversationIDs))
	if len(conversationIDs) == 0 {
		return out, nil
	}
	rawIDs := make([]uuid.UUID, 0, len(conversationIDs))
	for _, id := range conversationIDs {
		rawIDs = append(rawIDs, id.UUID())
	}
	mentionPattern := "%@(%:" + strings.ToLower(userID.String()) + ")%"
	var rows []struct {
		ConversationID uuid.UUID
		Count          int64
	}
	err := r.db.WithContext(ctx).Raw(`
SELECT m.conversation_id, COUNT(*) AS count
FROM chat_messages m
JOIN chat_conversation_members cm
  ON cm.conversation_id = m.conversation_id
 AND cm.user_id = ?
 AND cm.left_at IS NULL
LEFT JOIN chat_read_positions rp
  ON rp.conversation_id = m.conversation_id AND rp.user_id = cm.user_id
LEFT JOIN chat_messages lm ON lm.id = rp.last_message_id
WHERE m.conversation_id IN ?
  AND m.sender_id <> ?
  AND m.deleted_at IS NULL
  AND m.message_type <> 'system'
  AND (rp.last_message_id IS NULL OR m.created_at > lm.created_at OR (m.created_at = lm.created_at AND m.id > lm.id))
  AND (LOWER(m.content) LIKE ? OR LOWER(m.content) LIKE '%@(%:all)%')
GROUP BY m.conversation_id
`, userID.UUID(), rawIDs, userID.UUID(), mentionPattern).Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		out[row.ConversationID.String()] = row.Count
	}
	return out, nil
}

// ListLatestMessages 一次取回多个会话各自最新的一条消息及其媒体列表。
func (r *ChatRepository) ListLatestMessages(ctx context.Context, conversationIDs []domainshared.ID) (map[string]*domainchat.Message, error) {
	out := make(map[string]*domainchat.Message, len(conversationIDs))
	if len(conversationIDs) == 0 {
		return out, nil
	}
	rawIDs := make([]uuid.UUID, 0, len(conversationIDs))
	for _, id := range conversationIDs {
		rawIDs = append(rawIDs, id.UUID())
	}
	var rows []model.ChatMessage
	err := r.db.WithContext(ctx).Raw(`
SELECT DISTINCT ON (conversation_id) *
FROM chat_messages
WHERE conversation_id IN ? AND NOT cleared
ORDER BY conversation_id, created_at DESC, id DESC
`, rawIDs).Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	msgIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		msgIDs = append(msgIDs, row.ID)
	}
	mediaByMessage, err := r.listMessageMedia(ctx, msgIDs)
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		out[row.ConversationID.String()] = messageToDomain(row, mediaByMessage[row.ID])
	}
	return out, nil
}

// ListMembersByConversations 一次加载多个会话的活跃成员列表。
func (r *ChatRepository) ListMembersByConversations(ctx context.Context, conversationIDs []domainshared.ID) (map[string][]*domainchat.Member, error) {
	out := make(map[string][]*domainchat.Member, len(conversationIDs))
	if len(conversationIDs) == 0 {
		return out, nil
	}
	rawIDs := make([]uuid.UUID, 0, len(conversationIDs))
	for _, id := range conversationIDs {
		rawIDs = append(rawIDs, id.UUID())
	}
	var rows []model.ChatConversationMember
	if err := r.db.WithContext(ctx).
		Where("conversation_id IN ? AND left_at IS NULL", rawIDs).
		Order("joined_at ASC, user_id ASC").
		Find(&rows).Error; err != nil {
		return nil, err
	}
	for _, row := range rows {
		key := row.ConversationID.String()
		out[key] = append(out[key], memberToDomain(row))
	}
	return out, nil
}

// FindMessagesByIDs 一次按 ID 批量加载同会话内被引用的消息及媒体关联。
func (r *ChatRepository) FindMessagesByIDs(ctx context.Context, conversationID domainshared.ID, messageIDs []domainshared.ID) (map[string]*domainchat.Message, error) {
	out := make(map[string]*domainchat.Message, len(messageIDs))
	if len(messageIDs) == 0 {
		return out, nil
	}
	rawIDs := make([]uuid.UUID, 0, len(messageIDs))
	seen := make(map[uuid.UUID]struct{}, len(messageIDs))
	for _, id := range messageIDs {
		if id.IsZero() {
			continue
		}
		raw := id.UUID()
		if _, ok := seen[raw]; ok {
			continue
		}
		seen[raw] = struct{}{}
		rawIDs = append(rawIDs, raw)
	}
	if len(rawIDs) == 0 {
		return out, nil
	}
	var rows []model.ChatMessage
	if err := r.db.WithContext(ctx).
		Where("conversation_id = ? AND id IN ?", conversationID.UUID(), rawIDs).
		Find(&rows).Error; err != nil {
		return nil, err
	}
	msgIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		msgIDs = append(msgIDs, row.ID)
	}
	mediaByMessage, err := r.listMessageMedia(ctx, msgIDs)
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		out[row.ID.String()] = messageToDomain(row, mediaByMessage[row.ID])
	}
	return out, nil
}

// CountAllUnread 统计用户全部会话未读消息。
func (r *ChatRepository) CountAllUnread(ctx context.Context, userID domainshared.ID) (int64, error) {
	var count int64
	err := r.db.WithContext(ctx).Raw(`
SELECT COUNT(*)
FROM chat_messages m
JOIN chat_conversation_members cm
  ON cm.conversation_id = m.conversation_id
 AND cm.user_id = ?
 AND cm.left_at IS NULL
LEFT JOIN chat_read_positions rp
  ON rp.conversation_id = m.conversation_id AND rp.user_id = cm.user_id
LEFT JOIN chat_messages lm ON lm.id = rp.last_message_id
WHERE m.sender_id <> ?
  AND m.deleted_at IS NULL
  AND (rp.last_message_id IS NULL OR m.created_at > lm.created_at OR (m.created_at = lm.created_at AND m.id > lm.id))
`, userID.UUID(), userID.UUID()).Scan(&count).Error
	return count, err
}

// CountAllUnreadMentions 汇总当前用户在全部有效会话中未读且提及自己（含 @所有人）的非系统消息数。
func (r *ChatRepository) CountAllUnreadMentions(ctx context.Context, userID domainshared.ID) (int64, error) {
	var count int64
	mentionPattern := "%@(%:" + strings.ToLower(userID.String()) + ")%"
	err := r.db.WithContext(ctx).Raw(`
SELECT COUNT(*)
FROM chat_messages m
JOIN chat_conversation_members cm
  ON cm.conversation_id = m.conversation_id
 AND cm.user_id = ?
 AND cm.left_at IS NULL
LEFT JOIN chat_read_positions rp
  ON rp.conversation_id = m.conversation_id AND rp.user_id = cm.user_id
LEFT JOIN chat_messages lm ON lm.id = rp.last_message_id
WHERE m.sender_id <> ?
  AND m.deleted_at IS NULL
  AND m.message_type <> 'system'
  AND (rp.last_message_id IS NULL OR m.created_at > lm.created_at OR (m.created_at = lm.created_at AND m.id > lm.id))
  AND (LOWER(m.content) LIKE ? OR LOWER(m.content) LIKE '%@(%:all)%')
`, userID.UUID(), userID.UUID(), mentionPattern).Scan(&count).Error
	return count, err
}

// FindReadPosition 查找用户阅读位置；从未标记过时返回 (nil, nil)。
func (r *ChatRepository) FindReadPosition(ctx context.Context, conversationID, userID domainshared.ID) (*domainchat.ReadPosition, error) {
	var po model.ChatReadPosition
	err := r.db.WithContext(ctx).
		Where("conversation_id = ? AND user_id = ?", conversationID.UUID(), userID.UUID()).
		First(&po).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return readPositionToDomain(po), nil
}

// ListMemberReadStates 列出会话当前有效成员的已读水位。
//
// 比较口径与 CountUnread 一致：水位时间取自水位消息的 created_at，
// 同时刻消息按 ID 决胜（见 domainchat.MemberReadState.Covers）。
func (r *ChatRepository) ListMemberReadStates(ctx context.Context, conversationID domainshared.ID) ([]domainchat.MemberReadState, error) {
	var rows []struct {
		UserID        uuid.UUID  `gorm:"column:user_id"`
		LastMessageID *uuid.UUID `gorm:"column:last_message_id"`
		LastReadAt    *time.Time `gorm:"column:last_read_at"`
		ReadAt        *time.Time `gorm:"column:read_at"`
	}
	err := r.db.WithContext(ctx).Raw(`
SELECT cm.user_id, rp.last_message_id, lm.created_at AS last_read_at, rp.read_at
FROM chat_conversation_members cm
LEFT JOIN chat_read_positions rp
  ON rp.conversation_id = cm.conversation_id AND rp.user_id = cm.user_id
LEFT JOIN chat_messages lm ON lm.id = rp.last_message_id
WHERE cm.conversation_id = ?
  AND cm.left_at IS NULL
`, conversationID.UUID()).Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	out := make([]domainchat.MemberReadState, 0, len(rows))
	for _, row := range rows {
		var lastID *domainshared.ID
		if row.LastMessageID != nil {
			id := domainshared.IDFromUUID(*row.LastMessageID)
			lastID = &id
		}
		out = append(out, domainchat.MemberReadState{UserID: domainshared.IDFromUUID(row.UserID), LastMessageID: lastID, LastReadAt: row.LastReadAt, ReadAt: row.ReadAt})
	}
	return out, nil
}

// FindEventsAfter 查找指定序号之后的用户事件。
func (r *ChatRepository) FindEventsAfter(ctx context.Context, userID domainshared.ID, afterSequence int64, limit int) ([]domainchat.Event, error) {
	var rows []model.ChatEvent
	if err := r.db.WithContext(ctx).Where("user_id = ? AND sequence > ?", userID.UUID(), afterSequence).Order("sequence ASC").Limit(limit).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]domainchat.Event, 0, len(rows))
	for _, row := range rows {
		out = append(out, eventToDomain(row))
	}
	return out, nil
}

// SavePushSubscription 保存浏览器推送订阅。
func (r *ChatRepository) SavePushSubscription(ctx context.Context, subscription *domainchat.PushSubscription) error {
	po := pushSubscriptionToPO(subscription)
	return r.db.WithContext(ctx).Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "endpoint"}},
		DoUpdates: clause.AssignmentColumns([]string{"user_id", "p256dh", "auth", "user_agent", "show_preview", "updated_at"}),
	}).Create(po).Error
}

// DeletePushSubscription 删除失效订阅。
func (r *ChatRepository) DeletePushSubscription(ctx context.Context, userID domainshared.ID, endpoint string) error {
	return r.db.WithContext(ctx).Where("user_id = ? AND endpoint = ?", userID.UUID(), endpoint).Delete(&model.ChatPushSubscription{}).Error
}

// ListPushSubscriptions 列出用户推送订阅。
func (r *ChatRepository) ListPushSubscriptions(ctx context.Context, userID domainshared.ID) ([]*domainchat.PushSubscription, error) {
	var rows []model.ChatPushSubscription
	if err := r.db.WithContext(ctx).Where("user_id = ?", userID.UUID()).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]*domainchat.PushSubscription, 0, len(rows))
	for _, row := range rows {
		out = append(out, pushSubscriptionToDomain(row))
	}
	return out, nil
}

func orderedUUID(a, b uuid.UUID) (uuid.UUID, uuid.UUID) {
	if string(a[:]) > string(b[:]) {
		return b, a
	}
	return a, b
}

func conversationToPO(c *domainchat.Conversation) *model.ChatConversation {
	return &model.ChatConversation{
		ID: c.ID().UUID(), Kind: string(c.Kind()), OwnerID: c.OwnerID().UUID(), Title: c.Title(),
		LastMessageAt: c.LastMessageAt(), Description: c.Description(), ArchivedAt: c.ArchivedAt(),
		CreatedAt: c.CreatedAt, UpdatedAt: c.UpdatedAt,
	}
}

func conversationToDomain(po model.ChatConversation) *domainchat.Conversation {
	c := domainchat.ReconstructConversation(domainshared.IDFromUUID(po.ID), domainshared.IDFromUUID(po.OwnerID), domainchat.ConversationKind(po.Kind), po.Title, po.LastMessageAt, po.CreatedAt, po.UpdatedAt)
	c.RestoreChannelProfile(po.Description, po.ArchivedAt)
	c.RestoreRules(domainchat.RoomRules{OnlyAdminsSpeak: po.OnlyAdminsSpeak, SlowModeSeconds: po.SlowModeSeconds, JoinApproval: po.JoinApproval})
	return c
}

func memberToPO(m *domainchat.Member) *model.ChatConversationMember {
	var invitedBy *uuid.UUID
	if id := m.InvitedBy(); id != nil {
		raw := id.UUID()
		invitedBy = &raw
	}
	return &model.ChatConversationMember{
		InvitedBy: invitedBy, ConversationID: m.ConversationID().UUID(), UserID: m.UserID().UUID(), Role: string(m.Role()),
		JoinedAt: m.JoinedAt(), LeftAt: m.LeftAt(), IsMuted: m.IsMuted(),
		Silenced: m.IsSilenced(), SilencedUntil: m.SilencedUntil(), SilencedReason: m.SilencedReason(),
	}
}

func memberToDomain(po model.ChatConversationMember) *domainchat.Member {
	member := domainchat.ReconstructMember(domainshared.IDFromUUID(po.ConversationID), domainshared.IDFromUUID(po.UserID), domainchat.MemberRole(po.Role), po.JoinedAt, po.LeftAt, po.IsMuted)
	if po.IsSilencedAt(time.Now()) {
		member.SetSilence(true, po.SilencedUntil, po.SilencedReason)
	}
	member.SetPinnedAt(po.PinnedAt)
	if po.InvitedBy != nil {
		id := domainshared.IDFromUUID(*po.InvitedBy)
		member.SetInvitedBy(&id)
	}
	return member
}

func messageToPO(m *domainchat.Message) *model.ChatMessage {
	var sharedTweetID, replyToID, deletedBy *uuid.UUID
	if m.SharedTweetID() != nil {
		u := m.SharedTweetID().UUID()
		sharedTweetID = &u
	}
	if m.ReplyToID() != nil {
		u := m.ReplyToID().UUID()
		replyToID = &u
	}
	if m.DeletedBy() != nil {
		u := m.DeletedBy().UUID()
		deletedBy = &u
	}
	var forwardedFrom *uuid.UUID
	if m.ForwardedFrom() != nil {
		u := m.ForwardedFrom().UUID()
		forwardedFrom = &u
	}
	po := &model.ChatMessage{
		ID: m.ID().UUID(), ConversationID: m.ConversationID().UUID(), SenderID: m.SenderID().UUID(),
		MessageType: string(m.Type()), Content: m.Content(), Sticker: m.IsSticker(), SharedTweetID: sharedTweetID, ReplyToID: replyToID, ForwardedFrom: forwardedFrom, IdempotencyKey: m.IdempotencyKey(),
		DeletedAt: m.DeletedAt(), DeletedBy: deletedBy, EditedAt: m.EditedAt(), CreatedAt: m.CreatedAt(), UpdatedAt: m.UpdatedAt,
		BotToolCalls: datatypes.JSON([]byte("[]")), BotDetails: datatypes.JSON([]byte("{}")),
	}
	if reply := m.BotReply(); reply != nil {
		status, updatedAt := string(reply.Status()), reply.UpdatedAt()
		po.BotStatus, po.BotUpdatedAt, po.BotRevision = &status, &updatedAt, reply.Revision()
		po.BotToolCalls, po.BotDetails = botToolCallsToJSON(reply.ToolCalls()), botDetailsToJSON(reply.Details())
	}
	if song := m.MusicShare(); song != nil {
		po.MusicShare = &model.ChatMusicShare{TrackID: song.TrackID, Title: song.Title, Artists: song.Artists, DurationMS: song.DurationMS, CoverURL: song.CoverURL}
	}
	return po
}

// messageMediaToPOs 把消息的图片媒体引用展开为关联表行，position 与 MediaIDs 顺序一致。
func messageMediaToPOs(m *domainchat.Message) []model.ChatMessageMedia {
	ids := m.MediaIDs()
	rows := make([]model.ChatMessageMedia, 0, len(ids))
	for i, id := range ids {
		rows = append(rows, model.ChatMessageMedia{MessageID: m.ID().UUID(), MediaID: id.UUID(), Position: int16(i)})
	}
	return rows
}

func messageToDomain(po model.ChatMessage, mediaIDs []domainshared.ID) *domainchat.Message {
	var sharedTweetID, replyToID, deletedBy *domainshared.ID
	if po.SharedTweetID != nil {
		id := domainshared.IDFromUUID(*po.SharedTweetID)
		sharedTweetID = &id
	}
	if po.ReplyToID != nil {
		id := domainshared.IDFromUUID(*po.ReplyToID)
		replyToID = &id
	}
	if po.DeletedBy != nil {
		id := domainshared.IDFromUUID(*po.DeletedBy)
		deletedBy = &id
	}
	var botReply *domainchat.BotReply
	if po.BotStatus != nil && po.BotUpdatedAt != nil {
		botReply = domainchat.ReconstructBotReply(domainchat.BotReplyStatus(*po.BotStatus), po.BotThinking, botToolCallsFromJSON(po.BotToolCalls), botDetailsFromJSON(po.BotDetails), po.BotRevision, *po.BotUpdatedAt)
	}
	var musicShare *domainchat.MusicShare
	if song := po.MusicShare; song != nil {
		musicShare = &domainchat.MusicShare{TrackID: song.TrackID, Title: song.Title, Artists: song.Artists, DurationMS: song.DurationMS, CoverURL: song.CoverURL}
	}
	message := domainchat.ReconstructMessage(domainshared.IDFromUUID(po.ID), domainshared.IDFromUUID(po.ConversationID), domainshared.IDFromUUID(po.SenderID), domainchat.MessageType(po.MessageType), po.Content, mediaIDs, sharedTweetID, replyToID, po.IdempotencyKey, po.DeletedAt, deletedBy, po.EditedAt, botReply, musicShare, po.CreatedAt, po.UpdatedAt)
	if po.Sticker {
		message.MarkSticker()
	}
	if po.ForwardedFrom != nil {
		message.SetForwardedFrom(domainshared.IDFromUUID(*po.ForwardedFrom))
	}
	return message
}

// botToolCallsToJSON 序列化生成过程，空列表存为 []。
func botToolCallsToJSON(calls []domainchat.BotToolCall) datatypes.JSON {
	encoded, err := json.Marshal(calls)
	if err != nil || len(calls) == 0 {
		return datatypes.JSON([]byte("[]"))
	}
	return datatypes.JSON(encoded)
}

// botDetailsToJSON 序列化回复的其余内容。
func botDetailsToJSON(details domainchat.BotReplyDetails) datatypes.JSON {
	raw, err := json.Marshal(details)
	if err != nil {
		return datatypes.JSON([]byte("{}"))
	}
	return datatypes.JSON(raw)
}

// botDetailsFromJSON 反序列化回复的其余内容；数据损坏时当作没有，不阻断消息读取。
func botDetailsFromJSON(raw datatypes.JSON) domainchat.BotReplyDetails {
	var details domainchat.BotReplyDetails
	if json.Unmarshal(raw, &details) != nil {
		return domainchat.BotReplyDetails{}
	}
	return details
}

// botToolCallsFromJSON 反序列化工具调用快照；数据损坏时降级为空列表，不阻断消息读取。
func botToolCallsFromJSON(raw datatypes.JSON) []domainchat.BotToolCall {
	if len(raw) == 0 {
		return []domainchat.BotToolCall{}
	}
	var calls []domainchat.BotToolCall
	if err := json.Unmarshal(raw, &calls); err != nil {
		log.Warn().Err(err).Msg("Bot 工具调用数据损坏，按空列表读取")
		return []domainchat.BotToolCall{}
	}
	return calls
}

// listMessageMedia 批量加载消息的图片媒体引用，按 position 升序。
func (r *ChatRepository) listMessageMedia(ctx context.Context, messageIDs []uuid.UUID) (map[uuid.UUID][]domainshared.ID, error) {
	out := make(map[uuid.UUID][]domainshared.ID, len(messageIDs))
	if len(messageIDs) == 0 {
		return out, nil
	}
	var rows []model.ChatMessageMedia
	if err := r.db.WithContext(ctx).Where("message_id IN ?", messageIDs).Order("position ASC").Find(&rows).Error; err != nil {
		return nil, err
	}
	for _, row := range rows {
		out[row.MessageID] = append(out[row.MessageID], domainshared.IDFromUUID(row.MediaID))
	}
	return out, nil
}

func readPositionToPO(p *domainchat.ReadPosition) *model.ChatReadPosition {
	var lastID *uuid.UUID
	if p.LastMessageID() != nil {
		u := p.LastMessageID().UUID()
		lastID = &u
	}
	return &model.ChatReadPosition{ConversationID: p.ConversationID().UUID(), UserID: p.UserID().UUID(), LastMessageID: lastID, ReadAt: p.ReadAt()}
}

func readPositionToDomain(po model.ChatReadPosition) *domainchat.ReadPosition {
	var lastID *domainshared.ID
	if po.LastMessageID != nil {
		id := domainshared.IDFromUUID(*po.LastMessageID)
		lastID = &id
	}
	return domainchat.ReconstructReadPosition(domainshared.IDFromUUID(po.ConversationID), domainshared.IDFromUUID(po.UserID), lastID, po.ReadAt)
}

func eventToDomain(po model.ChatEvent) domainchat.Event {
	payload := map[string]any{}
	_ = json.Unmarshal(po.Payload, &payload)
	return domainchat.Event{Sequence: po.Sequence, UserID: domainshared.IDFromUUID(po.UserID), Type: domainchat.ChatEventType(po.EventType), Payload: payload, CreatedAt: po.CreatedAt}
}

func pushSubscriptionToPO(s *domainchat.PushSubscription) *model.ChatPushSubscription {
	return &model.ChatPushSubscription{UserID: s.UserID.UUID(), Endpoint: s.Endpoint, P256DH: s.P256DH, Auth: s.Auth, UserAgent: s.UserAgent, ShowPreview: s.ShowPreview, CreatedAt: s.CreatedAt, UpdatedAt: s.UpdatedAt}
}

func pushSubscriptionToDomain(po model.ChatPushSubscription) *domainchat.PushSubscription {
	return &domainchat.PushSubscription{UserID: domainshared.IDFromUUID(po.UserID), Endpoint: po.Endpoint, P256DH: po.P256DH, Auth: po.Auth, UserAgent: po.UserAgent, ShowPreview: po.ShowPreview, CreatedAt: po.CreatedAt, UpdatedAt: po.UpdatedAt}
}

var _ domainchat.ConversationRepository = (*ChatRepository)(nil)
