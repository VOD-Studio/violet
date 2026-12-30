package chat

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/rs/zerolog/log"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	domainuser "violet-api/internal/domain/user"
)

const (
	// managementListLimit 管理页一次最多列出的举报与操作记录。
	managementListLimit = 50
	// logDetailCleared 与 logDetailBanned 是移出成员的操作记录里的附带处理。
	logDetailCleared = "clear_messages"
	logDetailBanned  = "ban"
)

// RemovedDTO 查看者被移出房间的事实。
type RemovedDTO struct {
	At string `json:"at"`
	// By 移出他的人，账号清理后省略。
	By *UserDTO `json:"by,omitempty"`
}

// JoinRequestDTO 等待同意的加入申请。
type JoinRequestDTO struct {
	User      UserDTO `json:"user"`
	InvitedBy UserDTO `json:"invited_by"`
	CreatedAt string  `json:"created_at"`
}

// ReportReasonDTO 一个人对消息的举报。
type ReportReasonDTO struct {
	User      UserDTO `json:"user"`
	Reason    string  `json:"reason"`
	CreatedAt string  `json:"created_at"`
}

// MessageReportDTO 一条被举报的消息和全部举报。
type MessageReportDTO struct {
	Message MessageDTO        `json:"message"`
	Reasons []ReportReasonDTO `json:"reasons"`
}

// RoomLogDTO 一条操作记录。
type RoomLogDTO struct {
	ID int64 `json:"id"`
	// Actor 做这件事的人，账号清理后省略。
	Actor  *UserDTO `json:"actor,omitempty"`
	Action string   `json:"action"`
	// Target 对谁做的，改规则时省略。
	Target *UserDTO `json:"target,omitempty"`
	// Detail 补充信息：禁言时长，移出时的附带处理，或规则改成的值。
	Detail    string `json:"detail,omitempty"`
	CreatedAt string `json:"created_at"`
}

// RoomManagementDTO 房主和房管处理事情要看的内容。
type RoomManagementDTO struct {
	JoinRequests []JoinRequestDTO   `json:"join_requests"`
	Reports      []MessageReportDTO `json:"reports"`
	Banned       []UserDTO          `json:"banned"`
	Logs         []RoomLogDTO       `json:"logs"`
}

// SetRoomRulesInput 修改房间规则，省略的项不变。
type SetRoomRulesInput struct {
	UserID          domainshared.ID
	ConversationID  domainshared.ID
	OnlyAdminsSpeak *bool
	SlowModeSeconds *int
	JoinApproval    *bool
}

// RemoveMemberInput 移出成员的参数。
type RemoveMemberInput struct {
	// ActorID 房主或房管。
	ActorID        domainshared.ID
	ConversationID domainshared.ID
	TargetUserID   domainshared.ID
	// ClearMessages 一并删掉他在这里的消息，不能恢复。
	ClearMessages bool
	// Ban 以后不能再加入。
	Ban bool
}

// WithRooms 注入房间治理端口。
func (s *Service) WithRooms(repo domainchat.RoomRepository) *Service {
	s.rooms = repo
	return s
}

func (s *Service) roomRepo() (domainchat.RoomRepository, error) {
	if s.rooms == nil {
		return nil, domainshared.Internal("房间管理未配置", nil)
	}
	return s.rooms, nil
}

// readableConversation 读取用户能看的会话：仍是成员，或被移出、还能翻旧消息（返回值带 Removal）。
func (s *Service) readableConversation(ctx context.Context, conversationID, userID domainshared.ID) (*domainchat.Conversation, error) {
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, userID)
	if s.rooms == nil || !errors.Is(err, domainchat.ErrConversationNotFound) {
		return conversation, err
	}
	return s.rooms.FindRemoved(ctx, conversationID, userID)
}

// ensureShown 要求查看者看得到这条消息。
func (s *Service) ensureShown(ctx context.Context, conversation *domainchat.Conversation, messageID domainshared.ID) error {
	message, err := s.repo.FindMessage(ctx, conversation.ID(), messageID)
	if err != nil {
		return err
	}
	if !conversation.Shows(message) {
		return domainchat.ErrMessageNotFound
	}
	return nil
}

// cursorFor 让被移出的人只从移出那一刻往前翻。
func cursorFor(conversation *domainchat.Conversation, cursor *domainchat.MessageCursor) *domainchat.MessageCursor {
	removal := conversation.Removal()
	if removal == nil || (cursor != nil && !cursor.CreatedAt.After(removal.At)) {
		return cursor
	}
	return &domainchat.MessageCursor{CreatedAt: removal.At, ID: domainshared.IDFromUUID(uuid.Max)}
}

// readableMembers 被移出的人看不到之后加入的成员。
func readableMembers(conversation *domainchat.Conversation, members []*domainchat.Member) []*domainchat.Member {
	removal := conversation.Removal()
	if removal == nil {
		return members
	}
	out := make([]*domainchat.Member, 0, len(members))
	for _, member := range members {
		if !member.JoinedAt().After(removal.At) {
			out = append(out, member)
		}
	}
	return out
}

func (s *Service) removedDTO(ctx context.Context, conversation *domainchat.Conversation) *RemovedDTO {
	removal := conversation.Removal()
	if removal == nil {
		return nil
	}
	dto := &RemovedDTO{At: removal.At.Format(time.RFC3339Nano)}
	if removal.By != nil {
		if user, err := s.users.FindByID(ctx, *removal.By); err == nil {
			by := userToDTO(user)
			dto.By = &by
		}
	}
	return dto
}

// fillRoomDTO 写入房间规则与查看者被移出的事实。
func (s *Service) fillRoomDTO(ctx context.Context, dto *ConversationDTO, conversation *domainchat.Conversation) {
	rules := conversation.Rules()
	dto.OnlyAdminsSpeak, dto.SlowModeSeconds, dto.JoinApproval = rules.OnlyAdminsSpeak, rules.SlowModeSeconds, rules.JoinApproval
	dto.Removed = s.removedDTO(ctx, conversation)
}

// ensureMaySpeak 要求本人没被禁言，并且房间没有设成只让房主和房管说话。
func (s *Service) ensureMaySpeak(ctx context.Context, conversation *domainchat.Conversation, userID domainshared.ID) error {
	members, err := s.repo.ListMembers(ctx, conversation.ID(), false)
	if err != nil {
		return err
	}
	return s.refuseSpeaker(ctx, conversation, members, userID)
}

func (s *Service) refuseSpeaker(ctx context.Context, conversation *domainchat.Conversation, members []*domainchat.Member, userID domainshared.ID) error {
	for _, member := range members {
		if !member.IsActive() || !member.UserID().Equal(userID) {
			continue
		}
		if member.IsSilenced() {
			return silencedError(member)
		}
		if conversation.Rules().OnlyAdminsSpeak && !member.Role().IsAdmin() {
			bot, err := s.isBot(ctx, userID)
			if err != nil {
				return err
			}
			if !bot {
				return domainshared.Forbidden("现在只有房主和房管能说话")
			}
		}
	}
	return nil
}

// ensureTurn 慢速模式下，普通成员要隔够时间才能再发一条。用返回的 ctx 保存消息，保存时会再核对一次。
func (s *Service) ensureTurn(ctx context.Context, conversation *domainchat.Conversation, userID domainshared.ID) (context.Context, error) {
	interval := time.Duration(conversation.Rules().SlowModeSeconds) * time.Second
	if interval == 0 || s.rooms == nil {
		return ctx, nil
	}
	member, err := s.repo.FindMember(ctx, conversation.ID(), userID)
	if err != nil || member.Role().IsAdmin() {
		return ctx, err
	}
	if bot, err := s.isBot(ctx, userID); err != nil || bot {
		return ctx, err
	}
	last, err := s.rooms.LastSentAt(ctx, conversation.ID(), userID)
	if err != nil {
		return ctx, err
	}
	if last != nil {
		if err := domainchat.CheckTurn(*last, s.now(), interval); err != nil {
			return ctx, err
		}
	}
	return domainchat.WithTurn(ctx, userID, interval), nil
}

func (s *Service) isBot(ctx context.Context, userID domainshared.ID) (bool, error) {
	user, err := s.users.FindByID(ctx, userID)
	if err != nil {
		return false, err
	}
	return user.IsBot(), nil
}

// managedConversation 要求是房间的房主或房管；canManageChannel 时可以是频道的任何成员。
func (s *Service) managedConversation(ctx context.Context, userID, conversationID domainshared.ID, canManageChannel bool) (*domainchat.Conversation, error) {
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, userID)
	if err != nil {
		return nil, err
	}
	if !conversation.Kind().IsGroup() {
		return nil, domainshared.BadRequest("只有房间和频道能管理")
	}
	return conversation, s.requireGroupManager(ctx, userID, conversationID, canManageChannel && conversation.Kind() == domainchat.ConversationChannel, "只有房主和房管能管理")
}

func logFailure(err error, conversationID domainshared.ID, message string) {
	log.Warn().Err(err).Str("conversation_id", conversationID.String()).Msg(message)
}

// logRoom 追加操作记录。记录失败不影响已经生效的操作。
func (s *Service) logRoom(ctx context.Context, conversationID, actorID domainshared.ID, action domainchat.RoomAction, target *domainshared.ID, detail string) {
	if s.rooms == nil {
		return
	}
	if err := s.rooms.AppendLog(ctx, domainchat.RoomLog{
		ConversationID: conversationID, ActorID: &actorID, Action: action, TargetID: target, Detail: detail, CreatedAt: s.now(),
	}); err != nil {
		logFailure(err, conversationID, "保存操作记录失败")
	}
}

// notifyManagers 让房主和房管重新读取管理页。
func (s *Service) notifyManagers(ctx context.Context, conversationID domainshared.ID) {
	members, err := s.repo.ListMembers(ctx, conversationID, false)
	if err == nil {
		managers := make([]domainshared.ID, 0, 2)
		for _, member := range members {
			if member.Role().IsAdmin() {
				managers = append(managers, member.UserID())
			}
		}
		var events []domainchat.Event
		if events, err = s.repo.SaveEvent(ctx, managers, domainchat.EventManagementUpdated, map[string]any{"conversation_id": conversationID.String()}); err == nil {
			s.notifyEvents(ctx, events)
		}
	}
	if err != nil {
		logFailure(err, conversationID, "通知房主和房管失败")
	}
}

// SetRoomRules 修改房间规则，房主和房管都能改。
func (s *Service) SetRoomRules(ctx context.Context, in SetRoomRulesInput) (ConversationDTO, error) {
	rooms, err := s.roomRepo()
	if err != nil {
		return ConversationDTO{}, err
	}
	conversation, err := s.managedConversation(ctx, in.UserID, in.ConversationID, false)
	if err != nil {
		return ConversationDTO{}, err
	}
	before := conversation.Rules()
	next := before
	if in.OnlyAdminsSpeak != nil {
		next.OnlyAdminsSpeak = *in.OnlyAdminsSpeak
	}
	if in.SlowModeSeconds != nil {
		next.SlowModeSeconds = *in.SlowModeSeconds
	}
	if in.JoinApproval != nil {
		next.JoinApproval = *in.JoinApproval
	}
	if err := conversation.SetRules(next); err != nil {
		return ConversationDTO{}, err
	}
	if next != (domainchat.RoomRules{}) && s.federationRoom != nil {
		// 对方站点的成员不受本站规则约束，只挡住一半的人没有意义。
		room, err := s.federationRoom(ctx, in.ConversationID.UUID())
		if err != nil {
			return ConversationDTO{}, err
		}
		if room.Federated {
			return ConversationDTO{}, domainshared.Conflict("跨站群不支持这些规则")
		}
	}
	if next == before {
		return s.conversationDTO(ctx, conversation, in.UserID, true)
	}
	if err := rooms.SaveRules(ctx, conversation); err != nil {
		return ConversationDTO{}, err
	}
	var notes []string
	if next.OnlyAdminsSpeak != before.OnlyAdminsSpeak {
		s.logRoom(ctx, in.ConversationID, in.UserID, domainchat.RoomActionOnlyAdminsSpeak, nil, strconv.FormatBool(next.OnlyAdminsSpeak))
		if next.OnlyAdminsSpeak {
			notes = append(notes, "现在只有房主和房管能说话")
		} else {
			notes = append(notes, "大家又可以说话了")
		}
	}
	if next.SlowModeSeconds != before.SlowModeSeconds {
		s.logRoom(ctx, in.ConversationID, in.UserID, domainchat.RoomActionSlowMode, nil, strconv.Itoa(next.SlowModeSeconds))
		if next.SlowModeSeconds > 0 {
			notes = append(notes, "慢速模式已打开，每 "+formatChineseDuration(int64(next.SlowModeSeconds))+"能发一条")
		} else {
			notes = append(notes, "慢速模式已关闭")
		}
	}
	if next.JoinApproval != before.JoinApproval {
		s.logRoom(ctx, in.ConversationID, in.UserID, domainchat.RoomActionJoinApproval, nil, strconv.FormatBool(next.JoinApproval))
	}
	for _, note := range notes {
		if err := s.saveSystemMessage(ctx, in.ConversationID, in.UserID, note); err != nil {
			return ConversationDTO{}, err
		}
	}
	if err := s.broadcast(ctx, in.ConversationID, domainchat.EventMemberChanged, map[string]any{"conversation_id": in.ConversationID.String()}); err != nil {
		return ConversationDTO{}, err
	}
	return s.conversationDTO(ctx, conversation, in.UserID, true)
}

// RoomManagement 列出待处理的加入申请与举报、不能再加入的名单和操作记录。
func (s *Service) RoomManagement(ctx context.Context, userID, conversationID domainshared.ID, canManageChannel bool) (RoomManagementDTO, error) {
	rooms, err := s.roomRepo()
	if err != nil {
		return RoomManagementDTO{}, err
	}
	if _, err := s.managedConversation(ctx, userID, conversationID, canManageChannel); err != nil {
		return RoomManagementDTO{}, err
	}
	requests, err := rooms.ListJoinRequests(ctx, conversationID)
	if err != nil {
		return RoomManagementDTO{}, err
	}
	reports, err := rooms.ListOpenReports(ctx, conversationID, managementListLimit)
	if err != nil {
		return RoomManagementDTO{}, err
	}
	banned, err := rooms.ListBanned(ctx, conversationID)
	if err != nil {
		return RoomManagementDTO{}, err
	}
	logs, err := rooms.ListLogs(ctx, conversationID, managementListLimit)
	if err != nil {
		return RoomManagementDTO{}, err
	}
	people := append([]domainshared.ID{}, banned...)
	for _, request := range requests {
		people = append(people, request.UserID, request.InvitedBy)
	}
	for _, report := range reports {
		people = append(people, report.ReporterID)
	}
	for _, entry := range logs {
		for _, id := range []*domainshared.ID{entry.ActorID, entry.TargetID} {
			if id != nil {
				people = append(people, *id)
			}
		}
	}
	users := map[domainshared.ID]UserDTO{}
	if len(people) > 0 {
		found, err := s.users.FindByIDs(ctx, uniqueIDs(people))
		if err != nil {
			return RoomManagementDTO{}, err
		}
		for _, user := range found {
			users[user.GetID()] = userToDTO(user)
		}
	}
	find := func(id *domainshared.ID) *UserDTO {
		if id == nil {
			return nil
		}
		if user, ok := users[*id]; ok {
			return &user
		}
		return nil
	}
	out := RoomManagementDTO{JoinRequests: []JoinRequestDTO{}, Reports: []MessageReportDTO{}, Banned: []UserDTO{}, Logs: []RoomLogDTO{}}
	for _, request := range requests {
		user, inviter := find(&request.UserID), find(&request.InvitedBy)
		if user != nil && inviter != nil {
			out.JoinRequests = append(out.JoinRequests, JoinRequestDTO{User: *user, InvitedBy: *inviter, CreatedAt: request.CreatedAt.Format(time.RFC3339Nano)})
		}
	}
	at := map[domainshared.ID]int{}
	for _, report := range reports {
		reporter := find(&report.ReporterID)
		if reporter == nil {
			continue
		}
		index, known := at[report.MessageID]
		if !known {
			message, err := s.repo.FindMessage(ctx, conversationID, report.MessageID)
			if err != nil {
				return RoomManagementDTO{}, err
			}
			dto, err := s.messageDTO(ctx, message, userID)
			if err != nil {
				return RoomManagementDTO{}, err
			}
			index = len(out.Reports)
			at[report.MessageID] = index
			out.Reports = append(out.Reports, MessageReportDTO{Message: dto})
		}
		out.Reports[index].Reasons = append(out.Reports[index].Reasons, ReportReasonDTO{User: *reporter, Reason: report.Reason, CreatedAt: report.CreatedAt.Format(time.RFC3339Nano)})
	}
	for _, id := range banned {
		if user := find(&id); user != nil {
			out.Banned = append(out.Banned, *user)
		}
	}
	for _, entry := range logs {
		out.Logs = append(out.Logs, RoomLogDTO{
			ID: entry.ID, Actor: find(entry.ActorID), Action: string(entry.Action), Target: find(entry.TargetID),
			Detail: entry.Detail, CreatedAt: entry.CreatedAt.Format(time.RFC3339Nano),
		})
	}
	return out, nil
}

// admitMember 让邀请的人加入房间并通知所有人。actorID 是向对方站点同步时的操作人，inviterID 是邀请的人。
func (s *Service) admitMember(ctx context.Context, conversation *domainchat.Conversation, actorID, inviterID domainshared.ID, invitee *domainuser.User) error {
	if err := s.joinRoom(ctx, conversation.ID(), actorID, invitee.GetID()); err != nil {
		return err
	}
	return s.announceMember(ctx, conversation, inviterID, invitee)
}

// joinRoom 把人存成房间成员，不能再加入的人除外。
func (s *Service) joinRoom(ctx context.Context, conversationID, actorID, inviteeID domainshared.ID) error {
	if s.rooms != nil {
		banned, err := s.rooms.IsBanned(ctx, conversationID, inviteeID)
		if err != nil {
			return err
		}
		if banned {
			return domainshared.Conflict("对方在不能再加入的名单里，先由房主或房管放行")
		}
	}
	return s.repo.SaveMember(domainchat.WithFederationActor(ctx, actorID), mustMember(conversationID, inviteeID, domainchat.MemberMember, s.now()))
}

// announceMember 收掉多余的申请，再告诉大家新成员来了。
func (s *Service) announceMember(ctx context.Context, conversation *domainchat.Conversation, inviterID domainshared.ID, invitee *domainuser.User) error {
	conversationID, inviteeID := conversation.ID(), invitee.GetID()
	if s.rooms != nil {
		if pending, err := s.rooms.TakeJoinRequest(ctx, conversationID, inviteeID); err != nil {
			return err
		} else if pending != nil {
			s.notifyManagers(ctx, conversationID)
		}
	}
	if err := s.saveSystemMessage(ctx, conversationID, inviterID, userToDTO(invitee).DisplayName+"已加入群聊"); err != nil {
		return err
	}
	events, err := s.repo.SaveEvent(ctx, []domainshared.ID{inviteeID}, domainchat.EventRoomInvited, map[string]any{"conversation_id": conversationID.String()})
	if err != nil {
		return err
	}
	s.publishRoomInvites(ctx, conversation, inviterID, []domainshared.ID{inviteeID})
	s.notifyEvents(ctx, events)
	return s.broadcast(ctx, conversationID, domainchat.EventMemberChanged, map[string]any{"conversation_id": conversationID.String(), "user_id": inviteeID.String()})
}

// DecideJoinRequest 同意或拒绝一条加入申请。
func (s *Service) DecideJoinRequest(ctx context.Context, userID, conversationID, applicantID domainshared.ID, accept bool) error {
	rooms, err := s.roomRepo()
	if err != nil {
		return err
	}
	conversation, err := s.managedConversation(ctx, userID, conversationID, false)
	if err != nil {
		return err
	}
	applicant, err := s.users.FindByID(ctx, applicantID)
	if err != nil {
		return err
	}
	if accept {
		if err := s.requireWritableFederationRoom(ctx, conversationID); err != nil {
			return err
		}
	}
	request, err := rooms.TakeJoinRequest(ctx, conversationID, applicantID)
	if err != nil {
		return err
	}
	if request == nil {
		return domainshared.NotFound("加入申请")
	}
	action := domainchat.RoomActionDeclineJoin
	if accept {
		action = domainchat.RoomActionAcceptJoin
		if err := s.joinRoom(ctx, conversationID, userID, applicantID); err != nil {
			// 没加入成功就放回申请，请求中断了也要放回，否则没人能再批准。
			return errors.Join(err, rooms.SaveJoinRequest(context.WithoutCancel(ctx), conversationID, *request))
		}
		if err := s.announceMember(ctx, conversation, request.InvitedBy, applicant); err != nil {
			return err
		}
	}
	s.logRoom(ctx, conversationID, userID, action, &applicantID, "")
	s.notifyManagers(ctx, conversationID)
	return nil
}

// UnbanMember 把一个人从不能再加入的名单里去掉，不会让他自动回来。
func (s *Service) UnbanMember(ctx context.Context, userID, conversationID, targetID domainshared.ID) error {
	rooms, err := s.roomRepo()
	if err != nil {
		return err
	}
	if _, err := s.managedConversation(ctx, userID, conversationID, false); err != nil {
		return err
	}
	removed, err := rooms.Unban(ctx, conversationID, targetID)
	if err != nil || !removed {
		return err
	}
	s.logRoom(ctx, conversationID, userID, domainchat.RoomActionUnban, &targetID, "")
	s.notifyManagers(ctx, conversationID)
	return nil
}

// ReportMessage 向房主和房管举报一条消息，频道里的由站长处理。
func (s *Service) ReportMessage(ctx context.Context, userID, conversationID, messageID domainshared.ID, reason string) error {
	rooms, err := s.roomRepo()
	if err != nil {
		return err
	}
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, userID)
	if err != nil {
		return err
	}
	if !conversation.Kind().IsGroup() {
		return domainshared.BadRequest("只有房间和频道里的消息能举报")
	}
	message, err := s.repo.FindMessage(ctx, conversationID, messageID)
	if err != nil {
		return err
	}
	report, err := domainchat.NewMessageReport(message, userID, reason, s.now())
	if err != nil {
		return err
	}
	if err := rooms.SaveReport(ctx, report); err != nil {
		return err
	}
	s.notifyManagers(ctx, conversationID)
	return nil
}

// ResolveReports 把对一条消息的举报标为已处理。
func (s *Service) ResolveReports(ctx context.Context, userID, conversationID, messageID domainshared.ID, canManageChannel bool) error {
	rooms, err := s.roomRepo()
	if err != nil {
		return err
	}
	if _, err := s.managedConversation(ctx, userID, conversationID, canManageChannel); err != nil {
		return err
	}
	message, err := s.repo.FindMessage(ctx, conversationID, messageID)
	if err != nil {
		return err
	}
	resolved, err := rooms.ResolveReports(ctx, conversationID, messageID, s.now())
	if err != nil || resolved == 0 {
		return err
	}
	sender := message.SenderID()
	s.logRoom(ctx, conversationID, userID, domainchat.RoomActionResolveReport, &sender, "")
	s.notifyManagers(ctx, conversationID)
	return nil
}

// TransferOwner 房主把房间转给一位成员，自己成为房管。
func (s *Service) TransferOwner(ctx context.Context, userID, conversationID, targetID domainshared.ID) error {
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, userID)
	if err != nil {
		return err
	}
	if conversation.Kind() != domainchat.ConversationRoom || !conversation.OwnerID().Equal(userID) {
		return domainshared.Forbidden("只有房主能转让房间")
	}
	if targetID.Equal(userID) {
		return domainshared.BadRequest("你已经是房主了")
	}
	if s.federationRoom != nil {
		room, err := s.federationRoom(ctx, conversationID.UUID())
		if err != nil {
			return err
		}
		if room.Federated {
			return domainshared.Conflict("跨站群不能转让房主")
		}
	}
	member, err := s.repo.FindMember(ctx, conversationID, targetID)
	if err != nil {
		return err
	}
	if !member.IsActive() {
		return domainchat.ErrMemberNotFound
	}
	target, err := s.users.FindByID(ctx, targetID)
	if err != nil {
		return err
	}
	if target.IsBot() || target.IsShadow() {
		return domainshared.BadRequest("只能转给本站的成员")
	}
	now := s.now()
	if err := conversation.TransferOwnership(targetID, now); err != nil {
		return err
	}
	if err := s.repo.TransferOwnership(ctx, conversationID, userID, targetID, now); err != nil {
		return err
	}
	s.logRoom(ctx, conversationID, userID, domainchat.RoomActionTransfer, &targetID, "")
	if err := s.saveSystemMessage(ctx, conversationID, userID, userToDTO(target).DisplayName+"现在是房主"); err != nil {
		return err
	}
	return s.broadcast(ctx, conversationID, domainchat.EventMemberChanged, map[string]any{"conversation_id": conversationID.String(), "user_id": targetID.String()})
}

// clearMessages 删掉一个人在会话里的全部消息，并让所有人重新读取历史。
func (s *Service) clearMessages(ctx context.Context, conversationID, senderID, actorID domainshared.ID) error {
	rooms, err := s.roomRepo()
	if err != nil {
		return err
	}
	ids, err := rooms.ClearMessages(ctx, conversationID, senderID, actorID, s.now())
	if err != nil {
		return err
	}
	for _, id := range ids {
		if s.observer != nil {
			s.observer.MessageRemoved(conversationID, id)
		}
		if s.mediaRefs != nil {
			if err := s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerChatMessage, id.String(), "聊天消息删除"); err != nil {
				logFailure(err, conversationID, "释放聊天媒体引用失败")
			}
		}
	}
	if len(ids) == 0 {
		return nil
	}
	return s.broadcast(ctx, conversationID, domainchat.EventMessagesCleared, map[string]any{"conversation_id": conversationID.String(), "user_id": senderID.String()})
}

// removalDetail 操作记录里写明移出时一并做了什么。
func removalDetail(in RemoveMemberInput) string {
	var parts []string
	if in.ClearMessages {
		parts = append(parts, logDetailCleared)
	}
	if in.Ban {
		parts = append(parts, logDetailBanned)
	}
	return strings.Join(parts, ",")
}

// requestJoin 记下加入申请，等房主或房管处理。
func (s *Service) requestJoin(ctx context.Context, conversationID, inviterID, inviteeID domainshared.ID) error {
	rooms, err := s.roomRepo()
	if err != nil {
		return err
	}
	banned, err := rooms.IsBanned(ctx, conversationID, inviteeID)
	if err != nil {
		return err
	}
	if banned {
		return domainshared.Conflict("对方在不能再加入的名单里，先由房主或房管放行")
	}
	if err := rooms.SaveJoinRequest(ctx, conversationID, domainchat.JoinRequest{UserID: inviteeID, InvitedBy: inviterID, CreatedAt: s.now()}); err != nil {
		return err
	}
	s.notifyManagers(ctx, conversationID)
	return nil
}
