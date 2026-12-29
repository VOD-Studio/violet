package chat

import (
	"context"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
)

// UnmuteMemberByBot 由本站机器人在权威持有的群聊/频道中解除成员禁言。
// 权限（发起人是否为站长或群管、任务是否合法）由调用方预先核验；此处负责房间归属、机器人成员资格与状态写入。
func (s *Service) UnmuteMemberByBot(ctx context.Context, botUserID, conversationID, targetUserID domainshared.ID) error {
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, botUserID)
	if err != nil {
		return err
	}
	if conversation.Kind() == domainchat.ConversationDirect {
		return domainshared.BadRequest("私聊不支持禁言管理")
	}
	if conversation.IsArchived() {
		return domainchat.ErrChannelArchived
	}
	if err := s.requireAuthoritativeFederationRoom(ctx, conversationID); err != nil {
		return err
	}
	botMember, err := s.repo.FindMember(ctx, conversationID, botUserID)
	if err != nil || !botMember.IsActive() {
		return domainchat.ErrMemberNotFound
	}
	target, err := s.repo.FindMember(ctx, conversationID, targetUserID)
	if err != nil || !target.IsActive() {
		return domainchat.ErrMemberNotFound
	}
	if !target.IsSilenced() {
		return nil
	}
	targetUser, err := s.users.FindByID(ctx, targetUserID)
	if err != nil {
		return err
	}
	// 使用房主或机器人作为治理记录操作者，确保权威联邦房能向外同步解禁事件。
	actorID := botUserID
	if !conversation.OwnerID().IsZero() {
		if owner, ownerErr := s.repo.FindMember(ctx, conversationID, conversation.OwnerID()); ownerErr == nil && owner.IsActive() && owner.Role().IsAdmin() {
			actorID = conversation.OwnerID()
		}
	}
	fedCtx := domainchat.WithFederationActor(ctx, actorID)
	if modRepo, ok := s.repo.(memberModerationRepository); ok {
		if err := modRepo.SetMemberSilence(fedCtx, conversationID, targetUserID, false, nil, ""); err != nil {
			return err
		}
	} else {
		if err := s.repo.SetMemberSilenced(fedCtx, conversationID, targetUserID, false); err != nil {
			return err
		}
	}
	if err := s.saveSystemMessage(ctx, conversationID, botUserID, userToDTO(targetUser).DisplayName+"已被解除禁言"); err != nil {
		return err
	}
	members, err := s.repo.ListMembers(ctx, conversationID, false)
	if err != nil {
		return err
	}
	events, err := s.repo.SaveEvent(ctx, memberIDs(members), domainchat.EventMemberChanged, map[string]any{
		"conversation_id": conversationID.String(),
		"user_id":         targetUserID.String(),
	})
	if err != nil {
		return err
	}
	s.notifyEvents(ctx, events)
	return nil
}

// InviteMemberByBot 由本站机器人在权威持有的群聊中邀请本站用户加入或重新加入。
func (s *Service) InviteMemberByBot(ctx context.Context, botUserID, conversationID, inviteeID domainshared.ID) error {
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, botUserID)
	if err != nil {
		return err
	}
	if conversation.Kind() == domainchat.ConversationChannel {
		return domainchat.ErrChannelManaged
	}
	if conversation.Kind() != domainchat.ConversationRoom {
		return domainshared.BadRequest("私聊不能邀请成员")
	}
	if conversation.IsArchived() {
		return domainchat.ErrChannelArchived
	}
	if err := s.requireWritableFederationRoom(ctx, conversationID); err != nil {
		return err
	}
	botMember, err := s.repo.FindMember(ctx, conversationID, botUserID)
	if err != nil || !botMember.IsActive() {
		return domainchat.ErrMemberNotFound
	}
	if existing, err := s.repo.FindMember(ctx, conversationID, inviteeID); err == nil && existing.IsActive() {
		return nil
	}
	invitee, err := s.users.FindByID(ctx, inviteeID)
	if err != nil {
		return err
	}
	if invitee.IsShadow() {
		return domainshared.Forbidden("远端用户须通过联邦房间邀请")
	}
	actorID := botUserID
	if !conversation.OwnerID().IsZero() {
		if owner, ownerErr := s.repo.FindMember(ctx, conversationID, conversation.OwnerID()); ownerErr == nil && owner.IsActive() && owner.Role().IsAdmin() {
			actorID = conversation.OwnerID()
		}
	}
	if err := s.repo.SaveMember(domainchat.WithFederationActor(ctx, actorID), mustMember(conversationID, inviteeID, domainchat.MemberMember, s.now())); err != nil {
		return err
	}
	if err := s.saveSystemMessage(ctx, conversationID, botUserID, userToDTO(invitee).DisplayName+"已加入群聊"); err != nil {
		return err
	}
	members, err := s.repo.ListMembers(ctx, conversationID, false)
	if err != nil {
		return err
	}
	recipients := memberIDs(members)
	events, err := s.repo.SaveEvent(ctx, []domainshared.ID{inviteeID}, domainchat.EventRoomInvited, map[string]any{"conversation_id": conversationID.String()})
	if err != nil {
		return err
	}
	s.publishRoomInvites(ctx, conversation, botUserID, []domainshared.ID{inviteeID})
	changed, err := s.repo.SaveEvent(ctx, recipients, domainchat.EventMemberChanged, map[string]any{"conversation_id": conversationID.String(), "user_id": inviteeID.String()})
	if err != nil {
		return err
	}
	s.notifyEvents(ctx, append(events, changed...))
	return nil
}
