package chat

import (
	"context"
	"errors"
	"slices"
	"strings"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
)

// maxPollVoters 每个选项带回几个投票的人，供界面放头像。
const maxPollVoters = 3

// PollDTO 消息里的投票。跨站房间的由持有站点计票，本站的由本站计票。
type PollDTO struct {
	FederationPoll
	// Mine 当前用户选中的选项，没投时为空数组；跨站房间里查不到，省略。
	Mine []string `json:"mine,omitzero"`
	// Voters 各选项最近投票的几个人，键为选项 ID；跨站房间里查不到，省略。
	Voters map[string][]UserDTO `json:"voters,omitempty"`
}

// CreatePollInput 发起投票的参数。
type CreatePollInput struct {
	UserID         domainshared.ID
	ConversationID domainshared.ID
	Question       string
	Options        []string
	MultiSelect    bool
	IdempotencyKey string
}

// WithFederationActions 注入跨站操作的提交，跨站房间的投票由它交给持有站点。
func (s *Service) WithFederationActions(submit func(context.Context, uuid.UUID, uuid.UUID, FederationRichAction) ([]domainchat.Event, error)) {
	s.federationAction = submit
}

// messagePoll 读取消息里的投票；不是投票时返回 nil。
func (s *Service) messagePoll(ctx context.Context, message *domainchat.Message, viewerID domainshared.ID) (*PollDTO, error) {
	// 投票消息的正文都写成固定开头的文字，普通消息不必多查一次。
	if !strings.HasPrefix(message.Content(), "[投票") && !strings.HasPrefix(message.Content(), "［投票") {
		return nil, nil
	}
	poll, err := s.repo.FindPoll(ctx, message.ID())
	if err != nil {
		return nil, err
	}
	if poll != nil {
		return s.pollDTO(ctx, poll, viewerID)
	}
	if s.federationPoll == nil {
		return nil, nil
	}
	remote, err := s.federationPoll(ctx, message.ConversationID().UUID(), message.ID().UUID())
	if err != nil || remote == nil {
		return nil, err
	}
	return &PollDTO{FederationPoll: *remote}, nil
}

func (s *Service) pollDTO(ctx context.Context, poll *domainchat.Poll, viewerID domainshared.ID) (*PollDTO, error) {
	dto := &PollDTO{FederationPoll: FederationPoll{
		PollCreateContent: v1.PollCreateContent{Question: poll.Question, MultiSelect: poll.MultiSelect},
		TotalVoters:       int64(len(poll.Votes)), Closed: poll.ClosedAt != nil, EndedAt: poll.ClosedAt, Ready: true,
	}, Mine: []string{}}
	count := make(map[string]int64, len(poll.Options))
	voters := make(map[string][]domainshared.ID, len(poll.Options))
	var people []domainshared.ID
	for _, vote := range slices.Backward(poll.Votes) {
		if vote.UserID.Equal(viewerID) {
			dto.Mine = vote.OptionIDs
		}
		for _, id := range vote.OptionIDs {
			count[id]++
			if len(voters[id]) < maxPollVoters {
				voters[id] = append(voters[id], vote.UserID)
				people = append(people, vote.UserID)
			}
		}
	}
	for _, option := range poll.Options {
		dto.Options = append(dto.Options, v1.PollOption{ID: option.ID, Text: option.Text})
		dto.Tally = append(dto.Tally, v1.PollOptionTally{OptionID: option.ID, Votes: count[option.ID]})
	}
	if len(people) == 0 {
		return dto, nil
	}
	users, err := s.users.FindByIDs(ctx, uniqueIDs(people))
	if err != nil {
		return nil, err
	}
	byID := make(map[string]UserDTO, len(users))
	for _, user := range users {
		byID[user.GetID().String()] = userToDTO(user)
	}
	dto.Voters = make(map[string][]UserDTO, len(voters))
	for option, ids := range voters {
		for _, id := range ids {
			if user, ok := byID[id.String()]; ok {
				dto.Voters[option] = append(dto.Voters[option], user)
			}
		}
	}
	return dto, nil
}

// CreatePoll 在房间或频道里发起投票。跨站房间交给持有站点。
func (s *Service) CreatePoll(ctx context.Context, in CreatePollInput) (MessageDTO, error) {
	poll, err := domainchat.NewPoll(in.Question, in.Options, in.MultiSelect)
	if err != nil {
		return MessageDTO{}, err
	}
	conversation, err := s.repo.FindByIDForMember(ctx, in.ConversationID, in.UserID)
	if err != nil {
		return MessageDTO{}, err
	}
	if !conversation.Kind().IsGroup() {
		return MessageDTO{}, domainshared.BadRequest("只有房间和频道能发起投票")
	}
	if err := s.requireCanPost(ctx, conversation, in.UserID); err != nil {
		return MessageDTO{}, err
	}
	federated, err := s.isFederatedRoom(ctx, in.ConversationID)
	if err != nil {
		return MessageDTO{}, err
	}
	key := in.IdempotencyKey
	if federated {
		txn, err := uuid.Parse(key)
		if err != nil {
			return MessageDTO{}, domainshared.BadRequest("幂等键无效")
		}
		// 跨站操作的消息以自己的 ID 作幂等键。
		key = FederationActionID(in.ConversationID.UUID(), in.UserID.UUID(), txn).String()
	}
	existing, err := s.repo.FindMessageByIdempotency(ctx, in.ConversationID, in.UserID, key)
	if err == nil {
		return s.messageDTO(ctx, existing, in.UserID)
	}
	if !errors.Is(err, domainchat.ErrMessageNotFound) {
		return MessageDTO{}, err
	}
	if ctx, err = s.ensureTurn(ctx, conversation, in.UserID); err != nil {
		return MessageDTO{}, err
	}
	if federated {
		events, err := s.federationAction(ctx, in.ConversationID.UUID(), in.UserID.UUID(), FederationRichAction{
			Kind: "poll", TxnID: in.IdempotencyKey, Question: in.Question, Options: in.Options, MultiSelect: in.MultiSelect,
		})
		if err != nil {
			return MessageDTO{}, err
		}
		s.PublishFederatedEvents(ctx, events)
		message, err := s.repo.FindMessageByIdempotency(ctx, in.ConversationID, in.UserID, key)
		if err != nil {
			return MessageDTO{}, err
		}
		return s.messageDTO(ctx, message, in.UserID)
	}
	message, err := domainchat.NewPollMessage(in.ConversationID, in.UserID, poll, in.IdempotencyKey, s.now())
	if err != nil {
		return MessageDTO{}, err
	}
	return s.deliverMessage(ctx, conversation, message, nil, nil)
}

// VotePoll 记下自己的选择，换掉之前的；optionIDs 为空时收回。
func (s *Service) VotePoll(ctx context.Context, userID, conversationID, messageID domainshared.ID, optionIDs []string) error {
	poll, _, err := s.findPollForMember(ctx, userID, conversationID, messageID)
	if err != nil {
		return err
	}
	if poll == nil {
		return s.submitPollAction(ctx, userID, conversationID, FederationRichAction{Kind: "vote", TargetID: messageID.String(), OptionIDs: optionIDs})
	}
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, userID)
	if err != nil {
		return err
	}
	if err := s.ensureMaySpeak(ctx, conversation, userID); err != nil {
		return err
	}
	if err := poll.CheckChoice(optionIDs); err != nil {
		return err
	}
	if err := s.repo.SavePollVote(ctx, messageID, userID, optionIDs, s.now()); err != nil {
		return err
	}
	return s.notifyMessageUpdated(ctx, conversationID, messageID)
}

// ClosePoll 结束投票。发起人、房主、房管能结束，频道管理员能结束频道里的。
func (s *Service) ClosePoll(ctx context.Context, userID, conversationID, messageID domainshared.ID, canManageChannel bool) error {
	poll, message, err := s.findPollForMember(ctx, userID, conversationID, messageID)
	if err != nil {
		return err
	}
	if poll == nil {
		return s.submitPollAction(ctx, userID, conversationID, FederationRichAction{Kind: "close", TargetID: messageID.String()})
	}
	if !message.SenderID().Equal(userID) {
		if err := s.requireGroupManager(ctx, userID, conversationID, canManageChannel, "发起人、房主和房管才能结束投票"); err != nil {
			return err
		}
	}
	if err := s.repo.ClosePoll(ctx, messageID, s.now()); err != nil {
		return err
	}
	return s.notifyMessageUpdated(ctx, conversationID, messageID)
}

// findPollForMember 读取会话里的投票消息；投票为 nil 表示由持有站点计票。
func (s *Service) findPollForMember(ctx context.Context, userID, conversationID, messageID domainshared.ID) (*domainchat.Poll, *domainchat.Message, error) {
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, userID)
	if err != nil {
		return nil, nil, err
	}
	if conversation.IsArchived() {
		return nil, nil, domainchat.ErrChannelArchived
	}
	message, err := s.repo.FindMessage(ctx, conversationID, messageID)
	if err != nil {
		return nil, nil, err
	}
	if message.DeletedAt() != nil {
		return nil, nil, domainchat.ErrMessageNotFound
	}
	poll, err := s.repo.FindPoll(ctx, messageID)
	return poll, message, err
}

func (s *Service) submitPollAction(ctx context.Context, userID, conversationID domainshared.ID, action FederationRichAction) error {
	if s.federationAction == nil {
		return domainshared.BadRequest("这条消息不是投票")
	}
	action.TxnID = uuid.NewString()
	events, err := s.federationAction(ctx, conversationID.UUID(), userID.UUID(), action)
	if err != nil {
		return err
	}
	s.PublishFederatedEvents(ctx, events)
	return nil
}

func (s *Service) isFederatedRoom(ctx context.Context, conversationID domainshared.ID) (bool, error) {
	if s.federationRoom == nil || s.federationAction == nil {
		return false, nil
	}
	room, err := s.federationRoom(ctx, conversationID.UUID())
	return room.Federated, err
}

func (s *Service) notifyMessageUpdated(ctx context.Context, conversationID, messageID domainshared.ID) error {
	return s.broadcast(ctx, conversationID, domainchat.EventMessageUpdated, map[string]any{
		"conversation_id": conversationID.String(), "message_id": messageID.String(),
	})
}
