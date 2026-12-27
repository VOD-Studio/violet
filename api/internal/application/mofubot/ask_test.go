package mofubot

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	domain "violet-api/internal/domain/mofubot"
	"violet-api/internal/domain/shared"
)

func TestAskConfirmsWithTheSender(t *testing.T) {
	s, site, bot := setup(t)
	site.responses["GET /settings"] = Response{Status: 200, Body: []byte(`{"data":{"site_name":"小站","site_url":"https://site.example/"}}`)}
	rooms, chat, _, _ := roomSetup(t)
	s.WithRooms(rooms)
	s.functions["ban"] = domain.Function{Name: "ban", Title: "封禁", Access: domain.AccessConfirm, Admin: true, Method: "POST", Path: "/ban"}
	s.functions["my_rooms"] = domain.Function{Name: "my_rooms", Title: "会话列表", Access: domain.AccessConfirm, Method: "GET", Path: "/chat/conversations"}
	s.functions["raw_kick"] = domain.Function{Name: "raw_kick", Title: "移除会话成员", Access: domain.AccessDanger, Method: "DELETE", Path: "/chat/conversations/{conversationId}/members/{userId}", PathParams: []string{"conversationId", "userId"}}
	s.functions["save_note"] = domain.Function{Name: "save_note", Title: "记笔记", Access: domain.AccessWrite, Method: "POST", Path: "/me/notes", HasBody: true}
	site.responses["POST /me/notes"] = Response{Status: 200, Body: []byte(`{"data":{"text":"秘密"}}`)}
	ctx := t.Context()
	room, alice := shared.NewID(), chat.users[0]
	say := func(sender shared.ID, at time.Time) *Asker {
		id := shared.NewID()
		chat.said = domainchat.ReconstructMessage(id, room, sender, domainchat.MessageText, "删掉第 7 篇", nil, nil, nil, "k", nil, nil, nil, nil, nil, at, at)
		return &Asker{RoomID: room.String(), MessageID: id.String()}
	}
	ask := func(function, args string, asker *Asker) Result {
		c := call(function, args, "")
		c.Asker = asker
		return s.Execute(ctx, c)
	}

	r := ask("delete_post", `{"id":"7"}`, say(alice.GetID(), time.Now()))
	require.Equal(t, "confirmation_required", r.Status)
	for _, req := range site.requests {
		require.Equal(t, "/settings", req.Path, "本人同意之前不读取也不执行")
	}
	require.Len(t, chat.sent, 1)
	assert.Equal(t, chat.said.ID(), chat.sent[0].ReplyToID)
	assert.Equal(t, "需要你确认：删除文章\nhttps://site.example/chat/confirm/"+r.Confirmation.ID, chat.sent[0].Content)

	userID := alice.GetID().String()
	_, err := s.Pending(ctx, r.Confirmation.ID, "someone", "s", "", "")
	require.True(t, shared.IsDomainError(err, shared.CodeForbidden))
	pending, err := s.Pending(ctx, r.Confirmation.ID, userID, "alice-session", "", "")
	require.NoError(t, err)
	assert.Equal(t, []Detail{{Label: "对象", Value: "文章：旧文"}, {Label: "编号", Value: "7"}}, pending.Details)
	assert.True(t, pending.Danger)

	result, ok, err := s.Decide(ctx, r.Confirmation.ID, true, userID, "alice-session", "", "")
	require.NoError(t, err)
	require.True(t, ok)
	assert.Equal(t, "ok", result.Status)
	assert.Equal(t, "alice-session", site.requests[len(site.requests)-1].SessionID)
	assert.NotEmpty(t, result.Content, "本人能看到结果")
	assert.Equal(t, *result, <-bot.finished, "公开内容的结果可以在聊天室里说")
	_, err = s.Pending(ctx, r.Confirmation.ID, userID, "alice-session", "", "")
	require.True(t, shared.IsDomainError(err, shared.CodeNotFound))

	r = ask("save_note", `{}`, say(alice.GetID(), time.Now()))
	result, _, err = s.Decide(ctx, r.Confirmation.ID, true, userID, "alice-session", "", "")
	require.NoError(t, err)
	assert.NotEmpty(t, result.Content)
	assert.Equal(t, Result{Status: "ok"}, <-bot.finished, "个人内容只说办好了")
	r = ask("save_note", `{}`, say(alice.GetID(), time.Now()))
	_, _, err = s.Decide(ctx, r.Confirmation.ID, false, userID, "alice-session", "", "")
	require.NoError(t, err)
	assert.Equal(t, "rejected", (<-bot.finished).Status)

	fresh := func() *Asker { return say(alice.GetID(), time.Now()) }
	for name, refused := range map[string]Result{
		"读取私人数据":  ask("me", `{}`, fresh()),
		"公开查询":    ask("get_post", `{"id":"7"}`, fresh()),
		"要确认的查询":  ask("my_rooms", `{}`, fresh()),
		"管理功能":    ask("ban", `{}`, fresh()),
		"参数不完整":   ask("delete_post", `{}`, fresh()),
		"机器人自己的话": ask("delete_post", `{"id":"7"}`, say(chat.bot.UserID(), time.Now())),
		"不存在的用户":  ask("delete_post", `{"id":"7"}`, say(shared.NewID(), time.Now())),
		"很久以前的话":  ask("delete_post", `{"id":"7"}`, say(alice.GetID(), time.Now().Add(-time.Hour))),
		"编造的消息":   ask("delete_post", `{"id":"7"}`, &Asker{RoomID: room.String(), MessageID: shared.NewID().String()}),
		"评论区":     ask("delete_post", `{"id":"7"}`, &Asker{RoomID: "tweet:1", MessageID: shared.NewID().String()}),
	} {
		assert.Equal(t, "error", refused.Status, name)
	}
	rawKick := ask("raw_kick", `{}`, fresh())
	assert.Equal(t, "error", rawKick.Status)
	require.NotNil(t, rawKick.Error)
	assert.Equal(t, "forbidden", rawKick.Error.Code, "聊天室里不得直接调用带会话编号的原始会话管理接口")
	chat.member = false
	assert.Equal(t, "forbidden", ask("delete_post", `{"id":"7"}`, fresh()).Error.Code)
	assert.Len(t, chat.sent, 3, "被拒绝时不发出确认卡片")
}

func TestConfirmationLinkIsNotForwarded(t *testing.T) {
	rooms, site, bot, flush := roomSetup(t)
	rooms.MessageSaved(channel(t), appchat.MessageDTO{
		ID: "m", Sender: appchat.UserDTO{ID: site.bot.UserID().String(), IsBot: true}, Type: "text",
		Content: "需要你确认：删除文章\nhttps://site.example/chat/confirm/abc", CreatedAt: time.Now().Format(time.RFC3339Nano),
	}, nil, false)
	flush()
	require.Len(t, bot.chat, 1)
	assert.Equal(t, "（已发出确认卡片：删除文章）", strings.TrimSpace(bot.chat[0].Message.Text))
}
