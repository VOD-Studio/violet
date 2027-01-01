package mofubot

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

type stubReactionChat struct {
	added   []appchat.AddMessageReactionInput
	removed []appchat.RemoveMessageReactionInput
}

func (s *stubReactionChat) SendBotMessage(context.Context, appchat.SendMessageInput) (appchat.MessageDTO, error) {
	return appchat.MessageDTO{}, nil
}
func (s *stubReactionChat) SetTyping(context.Context, appchat.SetTypingInput) error { return nil }
func (s *stubReactionChat) SetBotQueue(context.Context, shared.ID, shared.ID, []shared.ID) error {
	return nil
}

func (s *stubReactionChat) SaveBotReply(context.Context, appchat.BotReplyInput) error {
	return nil
}
func (s *stubReactionChat) AddMessageReaction(_ context.Context, in appchat.AddMessageReactionInput) error {
	s.added = append(s.added, in)
	return nil
}
func (s *stubReactionChat) RemoveMessageReaction(_ context.Context, in appchat.RemoveMessageReactionInput) error {
	s.removed = append(s.removed, in)
	return nil
}

type stubReactionClient struct {
	Client
	reported []ChatReactionEvent
}

func (s *stubReactionClient) ReportChatReaction(_ context.Context, ev ChatReactionEvent) error {
	s.reported = append(s.reported, ev)
	return nil
}

type stubReactionAccounts struct {
	bot *domainchat.Bot
}

func (s stubReactionAccounts) FindByUserID(context.Context, shared.ID) (*domainchat.Bot, error) {
	return s.bot, nil
}
func (s stubReactionAccounts) GetBot(context.Context, shared.ID) (appchat.BotDTO, error) {
	return appchat.BotDTO{}, nil
}
func (s stubReactionAccounts) CreateBot(context.Context, appchat.CreateBotInput) (appchat.BotDTO, error) {
	return appchat.BotDTO{}, nil
}
func (s stubReactionAccounts) UpdateBot(context.Context, appchat.UpdateBotInput) (appchat.BotDTO, error) {
	return appchat.BotDTO{}, nil
}

type stubReactionUsers struct {
	users map[shared.ID]*domainuser.User
}

func (s stubReactionUsers) FindByUsername(_ context.Context, name domainuser.Username) (*domainuser.User, error) {
	for _, u := range s.users {
		if u.Username() == name {
			return u, nil
		}
	}
	return nil, shared.NotFound("用户")
}

func (s stubReactionUsers) FindByIDs(_ context.Context, ids []shared.ID) ([]*domainuser.User, error) {
	var out []*domainuser.User
	for _, id := range ids {
		if u, ok := s.users[id]; ok {
			out = append(out, u)
		}
	}
	return out, nil
}

func TestRoomsSendAndReportReactions(t *testing.T) {
	botUser := roomUser(t, "mofu", "Mofu", true)
	actorUser := roomUser(t, "ahe", "阿禾", false)
	botUserID := botUser.GetID()
	actorID := actorUser.GetID()
	convID := shared.NewID()
	msgID := shared.NewID()

	bot := domainchat.ReconstructBot(shared.NewID(), botUserID, "Mofu", "", nil, true, true, false, time.Now(), time.Now())
	chatStub := &stubReactionChat{}
	clientStub := &stubReactionClient{}
	rooms := NewRooms(clientStub, "mofu", RoomPorts{
		Accounts: stubReactionAccounts{bot: bot},
		Users:    stubReactionUsers{users: map[shared.ID]*domainuser.User{botUserID: botUser, actorID: actorUser}},
		Chat:     chatStub,
	})
	rooms.SetReactionCatalog([]ReactionEntry{
		{EmojiID: 24, Label: "👍", Name: "赞", Token: "[赞]", TextContent: "👍"},
	})

	require.NoError(t, rooms.sendReaction(t.Context(), bot, convID, Reaction{MessageID: msgID.String(), Emoji: "👍"}))
	require.Len(t, chatStub.added, 1)
	require.Equal(t, int32(24), chatStub.added[0].EmojiID)
	require.Equal(t, botUserID, chatStub.added[0].UserID)

	require.NoError(t, rooms.sendReaction(t.Context(), bot, convID, Reaction{MessageID: msgID.String(), Emoji: "[赞]", Remove: true}))
	require.Len(t, chatStub.removed, 1)
	require.Equal(t, int32(24), chatStub.removed[0].EmojiID)

	// 群友给 Mofu 的消息点表情 -> 静默上报。
	require.NoError(t, rooms.reportReactionEvent(t.Context(), appchat.MessageReactionEvent{
		EventID:          "ev_1",
		ConversationID:   convID,
		ConversationName: "永无止境",
		MessageID:        msgID,
		MessageSenderID:  botUserID,
		MessageText:      "晚安",
		EmojiID:          24,
		ActorUserID:      actorID,
		OccurredAt:       time.Now().UTC(),
	}))
	require.Len(t, clientStub.reported, 1)
	require.Equal(t, "👍", clientStub.reported[0].Emoji)
	require.Equal(t, "阿禾", clientStub.reported[0].ActorName)

	// 给别人消息点表情 -> 不上报给 MofuBot。
	require.NoError(t, rooms.reportReactionEvent(t.Context(), appchat.MessageReactionEvent{
		EventID:         "ev_2",
		ConversationID:  convID,
		MessageID:       msgID,
		MessageSenderID: actorID,
		EmojiID:         24,
		ActorUserID:     shared.NewID(),
	}))
	require.Len(t, clientStub.reported, 1)
}
