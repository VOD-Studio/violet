package chat

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
)

const (
	maxForwardTargets   = 20
	maxForwardKeyLength = 80
	maxSearchTextRunes  = 100
)

// ForwardMessageInput 把一条消息转发到几个会话的参数。
type ForwardMessageInput struct {
	UserID         domainshared.ID
	ConversationID domainshared.ID
	MessageID      domainshared.ID
	// TargetIDs 目标会话，重复的只发一次。
	TargetIDs []domainshared.ID
	// Comment 附在后面的一句话，单独成一条消息。
	Comment string
	// WithSource 是否写明最初是谁说的。
	WithSource bool
	// IdempotencyKey 整次转发的幂等键，各会话自己的键由它派生。
	IdempotencyKey string
}

// MessagePinDTO 一条置顶。
type MessagePinDTO struct {
	Message MessageDTO `json:"message"`
	// PinnedBy 置顶的人；账号清理后省略。
	PinnedBy *UserDTO `json:"pinned_by,omitempty"`
	PinnedAt string   `json:"pinned_at"`
}

// ForwardMessage 把消息转发到几个会话，返回新发出的消息。
//
// 先核对每个会话都能发言再开始发，不会因为其中一个不行而只发出一半。
func (s *Service) ForwardMessage(ctx context.Context, in ForwardMessageInput) ([]MessageDTO, error) {
	targets := uniqueIDs(in.TargetIDs)
	if len(targets) == 0 || len(targets) > maxForwardTargets {
		return nil, domainshared.BadRequest("一次转发到 1 至 20 个会话")
	}
	if in.IdempotencyKey == "" || len(in.IdempotencyKey) > maxForwardKeyLength {
		return nil, domainshared.BadRequest("幂等键无效")
	}
	comment := strings.TrimSpace(in.Comment)
	if len([]rune(comment)) > domainchat.MaxMessageContentLength {
		return nil, domainshared.BadRequest("附带的话太长")
	}
	turnKey := func(conversation *domainchat.Conversation) string {
		return in.IdempotencyKey + ":" + conversation.ID().String()
	}
	source, content, files, err := s.forwardSource(ctx, in)
	if err != nil {
		return nil, err
	}
	type target struct {
		conversation *domainchat.Conversation
		// ctx 带着这个会话的慢速要求，只用来保存转发的那条。
		ctx context.Context
	}
	ready := make([]target, 0, len(targets))
	for _, id := range targets {
		conversation, err := s.repo.FindByIDForMember(ctx, id, in.UserID)
		if err != nil {
			return nil, err
		}
		if err := s.requireCanPost(ctx, conversation, in.UserID); err != nil {
			return nil, err
		}
		turnCtx := ctx
		// 已经发出的是重试，不算新的一次发言。
		if _, err := s.repo.FindMessageByIdempotency(ctx, id, in.UserID, turnKey(conversation)); errors.Is(err, domainchat.ErrMessageNotFound) {
			if turnCtx, err = s.ensureTurn(ctx, conversation, in.UserID); err != nil {
				return nil, err
			}
		}
		ready = append(ready, target{conversation, turnCtx})
	}
	out := make([]MessageDTO, 0, len(targets))
	for _, to := range ready {
		conversation := to.conversation
		key := turnKey(conversation)
		dto, err := s.forwardTo(to.ctx, conversation, source, files, domainchat.ForwardInput{
			ConversationID: conversation.ID(), SenderID: in.UserID, Content: content,
			WithSource: in.WithSource, IdempotencyKey: key, Now: s.now(),
		})
		if err != nil {
			return out, err
		}
		out = append(out, dto)
		if comment == "" {
			continue
		}
		note, err := s.SendMessage(ctx, SendMessageInput{
			UserID: in.UserID, ConversationID: conversation.ID(), Type: domainchat.MessageText,
			Content: comment, IdempotencyKey: key + ":note", sameTurn: true,
		})
		if err != nil {
			return out, err
		}
		out = append(out, note)
	}
	return out, nil
}

// forwardSource 读取要转发的消息，返回能在别的会话显示的正文和引用的本站文件。
func (s *Service) forwardSource(ctx context.Context, in ForwardMessageInput) (*domainchat.Message, string, []*domainupload.File, error) {
	conversation, err := s.readableConversation(ctx, in.ConversationID, in.UserID)
	if err != nil {
		return nil, "", nil, err
	}
	source, err := s.repo.FindMessage(ctx, in.ConversationID, in.MessageID)
	if err != nil {
		return nil, "", nil, err
	}
	if !conversation.Shows(source) {
		return nil, "", nil, domainchat.ErrMessageNotFound
	}
	dto, err := s.messageDTO(ctx, source, in.UserID)
	if err != nil {
		return nil, "", nil, err
	}
	if dto.Poll != nil || dto.Card != nil {
		return nil, "", nil, domainshared.BadRequest("投票和卡片不能转发")
	}
	if len(dto.Media) > len(source.MediaIDs()) {
		return nil, "", nil, domainshared.BadRequest("别的站点发来的图片和文件还不能转发")
	}
	videos, err := s.loadVideoRenditions(ctx, []*domainchat.Message{source})
	if err != nil {
		return nil, "", nil, err
	}
	source.CopyVideoRenditions(videos[source.ID()])
	files := make([]*domainupload.File, 0, len(source.MediaIDs()))
	for _, id := range source.MediaIDs() {
		file, err := s.files.FindByID(ctx, id)
		if err != nil {
			return nil, "", nil, err
		}
		files = append(files, file)
	}
	// 目标会话里不一定有被提到的人，提及换成普通文字，也不再提醒。
	return source, humanizeMentionTokens(source.Content(), dto.Mentions), files, nil
}

func (s *Service) forwardTo(ctx context.Context, conversation *domainchat.Conversation, source *domainchat.Message, files []*domainupload.File, in domainchat.ForwardInput) (MessageDTO, error) {
	existing, err := s.repo.FindMessageByIdempotency(ctx, in.ConversationID, in.SenderID, in.IdempotencyKey)
	if err == nil {
		return s.messageDTO(ctx, existing, in.SenderID)
	}
	if !errors.Is(err, domainchat.ErrMessageNotFound) {
		return MessageDTO{}, err
	}
	message, err := source.Forward(in)
	if err != nil {
		return MessageDTO{}, err
	}
	return s.deliverMessage(ctx, conversation, message, files, nil)
}

// CollectMessage 把消息放进自己的收藏，第一次收藏时建好那个会话。
func (s *Service) CollectMessage(ctx context.Context, userID, conversationID, messageID domainshared.ID) (MessageDTO, error) {
	saved, err := s.SavedConversation(ctx, userID)
	if err != nil {
		return MessageDTO{}, err
	}
	if saved.ID().Equal(conversationID) {
		return MessageDTO{}, domainshared.BadRequest("这条已经在收藏里了")
	}
	sent, err := s.ForwardMessage(ctx, ForwardMessageInput{
		UserID: userID, ConversationID: conversationID, MessageID: messageID,
		TargetIDs: []domainshared.ID{saved.ID()}, WithSource: true,
		IdempotencyKey: "collect:" + domainshared.NewID().String(),
	})
	if err != nil {
		return MessageDTO{}, err
	}
	return sent[0], nil
}

// CollectBotPick 把一次推荐里的第 index 样放进自己的收藏，重复收下只留一条。
func (s *Service) CollectBotPick(ctx context.Context, userID, conversationID, messageID domainshared.ID, index int) error {
	if _, err := s.repo.FindByIDForMember(ctx, conversationID, userID); err != nil {
		return err
	}
	message, err := s.repo.FindMessage(ctx, conversationID, messageID)
	if err != nil {
		return err
	}
	var picks *domainchat.BotPicks
	if reply := message.BotReply(); reply != nil && message.DeletedAt() == nil {
		picks = reply.Details().Picks
	}
	if picks == nil || index < 0 || index >= len(picks.Items) {
		return domainshared.NotFound("推荐")
	}
	saved, err := s.SavedConversation(ctx, userID)
	if err != nil {
		return err
	}
	pick := picks.Items[index]
	text := pick.Title
	for _, line := range []string{pick.Note, pick.URL} {
		if line != "" {
			text += "\n" + line
		}
	}
	_, err = s.SendMessage(ctx, SendMessageInput{
		UserID: userID, ConversationID: saved.ID(), Type: domainchat.MessageText,
		Content: text, IdempotencyKey: fmt.Sprintf("pick:%s:%d", messageID, index),
	})
	return err
}

// SavedConversation 返回自己的收藏会话，没有时建一个。
func (s *Service) SavedConversation(ctx context.Context, userID domainshared.ID) (*domainchat.Conversation, error) {
	saved, err := s.repo.FindSaved(ctx, userID)
	if !errors.Is(err, domainchat.ErrConversationNotFound) {
		return saved, err
	}
	now := s.now()
	saved, err = domainchat.NewConversation(domainchat.ConversationSaved, userID, "", now)
	if err != nil {
		return nil, err
	}
	if err := s.repo.SaveConversation(ctx, saved, []*domainchat.Member{mustMember(saved.ID(), userID, domainchat.MemberOwner, now)}); err != nil {
		// 同时收藏两条时，另一个请求可能刚建好。
		if existing, findErr := s.repo.FindSaved(ctx, userID); findErr == nil {
			return existing, nil
		}
		return nil, err
	}
	return saved, nil
}

// SearchMessages 在一个会话的全部历史里找消息。
func (s *Service) SearchMessages(ctx context.Context, userID, conversationID domainshared.ID, text string, kind domainchat.MessageKind, cursorValue string, limit int) (ListResult[MessageDTO], error) {
	if kind != "" && kind != domainchat.MessageKindMedia && kind != domainchat.MessageKindFile {
		return ListResult[MessageDTO]{}, domainshared.BadRequest("非法的消息分类")
	}
	text = strings.TrimSpace(text)
	if len([]rune(text)) > maxSearchTextRunes {
		return ListResult[MessageDTO]{}, domainshared.BadRequest("搜索的字太多")
	}
	if text == "" && kind == "" {
		return ListResult[MessageDTO]{}, domainshared.BadRequest("写上要找的字")
	}
	conversation, err := s.readableConversation(ctx, conversationID, userID)
	if err != nil {
		return ListResult[MessageDTO]{}, err
	}
	cursor, err := decodeMessageCursor(cursorValue)
	if err != nil {
		return ListResult[MessageDTO]{}, err
	}
	limit = clampLimit(limit)
	rows, err := s.repo.SearchMessages(ctx, domainchat.MessageQuery{ConversationID: conversationID, Text: text, Kind: kind, Cursor: cursorFor(conversation, cursor), Limit: limit + 1})
	if err != nil {
		return ListResult[MessageDTO]{}, err
	}
	return s.messagePage(ctx, userID, conversationID, rows, limit)
}

// SetConversationPinned 置顶会话或取消，只影响自己的列表。
func (s *Service) SetConversationPinned(ctx context.Context, userID, conversationID domainshared.ID, pinned bool) error {
	if _, err := s.repo.FindByIDForMember(ctx, conversationID, userID); err != nil {
		return err
	}
	var at *time.Time
	if pinned {
		now := s.now()
		at = &now
	}
	return s.repo.SetMemberPinned(ctx, conversationID, userID, at)
}

// ListPins 列出会话的置顶消息，先发的在前。
func (s *Service) ListPins(ctx context.Context, userID, conversationID domainshared.ID) ([]MessagePinDTO, error) {
	conversation, err := s.readableConversation(ctx, conversationID, userID)
	if err != nil {
		return nil, err
	}
	pins, err := s.repo.ListPins(ctx, conversationID)
	if err != nil {
		return nil, err
	}
	pins = slices.DeleteFunc(pins, func(pin domainchat.MessagePin) bool { return !conversation.Shows(pin.Message) })
	messages := make([]*domainchat.Message, 0, len(pins))
	var people []domainshared.ID
	for _, pin := range pins {
		messages = append(messages, pin.Message)
		if pin.PinnedBy != nil {
			people = append(people, *pin.PinnedBy)
		}
	}
	cache, err := s.preloadMessageBatch(ctx, messages, userID, &conversationID, people)
	if err != nil {
		return nil, err
	}
	out := make([]MessagePinDTO, 0, len(pins))
	for _, pin := range pins {
		message, err := s.hydrateMessageDTO(ctx, cache, pin.Message, nil, userID)
		if err != nil {
			return nil, err
		}
		dto := MessagePinDTO{Message: message, PinnedAt: pin.PinnedAt.Format(time.RFC3339Nano)}
		if pin.PinnedBy != nil {
			if user, err := s.userFromCache(ctx, cache, *pin.PinnedBy); err == nil {
				by := userToDTO(user)
				dto.PinnedBy = &by
			}
		}
		out = append(out, dto)
	}
	return out, nil
}

// PinMessage 置顶一条消息。私聊两个人都能，房间归房主和房管，频道要 canManageChannel。
func (s *Service) PinMessage(ctx context.Context, userID, conversationID, messageID domainshared.ID, canManageChannel bool) error {
	if err := s.requirePinRight(ctx, userID, conversationID, canManageChannel); err != nil {
		return err
	}
	message, err := s.repo.FindMessage(ctx, conversationID, messageID)
	if err != nil {
		return err
	}
	if message.DeletedAt() != nil || message.Type() == domainchat.MessageSystem {
		return domainshared.BadRequest("这条消息不能置顶")
	}
	if err := s.repo.PinMessage(ctx, message, userID, s.now()); err != nil {
		return err
	}
	return s.notifyPinsUpdated(ctx, conversationID)
}

// UnpinMessages 取消置顶；messageIDs 为空时取消全部。
func (s *Service) UnpinMessages(ctx context.Context, userID, conversationID domainshared.ID, messageIDs []domainshared.ID, canManageChannel bool) error {
	if err := s.requirePinRight(ctx, userID, conversationID, canManageChannel); err != nil {
		return err
	}
	if err := s.repo.UnpinMessages(ctx, conversationID, messageIDs); err != nil {
		return err
	}
	return s.notifyPinsUpdated(ctx, conversationID)
}

func (s *Service) requirePinRight(ctx context.Context, userID, conversationID domainshared.ID, canManageChannel bool) error {
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, userID)
	if err != nil {
		return err
	}
	if conversation.IsArchived() {
		return domainchat.ErrChannelArchived
	}
	if !conversation.Kind().IsGroup() {
		return nil
	}
	return s.requireGroupManager(ctx, userID, conversationID, canManageChannel && conversation.Kind() == domainchat.ConversationChannel, "房主和房管才能置顶")
}

// requireGroupManager 要求是房主或房管；canManage 为真时直接放行，denied 是拒绝时的说明。
func (s *Service) requireGroupManager(ctx context.Context, userID, conversationID domainshared.ID, canManage bool, denied string) error {
	if canManage {
		return nil
	}
	member, err := s.repo.FindMember(ctx, conversationID, userID)
	if err != nil {
		return err
	}
	if !member.Role().IsAdmin() {
		return domainshared.Forbidden(denied)
	}
	return nil
}

// requireCanPost 要求会话没有归档、本人没被禁言、房间没有因跨站归档而只读。
func (s *Service) requireCanPost(ctx context.Context, conversation *domainchat.Conversation, userID domainshared.ID) error {
	if conversation.IsArchived() {
		return domainchat.ErrChannelArchived
	}
	if err := s.ensureMaySpeak(ctx, conversation, userID); err != nil {
		return err
	}
	return s.requireWritableFederationRoom(ctx, conversation.ID())
}

func (s *Service) notifyPinsUpdated(ctx context.Context, conversationID domainshared.ID) error {
	return s.broadcast(ctx, conversationID, domainchat.EventPinsUpdated, map[string]any{"conversation_id": conversationID.String()})
}

// broadcast 给会话的全部成员追加一条事件并推送。
func (s *Service) broadcast(ctx context.Context, conversationID domainshared.ID, event domainchat.ChatEventType, payload map[string]any) error {
	members, err := s.repo.ListMembers(ctx, conversationID, false)
	if err != nil {
		return err
	}
	events, err := s.repo.SaveEvent(ctx, memberIDs(members), event, payload)
	if err != nil {
		return err
	}
	s.notifyEvents(ctx, events)
	return nil
}
