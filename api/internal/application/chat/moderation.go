package chat

import (
	"context"
	"fmt"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
)

const (
	maxSilenceReasonRunes = 200
	maxSilenceDurationSec = 365 * 24 * 3600
	minSilenceDurationSec = 1
)

// memberModerationRepository 由真实 GORM 仓储实现的可选扩展接口，用于支持限时禁言、禁言原因与房间角色变更。
// 测试用内存桩未实现时自动回退或返回不支持错误，避免影响既有测试桩。
type memberModerationRepository interface {
	SetMemberSilence(ctx context.Context, conversationID, userID domainshared.ID, silenced bool, until *time.Time, reason string) error
	SetMemberRole(ctx context.Context, conversationID, userID domainshared.ID, role domainchat.MemberRole) error
}

// SetMemberSilencedInput 禁言或解除禁言成员的入参。
type SetMemberSilencedInput struct {
	// ActorID 执行禁言或解禁的操作者 ID。
	ActorID domainshared.ID
	// ConversationID 所属会话 ID。
	ConversationID domainshared.ID
	// TargetUserID 被操作的成员用户 ID。
	TargetUserID domainshared.ID
	// Silenced true 为禁言，false 为解除禁言。
	Silenced bool
	// DurationSeconds 可选禁言时长（秒）；nil 表示永久禁言，解除禁言时忽略。
	DurationSeconds *int64
	// Reason 可选禁言原因说明；解除禁言时忽略。
	Reason string
	// CanManageChannel 调用方是否拥有全站 chat:manage 权限，用于公开频道内的禁言授权。
	CanManageChannel bool
}

// SetMemberRoleInput 调整房间成员角色的入参。
type SetMemberRoleInput struct {
	// ActorID 执行调整的房主 ID。
	ActorID domainshared.ID
	// ConversationID 所属会话 ID。
	ConversationID domainshared.ID
	// TargetUserID 被调整角色的成员用户 ID。
	TargetUserID domainshared.ID
	// Role 目标角色（admin 或 member）。
	Role domainchat.MemberRole
}

// SetMemberSilenced 禁言或解除禁言会话成员（支持真人、机器人与跨站影子成员）。
//
// 权限边界：
//   - 房间：房主可禁言任意其他成员；房间管理员仅可禁言普通成员（含机器人）。
//   - 频道：拥有 chat:manage 权限者或创建者可禁言非房主成员。
//   - 跨站镜像房间：由持有方站点权威管理，镜像端拒绝本地发起禁言。
func (s *Service) SetMemberSilenced(ctx context.Context, in SetMemberSilencedInput) (MemberDTO, error) {
	conversation, err := s.repo.FindByIDForMember(ctx, in.ConversationID, in.ActorID)
	if err != nil {
		return MemberDTO{}, err
	}
	if !conversation.Kind().IsGroup() {
		return MemberDTO{}, domainshared.BadRequest("私聊不支持禁言")
	}
	if conversation.IsArchived() {
		return MemberDTO{}, domainchat.ErrChannelArchived
	}
	if err := s.requireAuthoritativeFederationRoom(ctx, in.ConversationID); err != nil {
		return MemberDTO{}, err
	}
	actor, err := s.repo.FindMember(ctx, in.ConversationID, in.ActorID)
	if err != nil || !actor.IsActive() {
		return MemberDTO{}, domainchat.ErrMemberNotFound
	}
	if conversation.Kind() == domainchat.ConversationChannel {
		if !in.CanManageChannel && actor.Role() != domainchat.MemberOwner {
			return MemberDTO{}, domainshared.Forbidden("只有频道管理员可以管理禁言")
		}
	} else if !actor.Role().IsAdmin() {
		return MemberDTO{}, domainshared.Forbidden("只有房主或房间管理员可以管理禁言")
	}
	if in.TargetUserID.Equal(in.ActorID) {
		return MemberDTO{}, domainshared.BadRequest("不能对自己执行禁言操作")
	}
	target, err := s.repo.FindMember(ctx, in.ConversationID, in.TargetUserID)
	if err != nil || !target.IsActive() {
		return MemberDTO{}, domainchat.ErrMemberNotFound
	}
	if target.Role() == domainchat.MemberOwner {
		return MemberDTO{}, domainshared.Forbidden("不能禁言房主")
	}
	if conversation.Kind() == domainchat.ConversationRoom && actor.Role() == domainchat.MemberAdmin && target.Role().IsAdmin() {
		return MemberDTO{}, domainshared.Forbidden("房间管理员不能禁言其他管理员")
	}
	targetUser, err := s.users.FindByID(ctx, in.TargetUserID)
	if err != nil {
		return MemberDTO{}, err
	}

	var until *time.Time
	reason := ""
	if in.Silenced {
		if in.DurationSeconds != nil {
			sec := *in.DurationSeconds
			if sec < minSilenceDurationSec || sec > maxSilenceDurationSec {
				return MemberDTO{}, domainshared.BadRequest("禁言时长无效")
			}
			t := s.now().UTC().Add(time.Duration(sec) * time.Second)
			until = &t
		}
		reason = strings.TrimSpace(in.Reason)
		if len([]rune(reason)) > maxSilenceReasonRunes {
			return MemberDTO{}, domainshared.BadRequest("禁言原因过长")
		}
	}

	fedCtx := domainchat.WithFederationActor(ctx, in.ActorID)
	if modRepo, ok := s.repo.(memberModerationRepository); ok {
		if err := modRepo.SetMemberSilence(fedCtx, in.ConversationID, in.TargetUserID, in.Silenced, until, reason); err != nil {
			return MemberDTO{}, err
		}
	} else {
		if err := s.repo.SetMemberSilenced(fedCtx, in.ConversationID, in.TargetUserID, in.Silenced); err != nil {
			return MemberDTO{}, err
		}
	}

	targetName := userToDTO(targetUser).DisplayName
	var sysMsg string
	if in.Silenced {
		sysMsg = formatSilenceSystemMessage(targetName, in.DurationSeconds, reason)
	} else {
		sysMsg = targetName + "已被解除禁言"
	}
	if err := s.saveSystemMessage(ctx, in.ConversationID, in.ActorID, sysMsg); err != nil {
		return MemberDTO{}, err
	}
	members, err := s.repo.ListMembers(ctx, in.ConversationID, false)
	if err != nil {
		return MemberDTO{}, err
	}
	events, err := s.repo.SaveEvent(ctx, memberIDs(members), domainchat.EventMemberChanged, map[string]any{
		"conversation_id": in.ConversationID.String(),
		"user_id":         in.TargetUserID.String(),
	})
	if err != nil {
		return MemberDTO{}, err
	}
	s.notifyEvents(ctx, events)
	action, duration := domainchat.RoomActionUnmute, ""
	if in.Silenced {
		action = domainchat.RoomActionMute
		if in.DurationSeconds != nil {
			duration = formatChineseDuration(*in.DurationSeconds)
		}
	}
	s.logRoom(ctx, in.ConversationID, in.ActorID, action, &in.TargetUserID, duration)
	if in.Silenced {
		s.notifyMemberModerated(MemberModerationEvent{
			EventID:          domainshared.NewID().String(),
			Action:           "mute",
			ConversationID:   in.ConversationID,
			ConversationName: conversation.Title(),
			TargetUserID:     in.TargetUserID,
			TargetName:       targetName,
			ActorUserID:      in.ActorID,
			Reason:           reason,
			OccurredAt:       s.now().UTC(),
		})
	}

	updated, err := s.repo.FindMember(ctx, in.ConversationID, in.TargetUserID)
	if err != nil {
		return MemberDTO{}, err
	}
	dtos, err := s.membersToDTO(ctx, []*domainchat.Member{updated}, in.ActorID)
	if err != nil || len(dtos) == 0 {
		return MemberDTO{}, err
	}
	return dtos[0], nil
}

// SetMemberRole 由房主授予或撤销房间管理员角色。
func (s *Service) SetMemberRole(ctx context.Context, in SetMemberRoleInput) (MemberDTO, error) {
	conversation, err := s.repo.FindByIDForMember(ctx, in.ConversationID, in.ActorID)
	if err != nil {
		return MemberDTO{}, err
	}
	if conversation.Kind() != domainchat.ConversationRoom {
		return MemberDTO{}, domainshared.BadRequest("只有房间支持设置管理员")
	}
	if err := s.requireAuthoritativeFederationRoom(ctx, in.ConversationID); err != nil {
		return MemberDTO{}, err
	}
	if in.Role != domainchat.MemberAdmin && in.Role != domainchat.MemberMember {
		return MemberDTO{}, domainshared.BadRequest("只能设置为管理员或普通成员")
	}
	actor, err := s.repo.FindMember(ctx, in.ConversationID, in.ActorID)
	if err != nil || !actor.IsActive() || actor.Role() != domainchat.MemberOwner {
		return MemberDTO{}, domainshared.Forbidden("只有房主可以调整房间管理员")
	}
	if in.TargetUserID.Equal(in.ActorID) {
		return MemberDTO{}, domainshared.BadRequest("不能修改自己的角色")
	}
	target, err := s.repo.FindMember(ctx, in.ConversationID, in.TargetUserID)
	if err != nil || !target.IsActive() {
		return MemberDTO{}, domainchat.ErrMemberNotFound
	}
	targetUser, err := s.users.FindByID(ctx, in.TargetUserID)
	if err != nil {
		return MemberDTO{}, err
	}
	if targetUser.IsBot() {
		return MemberDTO{}, domainshared.BadRequest("不能将机器人设为房间管理员")
	}
	if target.Role() != in.Role {
		modRepo, ok := s.repo.(memberModerationRepository)
		if !ok {
			return MemberDTO{}, domainshared.Internal("当前仓储不支持角色变更", nil)
		}
		if err := modRepo.SetMemberRole(domainchat.WithFederationActor(ctx, in.ActorID), in.ConversationID, in.TargetUserID, in.Role); err != nil {
			return MemberDTO{}, err
		}
		targetName := userToDTO(targetUser).DisplayName
		sysMsg := targetName + "已被设为房间管理员"
		if in.Role == domainchat.MemberMember {
			sysMsg = targetName + "已被取消房间管理员"
		}
		if err := s.saveSystemMessage(ctx, in.ConversationID, in.ActorID, sysMsg); err != nil {
			return MemberDTO{}, err
		}
		members, err := s.repo.ListMembers(ctx, in.ConversationID, false)
		if err != nil {
			return MemberDTO{}, err
		}
		events, err := s.repo.SaveEvent(ctx, memberIDs(members), domainchat.EventMemberChanged, map[string]any{
			"conversation_id": in.ConversationID.String(),
			"user_id":         in.TargetUserID.String(),
		})
		if err != nil {
			return MemberDTO{}, err
		}
		s.notifyEvents(ctx, events)
		action := domainchat.RoomActionPromote
		if in.Role == domainchat.MemberMember {
			action = domainchat.RoomActionDemote
		}
		s.logRoom(ctx, in.ConversationID, in.ActorID, action, &in.TargetUserID, "")
	}
	updated, err := s.repo.FindMember(ctx, in.ConversationID, in.TargetUserID)
	if err != nil {
		return MemberDTO{}, err
	}
	dtos, err := s.membersToDTO(ctx, []*domainchat.Member{updated}, in.ActorID)
	if err != nil || len(dtos) == 0 {
		return MemberDTO{}, err
	}
	return dtos[0], nil
}

// requireAuthoritativeFederationRoom 确认联邦房间可写且本站具有成员治理权限（非镜像房间）。
func (s *Service) requireAuthoritativeFederationRoom(ctx context.Context, id domainshared.ID) error {
	if s.federationRoom == nil {
		return nil
	}
	room, err := s.federationRoom(ctx, id.UUID())
	if err != nil {
		return err
	}
	if room.ReadOnly {
		return domainshared.Conflict("联邦房间已归档")
	}
	if room.Federated && room.Role == v1.FederationRoleMirror {
		return domainshared.Forbidden("镜像房间的成员由持有方站点管理")
	}
	return nil
}

func silencedError(member *domainchat.Member) error {
	if member == nil || !member.IsSilenced() {
		return nil
	}
	msg := "你已被禁言，暂时无法操作"
	if reason := strings.TrimSpace(member.SilencedReason()); reason != "" {
		msg += "（原因：" + reason + "）"
	}
	return domainshared.Forbidden(msg)
}

func formatSilenceSystemMessage(targetName string, durationSeconds *int64, reason string) string {
	var details []string
	if durationSeconds != nil && *durationSeconds > 0 {
		details = append(details, formatChineseDuration(*durationSeconds))
	} else {
		details = append(details, "永久")
	}
	if reason != "" {
		details = append(details, "原因："+reason)
	}
	return fmt.Sprintf("%s已被禁言（%s）", targetName, strings.Join(details, "，"))
}

func formatChineseDuration(seconds int64) string {
	switch {
	case seconds%(24*3600) == 0:
		return fmt.Sprintf("%d 天", seconds/(24*3600))
	case seconds%3600 == 0:
		return fmt.Sprintf("%d 小时", seconds/3600)
	case seconds%60 == 0:
		return fmt.Sprintf("%d 分钟", seconds/60)
	default:
		return fmt.Sprintf("%d 秒", seconds)
	}
}
