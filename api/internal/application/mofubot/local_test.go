package mofubot

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	domain "violet-api/internal/domain/mofubot"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

func TestLocalRoomFunctions(t *testing.T) {
	s, site, bot := setup(t)
	site.responses["GET /settings"] = Response{Status: 200, Body: []byte(`{"data":{"site_name":"小站","site_url":"https://site.example"}}`)}
	rooms, chat, client, flush := roomSetup(t)
	s.WithRooms(rooms)
	for name, f := range map[string]domain.Function{
		"kick":   {Title: "移除会话成员", Method: "DELETE", Path: "/chat/conversations/{conversationId}/members/{userId}", PathParams: []string{"conversationId", "userId"}, Access: domain.AccessDanger},
		"leave":  {Title: "离开会话", Method: "DELETE", Path: "/chat/conversations/{conversationId}/members/me", PathParams: []string{"conversationId"}, Access: domain.AccessDanger},
		"rename": {Title: "修改房间名称", Method: "PATCH", Path: "/chat/conversations/{conversationId}", PathParams: []string{"conversationId"}, HasBody: true, Access: domain.AccessConfirm},
		"redact": {Title: "删除违规消息", Method: "DELETE", Path: "/chat/conversations/{conversationId}/messages/{messageId}", PathParams: []string{"conversationId", "messageId"}, Access: domain.AccessDanger},
	} {
		f.Name = name
		s.functions[name] = f
	}
	alice, admin, bob := chat.users[0], roomUser(t, "owner", "站长", false), roomUser(t, "bob", "发广告的", false)
	editor := roomUser(t, "editor", "编辑", false)
	chat.users = append(chat.users, admin, bob, editor, roomUser(t, "twin1", "同名", false), roomUser(t, "twin2", "同名", false))
	chat.kind, chat.owner = domainchat.ConversationRoom, admin.GetID()
	room := domainchat.ReconstructConversation(shared.NewID(), chat.owner, chat.kind, "永无止境", nil, time.Now(), time.Now())

	offered := func(from *domainuser.User) (names []string) {
		rooms.MessageSaved(room, appchat.MessageDTO{ID: shared.NewID().String(), Sender: appchat.UserDTO{ID: from.GetID().String(), DisplayName: "某人"}, Type: "text", Content: "帮个忙", CreatedAt: time.Now().Format(time.RFC3339Nano)}, []shared.ID{chat.bot.UserID()}, false)
		flush()
		for _, f := range client.chat[len(client.chat)-1].Functions {
			names = append(names, f.Name)
			assert.Equal(t, "confirm", f.Risk)
			assert.True(t, json.Valid(f.Parameters))
		}
		return names
	}
	assert.Equal(t, []string{localRemove, localRename, localLeave}, offered(alice))
	assert.Equal(t, []string{localRemove, localRename, localRedact, localLeave}, offered(admin), "只有管理员能撤回消息")

	assert.NotContains(t, offered(editor), localRedact, "能进后台但不能管理聊天")

	message := func(from *domainuser.User, text string) *domainchat.Message {
		return domainchat.ReconstructMessage(shared.NewID(), room.ID(), from.GetID(), domainchat.MessageText, text, nil, nil, nil, "k", nil, nil, nil, nil, nil, time.Now(), time.Now())
	}
	use := func(from *domainuser.User, function, args string) Result {
		chat.said = message(from, "x")
		return s.Execute(t.Context(), Call{ID: "call_1", Function: function, Arguments: json.RawMessage(args), Asker: &Asker{RoomID: room.ID().String(), MessageID: chat.said.ID().String()}, ExpiresAt: time.Now().Add(time.Minute)})
	}
	chat.older = message(bob, "加群领红包")
	base := "/chat/conversations/" + room.ID().String()
	place := Detail{Label: "聊天室", Value: "永无止境"}
	for _, c := range []struct {
		from                       *domainuser.User
		function, args, title, req string
		details                    []Detail
	}{
		{admin, localRemove, `{"member":"@发广告的"}`, "移出成员", "DELETE " + base + "/members/" + bob.GetID().String(), []Detail{place, {Label: "成员", Value: "发广告的"}}},
		{alice, localRemove, `{"member":"alice"}`, "移出成员", "DELETE " + base + "/members/me", []Detail{place, {Label: "成员", Value: "小爱"}}},
		{alice, localLeave, `{}`, "退出聊天室", "DELETE " + base + "/members/me", []Detail{place}},
		{admin, localRename, `{"title":" 新家 "}`, "修改群名", "PATCH " + base, []Detail{place, {Label: "改成", Value: "新家"}}},
		{admin, localRedact, `{"message":"` + chat.older.ID().String() + `"}`, "撤回消息", "DELETE " + base + "/messages/" + chat.older.ID().String(), []Detail{place, {Label: "发送者", Value: "发广告的"}, {Label: "内容", Value: "加群领红包"}}},
	} {
		r := use(c.from, c.function, c.args)
		require.Equal(t, "confirmation_required", r.Status, "%s %+v", c.function, r.Error)
		userID := c.from.GetID().String()
		pending, err := s.Pending(t.Context(), r.Confirmation.ID, userID, "s", "", "")
		require.NoError(t, err)
		assert.Equal(t, c.title, pending.Title)
		assert.Equal(t, c.details, pending.Details, "卡片上写名字，不写编号")
		_, ok, err := s.Decide(t.Context(), r.Confirmation.ID, true, userID, "s", "", "")
		require.NoError(t, err)
		require.True(t, ok)
		<-bot.finished
		last := site.requests[len(site.requests)-1]
		assert.Equal(t, c.req, last.Method+" "+last.Path)
	}

	sent := len(chat.sent)
	for name, r := range map[string]Result{
		"群主移出自己":  use(admin, localRemove, `{"member":"站长"}`),
		"不是群主":    use(alice, localRemove, `{"member":"bob"}`),
		"没有这个人":   use(admin, localRemove, `{"member":"路人"}`),
		"重名":      use(admin, localRemove, `{"member":"同名"}`),
		"不是群主改名":  use(alice, localRename, `{"title":"x"}`),
		"没有新名字":   use(admin, localRename, `{}`),
		"不是管理员撤回": use(alice, localRedact, `{"message":"`+chat.older.ID().String()+`"}`),
		"只能进后台":   use(editor, localRedact, `{"message":"`+chat.older.ID().String()+`"}`),
		"没有这条消息":  use(admin, localRedact, `{"message":"`+shared.NewID().String()+`"}`),
		"参数不是对象":  use(admin, localRemove, `[]`),
		"对方已经不在群里": func() Result {
			chat.member = false
			defer func() { chat.member = true }()
			return use(admin, localLeave, `{}`)
		}(),
	} {
		assert.Equal(t, "error", r.Status, name)
	}
	chat.kind = domainchat.ConversationChannel
	assert.Equal(t, "forbidden", use(admin, localRemove, `{"member":"bob"}`).Error.Code, "频道由站长在后台管理")
	assert.Len(t, chat.sent, sent, "没有资格时不发卡片")
}
