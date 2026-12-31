package mofubot

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	appdiary "violet-api/internal/application/diary"
	appseries "violet-api/internal/application/series"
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

type fakeRoomSeries struct {
	items     map[string]appseries.SeriesAdminDTO
	attached  map[string][]string
	attachErr error
	pages     [][]appseries.SeriesAdminDTO
	total     int64
}

func newFakeRoomSeries() *fakeRoomSeries {
	return &fakeRoomSeries{
		items:    map[string]appseries.SeriesAdminDTO{},
		attached: map[string][]string{},
	}
}

func (f *fakeRoomSeries) ListAdmin(_ context.Context, page, _ int) ([]appseries.SeriesAdminDTO, int64, error) {
	if len(f.pages) > 0 {
		if page < 1 || page > len(f.pages) {
			return nil, f.total, nil
		}
		return f.pages[page-1], f.total, nil
	}
	out := make([]appseries.SeriesAdminDTO, 0, len(f.items))
	for _, it := range f.items {
		out = append(out, it)
	}
	return out, int64(len(out)), nil
}

func (f *fakeRoomSeries) Create(_ context.Context, in appseries.CreateInput) (appseries.SeriesAdminDTO, error) {
	for _, it := range f.items {
		if it.Slug == in.Slug {
			return appseries.SeriesAdminDTO{}, appseries.ErrSlugTaken
		}
	}
	id := "s-" + in.Slug
	dto := appseries.SeriesAdminDTO{
		SeriesDTO: appseries.SeriesDTO{
			ID:          id,
			Slug:        in.Slug,
			Title:       in.Title,
			Description: in.Description,
			CoverImage:  in.CoverImage,
		},
		AuthorID: in.UserID,
		Status:   "draft",
	}
	f.items[id] = dto
	return dto, nil
}

func (f *fakeRoomSeries) Update(_ context.Context, id string, in appseries.UpdateInput) (appseries.SeriesAdminDTO, error) {
	dto := f.items[id]
	if in.Publish != nil && *in.Publish {
		dto.Status = "published"
	}
	f.items[id] = dto
	return dto, nil
}

func (f *fakeRoomSeries) AttachChapters(_ context.Context, seriesID string, in appseries.AttachInput) (appseries.SeriesDetailDTO, error) {
	if f.attachErr != nil {
		return appseries.SeriesDetailDTO{}, f.attachErr
	}
	dto := f.items[seriesID]
	f.attached[seriesID] = append(f.attached[seriesID], in.PostIDs...)
	dto.TotalChapterCount = int64(len(f.attached[seriesID]))
	f.items[seriesID] = dto
	return appseries.SeriesDetailDTO{SeriesAdminDTO: dto}, nil
}

func TestOwnSeriesLifecycle(t *testing.T) {
	rooms, _, bot, _ := roomSetup(t)
	fakeSeries := newFakeRoomSeries()
	rooms.Series = fakeSeries

	catalog := []domain.Function{
		{Name: PublishPost, Access: domain.AccessOwn},
		{Name: CreateSeries, Access: domain.AccessOwn},
		{Name: ListSeries, Access: domain.AccessOwn},
		{Name: AttachSeriesChapter, Access: domain.AccessOwn},
	}
	service := NewService(Config{Secret: []byte("secret")}, bot, nil, nil, catalog).WithRooms(rooms)
	call := func(function string, args map[string]any) Result {
		raw, _ := json.Marshal(args)
		return service.Execute(t.Context(), Call{ID: "call_series", Function: function, Arguments: raw, Own: true, ExpiresAt: time.Now().Add(time.Minute)})
	}

	// 自动生成 slug 并默认发布
	created := call(CreateSeries, map[string]any{"title": "莫芙观察录", "description": "连载笔记"})
	require.Equal(t, "ok", created.Status)
	var createdBody map[string]string
	require.NoError(t, json.Unmarshal(created.Content, &createdBody))
	assert.Equal(t, "published", createdBody["status"])
	assert.Equal(t, "mo-fu-guan-cha-lu", createdBody["slug"])
	seriesID := createdBody["id"]

	// 列出自己的系列
	listed := call(ListSeries, map[string]any{})
	require.Equal(t, "ok", listed.Status)
	assert.Contains(t, string(listed.Content), seriesID)

	// 发文章时顺带挂入系列
	publishedPost := call(PublishPost, map[string]any{"title": "第一章", "content": "正文内容", "series_id": seriesID})
	require.Equal(t, "ok", publishedPost.Status)
	assert.Contains(t, string(publishedPost.Content), `"series_id":"`+seriesID+`"`)
	assert.Equal(t, []string{"p1"}, fakeSeries.attached[seriesID])

	// 独立挂章
	attached := call(AttachSeriesChapter, map[string]any{"series_id": seriesID, "post_ids": []string{"p2"}})
	require.Equal(t, "ok", attached.Status)
	assert.Equal(t, []string{"p1", "p2"}, fakeSeries.attached[seriesID])

	// 挂入系列遇到内部错误时，不向 MofuBot 泄露底层数据库详情
	fakeSeries.attachErr = shared.Internal("挂入章节失败", errors.New("pq: relation series_posts does not exist"))
	internalWarn := call(PublishPost, map[string]any{"title": "第二章", "content": "正文", "series_id": seriesID})
	require.Equal(t, "ok", internalWarn.Status)
	var internalBody map[string]string
	require.NoError(t, json.Unmarshal(internalWarn.Content, &internalBody))
	assert.Equal(t, "文章已发布，但挂入系列时网站出错", internalBody["series_warning"])
	assert.NotContains(t, internalBody["series_warning"], "pq:")

	// 业务拒绝错误只透出业务消息
	fakeSeries.attachErr = shared.NotFound("系列")
	bizWarn := call(PublishPost, map[string]any{"title": "第三章", "content": "正文", "series_id": seriesID})
	require.Equal(t, "ok", bizWarn.Status)
	var bizBody map[string]string
	require.NoError(t, json.Unmarshal(bizWarn.Content, &bizBody))
	assert.Equal(t, "文章已发布，但挂入系列失败：系列不存在", bizBody["series_warning"])

	// 超过 100 个全站系列时，仍能翻页找到排在第二页的 MofuBot 自有系列
	page1 := make([]appseries.SeriesAdminDTO, 100)
	for i := range page1 {
		page1[i] = appseries.SeriesAdminDTO{
			SeriesDTO: appseries.SeriesDTO{ID: "other-" + uuid.NewString(), Slug: "other", Title: "他人系列"},
			AuthorID:  "other-user",
			Status:    "published",
		}
	}
	botSeriesOnPage2 := appseries.SeriesAdminDTO{
		SeriesDTO: appseries.SeriesDTO{ID: "bot-page-2", Slug: "bot-page-2", Title: "第二页系列"},
		AuthorID:  fakeSeries.items[seriesID].AuthorID,
		Status:    "published",
	}
	fakeSeries.pages = [][]appseries.SeriesAdminDTO{page1, {botSeriesOnPage2}}
	fakeSeries.total = 101
	paged := call(ListSeries, map[string]any{})
	require.Equal(t, "ok", paged.Status)
	assert.Contains(t, string(paged.Content), "bot-page-2")
}

type fakeRoomDiaries struct {
	created []appdiary.CreateInput
}

func (f *fakeRoomDiaries) Create(_ context.Context, in appdiary.CreateInput) (appdiary.DiaryDTO, error) {
	f.created = append(f.created, in)
	return appdiary.DiaryDTO{ID: "d1", DiaryDate: in.DiaryDate, Title: in.Title, Mood: in.Mood, Images: in.Images}, nil
}

func TestPublishOwnDiary(t *testing.T) {
	rooms, site, bot, _ := roomSetup(t)
	fakeDiaries := &fakeRoomDiaries{}
	rooms.Diaries = fakeDiaries

	catalog := []domain.Function{{Name: PublishDiary, Access: domain.AccessOwn}}
	service := NewService(Config{Secret: []byte("secret")}, bot, nil, nil, catalog).WithRooms(rooms)
	raw, _ := json.Marshal(map[string]any{
		"title":      "雨天记事",
		"content":    "今天听着雨声整理了大家的对话。",
		"mood":       "平静",
		"diary_date": "2026-12-31",
	})
	img := "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte("pic"))
	res := service.Execute(t.Context(), Call{
		ID:        "call_diary",
		Function:  PublishDiary,
		Arguments: raw,
		Own:       true,
		Images:    []string{img},
		ExpiresAt: time.Now().Add(time.Minute),
	})
	require.Equal(t, "ok", res.Status)
	assert.JSONEq(t, `{"id":"d1","url":"/diary/d1"}`, string(res.Content))
	require.Len(t, fakeDiaries.created, 1)
	assert.Equal(t, site.bot.UserID().String(), fakeDiaries.created[0].AuthorID)
	assert.Equal(t, "雨天记事", fakeDiaries.created[0].Title)
	assert.Equal(t, "平静", fakeDiaries.created[0].Mood)
	assert.Equal(t, "2026-12-31", fakeDiaries.created[0].DiaryDate)
	assert.Equal(t, []string{"/uploads/post-pic"}, fakeDiaries.created[0].Images)
}

