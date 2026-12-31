package mofubot

import (
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	domain "violet-api/internal/domain/mofubot"
	"violet-api/internal/domain/shared"
)

func TestPublishAsOwnAccount(t *testing.T) {
	rooms, site, bot, _ := roomSetup(t)
	catalog := []domain.Function{{Name: PublishTweet, Access: domain.AccessOwn}, {Name: PublishPost, Access: domain.AccessOwn}}
	service := NewService(Config{Secret: []byte("secret")}, bot, nil, nil, catalog).WithRooms(rooms)
	call := func(function string, own bool, args map[string]any, images ...string) Result {
		raw, _ := json.Marshal(args)
		for i, image := range images {
			images[i] = "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte(image))
		}
		return service.Execute(t.Context(), Call{ID: "call_1", Function: function, Arguments: raw, Own: own, Images: images, ExpiresAt: time.Now().Add(time.Minute)})
	}
	account := site.bot.UserID().String()

	assert.Equal(t, "invalid_call", call(PublishTweet, false, map[string]any{"content": "嗨"}).Error.Code, "用户的调用不能借用 MofuBot 的账号")
	assert.Equal(t, "invalid_arguments", call(PublishTweet, true, map[string]any{"content": strings.Repeat("长", 12501)}).Error.Code)
	require.Empty(t, site.published)

	result := call(PublishTweet, true, map[string]any{"content": " 今天下雨 "}, "a", "b")
	require.Equal(t, "ok", result.Status)
	assert.JSONEq(t, `{"id":"t1","url":"/tweets/t1"}`, string(result.Content))
	require.Len(t, site.published, 1)
	assert.Equal(t, account, site.published[0].AuthorID)
	assert.Equal(t, "今天下雨", site.published[0].Content)
	assert.Equal(t, []string{"/uploads/tweet-a", "/uploads/tweet-b"}, site.published[0].Images)
	assert.NoError(t, uuid.Validate(site.published[0].ClientRequestID))

	post := map[string]any{"title": "你好", "content": "正文"}
	result = call(PublishPost, true, post, "a", "b")
	require.Equal(t, "ok", result.Status)
	assert.JSONEq(t, `{"id":"p1","url":"/blog/hello"}`, string(result.Content))
	assert.Equal(t, []string{"p1"}, site.live)
	assert.Equal(t, "/uploads/post-a", site.posts["p1"].CoverImage)
	assert.Equal(t, "正文\n\n![配图](/uploads/post-b)", site.posts["p1"].ContentMD)

	site.failLive = shared.BadRequest("暂时不能发布")
	result = call(PublishPost, true, post)
	assert.Equal(t, "暂时不能发布", result.Error.Message)
	assert.Empty(t, site.posts, "没有发布成功的文章不留草稿")

	site.bot.Disable(time.Now())
	assert.Equal(t, "account_disabled", call(PublishTweet, true, map[string]any{"content": "嗨"}).Error.Code)
	assert.Len(t, site.published, 1)
}

func TestRoomsSendCards(t *testing.T) {
	rooms, site, _, _ := roomSetup(t)
	room, tweet := uuid.NewString(), uuid.NewString()
	require.NoError(t, rooms.send(t.Context(), Outgoing{ID: "out_1", RoomID: room, Card: &Card{Type: "song", ID: "186016"}}))
	require.NoError(t, rooms.send(t.Context(), Outgoing{ID: "out_2", RoomID: room, Card: &Card{Type: "tweet", ID: tweet}}))
	require.Error(t, rooms.send(t.Context(), Outgoing{ID: "out_3", RoomID: room, Card: &Card{Type: "video", ID: "1"}}))
	require.Len(t, site.sent, 2)
	assert.Equal(t, domainchat.MessageMusicShare, site.sent[0].Type)
	assert.Equal(t, "186016", site.sent[0].MusicTrackID)
	assert.Equal(t, domainchat.MessageTweetShare, site.sent[1].Type)
	assert.Equal(t, tweet, site.sent[1].SharedTweetID.String())
}

func TestRoomsMarkAdmins(t *testing.T) {
	rooms, site, bot, flush := roomSetup(t)
	site.users = append(site.users, roomUser(t, "owner", "站长", false))
	room := channel(t) // 只有同一个聊天室里的消息才保证先后
	for _, u := range []int{0, len(site.users) - 1} {
		id := site.users[u].GetID().String()
		rooms.MessageSaved(room, appchat.MessageDTO{ID: id, Type: "text", Content: "嗨", Sender: appchat.UserDTO{ID: id}, CreatedAt: time.Now().Format(time.RFC3339Nano)}, nil, false)
	}
	flush()
	require.Len(t, bot.chat, 2)
	assert.False(t, bot.chat[0].Message.Sender.Admin)
	assert.True(t, bot.chat[1].Message.Sender.Admin)
}
