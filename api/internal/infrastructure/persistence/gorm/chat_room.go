package gorm

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

var _ domainchat.RoomRepository = (*ChatRepository)(nil)

// conversationForMember 会话加上查看者自己的成员记录。
type conversationForMember struct {
	model.ChatConversation
	MemberRemoved   bool
	MemberLeftAt    *time.Time
	MemberRemovedBy *uuid.UUID
}

const conversationForMemberColumns = "c.*, cm.removed AS member_removed, cm.left_at AS member_left_at, cm.removed_by AS member_removed_by"

// toDomain 被移出的房间以移出时刻为更新时间，之后的动静不会让它在列表里往前跑。
func (row conversationForMember) toDomain() *domainchat.Conversation {
	if row.MemberRemoved && row.MemberLeftAt != nil {
		row.UpdatedAt = *row.MemberLeftAt
	}
	c := conversationToDomain(row.ChatConversation)
	if row.MemberRemoved && row.MemberLeftAt != nil {
		c.RestoreRemoval(&domainchat.Removal{At: *row.MemberLeftAt, By: idFromUUID(row.MemberRemovedBy)})
	}
	return c
}

func idFromUUID(raw *uuid.UUID) *domainshared.ID {
	if raw == nil {
		return nil
	}
	id := domainshared.IDFromUUID(*raw)
	return &id
}

func (r *ChatRepository) SaveRules(ctx context.Context, conversationID domainshared.ID, before, next domainchat.RoomRules) error {
	updates := map[string]any{}
	if next.OnlyAdminsSpeak != before.OnlyAdminsSpeak {
		updates["only_admins_speak"] = next.OnlyAdminsSpeak
	}
	if next.SlowModeSeconds != before.SlowModeSeconds {
		updates["slow_mode_seconds"] = next.SlowModeSeconds
	}
	if next.JoinApproval != before.JoinApproval {
		updates["join_approval"] = next.JoinApproval
	}
	if len(updates) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).Model(&model.ChatConversation{}).
		Where("id = ?", conversationID.UUID()).UpdateColumns(updates).Error
}

func (r *ChatRepository) FindRemoved(ctx context.Context, conversationID, userID domainshared.ID) (*domainchat.Conversation, error) {
	var row conversationForMember
	err := r.db.WithContext(ctx).
		Table("chat_conversations c").
		Select(conversationForMemberColumns).
		Joins("JOIN chat_conversation_members cm ON cm.conversation_id = c.id").
		Where("c.id = ? AND cm.user_id = ? AND cm.removed AND cm.left_at IS NOT NULL", conversationID.UUID(), userID.UUID()).
		Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, domainchat.ErrConversationNotFound
	}
	if err != nil {
		return nil, err
	}
	return row.toDomain(), nil
}

func (r *ChatRepository) DismissRemoved(ctx context.Context, conversationID, userID domainshared.ID) error {
	result := r.db.WithContext(ctx).Model(&model.ChatConversationMember{}).
		Where("conversation_id = ? AND user_id = ? AND removed", conversationID.UUID(), userID.UUID()).
		Update("removed", false)
	if result.Error == nil && result.RowsAffected == 0 {
		return domainchat.ErrConversationNotFound
	}
	return result.Error
}

func (r *ChatRepository) RemoveMember(ctx context.Context, in domainchat.RemoveMemberInput) error {
	return r.withFederationActor(domainchat.WithFederationActor(ctx, in.ActorID), in.ConversationID.UUID(), func(db *gorm.DB) error {
		return db.Transaction(func(tx *gorm.DB) error {
			if err := updateMember(tx, in.ConversationID, in.UserID, false, map[string]any{
				"left_at": in.At, "removed": in.KeepReadable, "removed_by": in.ActorID.UUID(), "pinned_at": nil,
			}); err != nil {
				return err
			}
			if !in.Ban {
				return nil
			}
			return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&model.ChatRoomBan{
				ConversationID: in.ConversationID.UUID(), UserID: in.UserID.UUID(), BannedBy: new(in.ActorID.UUID()), CreatedAt: in.At,
			}).Error
		})
	})
}

func (r *ChatRepository) ClearMessages(ctx context.Context, conversationID, senderID, actorID domainshared.ID, now time.Time) ([]domainshared.ID, error) {
	var ids []uuid.UUID
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Raw(`UPDATE chat_messages SET deleted_at = coalesce(deleted_at, ?), deleted_by = coalesce(deleted_by, ?), updated_at = ?, cleared = true
			WHERE conversation_id = ? AND sender_id = ? AND message_type <> ? AND NOT cleared RETURNING id`,
			now, actorID.UUID(), now, conversationID.UUID(), senderID.UUID(), string(domainchat.MessageSystem)).Scan(&ids).Error; err != nil {
			return err
		}
		for _, statement := range []string{
			"DELETE FROM chat_message_pins WHERE conversation_id = ? AND message_id IN (SELECT id FROM chat_messages WHERE conversation_id = ? AND sender_id = ?)",
			"DELETE FROM chat_message_reports WHERE conversation_id = ? AND message_id IN (SELECT id FROM chat_messages WHERE conversation_id = ? AND sender_id = ?)",
		} {
			if err := tx.Exec(statement, conversationID.UUID(), conversationID.UUID(), senderID.UUID()).Error; err != nil {
				return err
			}
		}
		return tx.Exec("DELETE FROM chat_message_reactions WHERE message_id IN (SELECT id FROM chat_messages WHERE conversation_id = ? AND sender_id = ?)",
			conversationID.UUID(), senderID.UUID()).Error
	})
	out := make([]domainshared.ID, 0, len(ids))
	for _, id := range ids {
		out = append(out, domainshared.IDFromUUID(id))
	}
	return out, err
}

func (r *ChatRepository) LastSentAt(ctx context.Context, conversationID, userID domainshared.ID) (*time.Time, error) {
	var at sql.NullTime
	err := r.db.WithContext(ctx).Raw("SELECT max(created_at) FROM chat_messages WHERE conversation_id = ? AND sender_id = ? AND message_type <> ?",
		conversationID.UUID(), userID.UUID(), string(domainchat.MessageSystem)).Scan(&at).Error
	if err != nil || !at.Valid {
		return nil, err
	}
	return &at.Time, nil
}

// takeTurn 按 domainchat.WithTurn 的要求核对间隔，锁到事务结束，同一个人同时发的几条依次核对。
func takeTurn(ctx context.Context, tx *gorm.DB, message *domainchat.Message) error {
	interval := domainchat.TurnInterval(ctx, message.SenderID())
	if interval == 0 {
		return nil
	}
	conversationID, senderID := message.ConversationID().UUID(), message.SenderID().UUID()
	if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 218))", conversationID.String()+senderID.String()).Error; err != nil {
		return err
	}
	var last sql.NullTime
	// 幂等键相同的是同一条消息的重试，留给唯一约束处理。
	if err := tx.Raw("SELECT max(created_at) FROM chat_messages WHERE conversation_id = ? AND sender_id = ? AND message_type <> ? AND idempotency_key <> ?",
		conversationID, senderID, string(domainchat.MessageSystem), message.IdempotencyKey()).Scan(&last).Error; err != nil || !last.Valid {
		return err
	}
	return domainchat.CheckTurn(last.Time, message.CreatedAt(), interval)
}

func (r *ChatRepository) IsBanned(ctx context.Context, conversationID, userID domainshared.ID) (bool, error) {
	var count int64
	err := r.db.WithContext(ctx).Model(&model.ChatRoomBan{}).
		Where("conversation_id = ? AND user_id = ?", conversationID.UUID(), userID.UUID()).Count(&count).Error
	return count > 0, err
}

func (r *ChatRepository) Unban(ctx context.Context, conversationID, userID domainshared.ID) (bool, error) {
	result := r.db.WithContext(ctx).
		Delete(&model.ChatRoomBan{}, "conversation_id = ? AND user_id = ?", conversationID.UUID(), userID.UUID())
	return result.RowsAffected > 0, result.Error
}

func (r *ChatRepository) ListBanned(ctx context.Context, conversationID domainshared.ID) ([]domainshared.ID, error) {
	var rows []model.ChatRoomBan
	if err := r.db.WithContext(ctx).Where("conversation_id = ?", conversationID.UUID()).
		Order("created_at DESC, user_id").Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]domainshared.ID, 0, len(rows))
	for _, row := range rows {
		out = append(out, domainshared.IDFromUUID(row.UserID))
	}
	return out, nil
}

func (r *ChatRepository) SaveJoinRequest(ctx context.Context, conversationID domainshared.ID, request domainchat.JoinRequest) error {
	return r.db.WithContext(ctx).Clauses(clause.OnConflict{DoNothing: true}).Create(&model.ChatJoinRequest{
		ConversationID: conversationID.UUID(), UserID: request.UserID.UUID(), InvitedBy: request.InvitedBy.UUID(), CreatedAt: request.CreatedAt,
	}).Error
}

func (r *ChatRepository) TakeJoinRequest(ctx context.Context, conversationID, userID domainshared.ID) (*domainchat.JoinRequest, error) {
	var rows []model.ChatJoinRequest
	if err := r.db.WithContext(ctx).Clauses(clause.Returning{}).
		Where("conversation_id = ? AND user_id = ?", conversationID.UUID(), userID.UUID()).
		Delete(&rows).Error; err != nil || len(rows) == 0 {
		return nil, err
	}
	request := joinRequestToDomain(rows[0])
	return &request, nil
}

func (r *ChatRepository) ListJoinRequests(ctx context.Context, conversationID domainshared.ID) ([]domainchat.JoinRequest, error) {
	var rows []model.ChatJoinRequest
	if err := r.db.WithContext(ctx).Where("conversation_id = ?", conversationID.UUID()).
		Order("created_at, user_id").Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]domainchat.JoinRequest, 0, len(rows))
	for _, row := range rows {
		out = append(out, joinRequestToDomain(row))
	}
	return out, nil
}

func joinRequestToDomain(row model.ChatJoinRequest) domainchat.JoinRequest {
	return domainchat.JoinRequest{UserID: domainshared.IDFromUUID(row.UserID), InvitedBy: domainshared.IDFromUUID(row.InvitedBy), CreatedAt: row.CreatedAt}
}

func (r *ChatRepository) SaveReport(ctx context.Context, report domainchat.MessageReport) error {
	return r.db.WithContext(ctx).Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "message_id"}, {Name: "reporter_id"}},
		DoUpdates: clause.Assignments(map[string]any{"reason": report.Reason, "created_at": report.CreatedAt, "resolved_at": nil}),
	}).Create(&model.ChatMessageReport{
		MessageID: report.MessageID.UUID(), ReporterID: report.ReporterID.UUID(), ConversationID: report.ConversationID.UUID(),
		Reason: report.Reason, CreatedAt: report.CreatedAt,
	}).Error
}

func (r *ChatRepository) ListOpenReports(ctx context.Context, conversationID domainshared.ID, limit int) ([]domainchat.MessageReport, error) {
	var rows []model.ChatMessageReport
	if err := r.db.WithContext(ctx).
		Where("conversation_id = ? AND resolved_at IS NULL", conversationID.UUID()).
		Where("EXISTS (SELECT 1 FROM chat_messages m WHERE m.id = message_id AND m.deleted_at IS NULL)").
		Order("created_at, reporter_id").Limit(limit).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]domainchat.MessageReport, 0, len(rows))
	for _, row := range rows {
		out = append(out, domainchat.MessageReport{
			ConversationID: conversationID, MessageID: domainshared.IDFromUUID(row.MessageID),
			ReporterID: domainshared.IDFromUUID(row.ReporterID), Reason: row.Reason, CreatedAt: row.CreatedAt,
		})
	}
	return out, nil
}

func (r *ChatRepository) ResolveReports(ctx context.Context, conversationID, messageID domainshared.ID, now time.Time) (int64, error) {
	result := r.db.WithContext(ctx).Model(&model.ChatMessageReport{}).
		Where("conversation_id = ? AND message_id = ? AND resolved_at IS NULL", conversationID.UUID(), messageID.UUID()).
		Update("resolved_at", now)
	return result.RowsAffected, result.Error
}

func (r *ChatRepository) AppendLog(ctx context.Context, log domainchat.RoomLog) error {
	row := &model.ChatRoomLog{ConversationID: log.ConversationID.UUID(), Action: string(log.Action), Detail: log.Detail, CreatedAt: log.CreatedAt}
	if log.ActorID != nil {
		row.ActorID = new(log.ActorID.UUID())
	}
	if log.TargetID != nil {
		row.TargetID = new(log.TargetID.UUID())
	}
	return r.db.WithContext(ctx).Create(row).Error
}

func (r *ChatRepository) ListLogs(ctx context.Context, conversationID domainshared.ID, limit int) ([]domainchat.RoomLog, error) {
	var rows []model.ChatRoomLog
	if err := r.db.WithContext(ctx).Where("conversation_id = ?", conversationID.UUID()).
		Order("id DESC").Limit(limit).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]domainchat.RoomLog, 0, len(rows))
	for _, row := range rows {
		out = append(out, domainchat.RoomLog{
			ID: row.ID, ConversationID: conversationID, ActorID: idFromUUID(row.ActorID), Action: domainchat.RoomAction(row.Action),
			TargetID: idFromUUID(row.TargetID), Detail: row.Detail, CreatedAt: row.CreatedAt,
		})
	}
	return out, nil
}
