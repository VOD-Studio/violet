package mofubot

import (
	"context"
	"encoding/base64"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	appmedia "violet-api/internal/application/media"
	apppost "violet-api/internal/application/post"
	apptweet "violet-api/internal/application/tweet"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	domaintweet "violet-api/internal/domain/tweet"
	domainuser "violet-api/internal/domain/user"
	"violet-api/internal/middleware"
)

// roomSite 站内一侧的替身：一个频道、两名用户和按需创建的自动账号。
type roomSite struct {
	users   []*domainuser.User
	bot     *domainchat.Bot
	member  bool
	said    *domainchat.Message
	tweets  map[string]apptweet.TweetDTO
	replies map[string]apptweet.CommentDTO

	sent     []appchat.SendMessageInput
	written  []appchat.BotReplyInput
	queued   [][]shared.ID
	refuse   error
	lose     bool
	comments []apptweet.CreateCommentInput
	typing   int
	saved    []appmedia.SaveBotMediaInput
	avatars  []string

	published []apptweet.CreateInput
	posts     map[string]apppost.CreateInput
	live      []string
	failLive  error

	// kind 是会话的种类，owner 是群主，admin 是房间管理员，older 是更早的消息。
	kind     domainchat.ConversationKind
	owner    shared.ID
	admin    shared.ID
	silenced shared.ID
	archived bool
	usersErr error
	older    *domainchat.Message
}

func roomUser(t *testing.T, name, display string, bot bool) *domainuser.User {
	t.Helper()
	username, err := domainuser.ParseUsername(name)
	require.NoError(t, err)
	shown, err := domainuser.ParseDisplayName(display)
	require.NoError(t, err)
	return newRoomUser(username, shown, bot)
}

func newRoomUser(username domainuser.Username, name domainuser.DisplayName, bot bool) *domainuser.User {
	id := shared.NewID()
	address := username.String() + "@example.com"
	if bot {
		address = "bot+" + id.String() + "@" + domainuser.BotUserEmailDomain
	}
	email, _ := domainuser.ParseEmail(address)
	return domainuser.ReconstructUser(id, email, username, name, domainuser.PasswordHash{}, "", "", "", domainuser.RoleUser, nil, nil, nil, false, true, true, time.Time{}, time.Now(), time.Now())
}

func (s *roomSite) FindByUserID(_ context.Context, id shared.ID) (*domainchat.Bot, error) {
	if s.bot == nil || !s.bot.UserID().Equal(id) {
		return nil, domainchat.ErrBotNotFound
	}
	return s.bot, nil
}

func (s *roomSite) CreateBot(_ context.Context, in appchat.CreateBotInput) (appchat.BotDTO, error) {
	username, _ := domainuser.ParseUsername(in.Username)
	name, _ := domainuser.ParseDisplayName(in.Name)
	user := newRoomUser(username, name, true)
	s.users = append(s.users, user)
	var err error
	s.bot, err = domainchat.NewBot(shared.NewID(), user.GetID(), in.Name, nil, time.Now())
	if err != nil {
		return appchat.BotDTO{}, err
	}
	return s.GetBot(context.Background(), s.bot.ID())
}

func (s *roomSite) GetBot(_ context.Context, id shared.ID) (appchat.BotDTO, error) {
	return appchat.BotDTO{ID: id.String(), Username: "mofu", Name: s.bot.Name(), Description: s.bot.Description(), Enabled: s.bot.IsEnabled()}, nil
}

func (s *roomSite) UpdateBot(ctx context.Context, in appchat.UpdateBotInput) (appchat.BotDTO, error) {
	if in.AvatarID != nil {
		s.avatars = append(s.avatars, *in.AvatarID)
	}
	if in.Name != nil {
		if err := s.bot.Rename(*in.Name, time.Now()); err != nil {
			return appchat.BotDTO{}, err
		}
	}
	if in.Enabled != nil && !*in.Enabled {
		s.bot.Disable(time.Now())
	}
	return s.GetBot(ctx, in.ID)
}

func (s *roomSite) FindByUsername(_ context.Context, name domainuser.Username) (*domainuser.User, error) {
	for _, u := range s.users {
		if u.Username() == name {
			return u, nil
		}
	}
	return nil, domainuser.ErrNotFound
}

func (s *roomSite) FindByIDs(_ context.Context, ids []shared.ID) (found []*domainuser.User, _ error) {
	if s.usersErr != nil {
		return nil, s.usersErr
	}
	for _, u := range s.users {
		for _, id := range ids {
			if u.GetID().Equal(id) {
				found = append(found, u)
			}
		}
	}
	return found, nil
}

func (s *roomSite) FindMember(_ context.Context, conversation, user shared.ID) (*domainchat.Member, error) {
	if !s.member {
		return nil, domainchat.ErrMemberNotFound
	}
	role := domainchat.MemberMember
	if user.Equal(s.owner) {
		role = domainchat.MemberOwner
	} else if !s.admin.IsZero() && user.Equal(s.admin) {
		role = domainchat.MemberAdmin
	}
	m, err := domainchat.NewMember(conversation, user, role, time.Now())
	if err == nil && !s.silenced.IsZero() && user.Equal(s.silenced) {
		m.SetSilenced(true)
	}
	return m, err
}

func (s *roomSite) FindByIDForMember(_ context.Context, id, _ shared.ID) (*domainchat.Conversation, error) {
	title := "永无止境"
	if s.kind == domainchat.ConversationDirect {
		title = ""
	}
	conv := domainchat.ReconstructConversation(id, s.owner, s.kind, title, nil, time.Now(), time.Now())
	if s.archived {
		now := time.Now()
		conv.RestoreChannelProfile("", &now)
	}
	return conv, nil
}

func (s *roomSite) ListMembers(ctx context.Context, conversation shared.ID, _ bool) (out []*domainchat.Member, _ error) {
	for _, u := range s.users {
		m, err := s.FindMember(ctx, conversation, u.GetID())
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, nil
}

func (s *roomSite) FindMessage(_ context.Context, _, id shared.ID) (*domainchat.Message, error) {
	if s.older != nil && s.older.ID().Equal(id) {
		return s.older, nil
	}
	if s.said == nil || !s.said.ID().Equal(id) {
		return nil, domainchat.ErrMessageNotFound
	}
	return s.said, nil
}

func (s *roomSite) SendBotMessage(_ context.Context, in appchat.SendMessageInput) (appchat.MessageDTO, error) {
	if s.refuse != nil {
		err := s.refuse
		s.refuse = nil
		return appchat.MessageDTO{}, err
	}
	s.sent = append(s.sent, in)
	return appchat.MessageDTO{}, nil
}

func (s *roomSite) SetBotQueue(_ context.Context, _, _ shared.ID, messageIDs []shared.ID) error {
	s.queued = append(s.queued, messageIDs)
	return nil
}

func (s *roomSite) SaveBotReply(_ context.Context, in appchat.BotReplyInput) error {
	if s.refuse != nil {
		err := s.refuse
		s.refuse = nil
		return err
	}
	s.written = append(s.written, in)
	return nil
}

func (s *roomSite) SetTyping(context.Context, appchat.SetTypingInput) error { s.typing++; return nil }

func (s *roomSite) GetByID(_ context.Context, id string) (apptweet.TweetDTO, error) {
	if t, ok := s.tweets[id]; ok {
		return t, nil
	}
	return apptweet.TweetDTO{}, domaintweet.ErrNotFound
}

func (s *roomSite) GetComment(_ context.Context, id string) (apptweet.CommentDTO, error) {
	if c, ok := s.replies[id]; ok {
		return c, nil
	}
	return apptweet.CommentDTO{}, shared.NotFound("评论")
}

func (s *roomSite) CreateComment(_ context.Context, in apptweet.CreateCommentInput) (apptweet.CommentDTO, error) {
	s.comments = append(s.comments, in)
	return apptweet.CommentDTO{}, nil
}

func (s *roomSite) Create(_ context.Context, in apptweet.CreateInput) (apptweet.TweetDTO, error) {
	s.published = append(s.published, in)
	return apptweet.TweetDTO{ID: "t1"}, nil
}

func (s *roomSite) SaveBotTweetImage(_ context.Context, in appmedia.SaveBotMediaInput) (appmedia.BotMediaDTO, error) {
	return appmedia.BotMediaDTO{URL: "/uploads/tweet-" + string(in.Data)}, nil
}

func (s *roomSite) SavePostImage(_ context.Context, in appmedia.SavePostImageInput) (appmedia.BotMediaDTO, error) {
	return appmedia.BotMediaDTO{URL: "/uploads/post-" + string(in.Data)}, nil
}

// roomPosts 文章服务的替身，只允许当前用户操作自己的文章。
type roomPosts struct{ *roomSite }

func (s roomPosts) Create(_ context.Context, in apppost.CreateInput) (apppost.PostDTO, error) {
	s.posts["p1"] = in
	return apppost.PostDTO{ID: "p1", Slug: "hello"}, nil
}

func (s roomPosts) Publish(ctx context.Context, id string) error {
	if s.failLive != nil {
		return s.failLive
	}
	if middleware.GetUserID(ctx) != s.posts[id].AuthorID {
		return shared.Forbidden("无权修改他人文章状态")
	}
	s.live = append(s.live, id)
	return nil
}

func (s roomPosts) Delete(_ context.Context, id string) error { delete(s.posts, id); return nil }

func (s *roomSite) SaveBotMedia(_ context.Context, in appmedia.SaveBotMediaInput) (appmedia.BotMediaDTO, error) {
	if s.lose {
		return appmedia.BotMediaDTO{}, errors.New("图片内容无效")
	}
	s.saved = append(s.saved, in)
	return appmedia.BotMediaDTO{ID: uuid.NewString()}, nil
}

func (s *roomSite) SaveBotVoice(ctx context.Context, in appmedia.SaveBotMediaInput) (appmedia.BotMediaDTO, error) {
	return s.SaveBotMedia(ctx, in)
}

func (s *roomSite) SaveBotFile(_ context.Context, in appmedia.SaveBotMediaInput) (appmedia.BotMediaDTO, error) {
	if s.lose {
		return appmedia.BotMediaDTO{}, shared.BadRequest("不支持发送这种文件，可以压缩成 zip 再发")
	}
	s.saved = append(s.saved, in)
	return appmedia.BotMediaDTO{ID: uuid.NewString(), MIMEType: in.MIMEType, Size: int64(len(in.Data))}, nil
}

func (s *roomSite) VoiceURL(_ context.Context, address, mime string) string {
	return "data:" + mime + ";base64," + address
}

func (s *roomSite) FileURL(_ context.Context, _, _, _, _ shared.ID, address, _, mime string) string {
	if strings.HasPrefix(address, "/api/v1/chat/readable/") {
		if mime == "" {
			mime = "text/plain"
		}
		return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString([]byte("file-body"))
	}
	return ""
}

func (s *roomSite) CompressVoice(_ context.Context, _ string, data []byte) (string, []byte, error) {
	return "audio/mpeg", data[:1], nil
}

func (s *roomSite) DataURL(_ context.Context, address string) string {
	if strings.HasPrefix(address, "/uploads/") {
		return "data:image/png;base64,AA=="
	}
	return ""
}

func (s *roomSite) Compress(_ context.Context, mime string, data []byte) (string, []byte, error) {
	if mime == "image/gif" {
		return "image/webp", data[:1], nil
	}
	return mime, data, errors.New("不支持的格式")
}

func roomSetup(t *testing.T) (*Rooms, *roomSite, *fakeBot, func()) {
	t.Helper()
	site := &roomSite{member: true, tweets: map[string]apptweet.TweetDTO{}, replies: map[string]apptweet.CommentDTO{}, posts: map[string]apppost.CreateInput{}}
	bot := &fakeBot{}
	rooms := NewRooms(bot, "mofu", RoomPorts{
		Accounts: site, Users: site, Members: site, Chat: site, Tweets: site, Media: site, Images: site, Pictures: site, Posts: roomPosts{site},
		IsAdmin: func(u *domainuser.User) bool {
			return u.Username().String() == "owner" || u.Username().String() == "editor"
		},
		CanRedact: func(u *domainuser.User) bool { return u.Username().String() == "owner" },
	})
	site.users = append(site.users, roomUser(t, "alice", "小爱", false))
	require.NoError(t, rooms.prepare(t.Context()))
	return rooms, site, bot, func() {
		for key, queue := range rooms.incoming.waiting {
			delete(rooms.incoming.waiting, key)
			for _, task := range queue {
				require.NoError(t, task.run(t.Context()))
			}
		}
	}
}

func channel(t *testing.T) *domainchat.Conversation {
	t.Helper()
	return domainchat.ReconstructConversation(shared.NewID(), shared.NewID(), domainchat.ConversationChannel, "闲聊", nil, time.Now(), time.Now())
}

func TestRoomsForwardMessages(t *testing.T) {
	rooms, site, bot, flush := roomSetup(t)
	room, alice := channel(t), site.users[0]
	token := "@(mofu:" + site.bot.UserID().String() + ")"
	message := appchat.MessageDTO{
		ID: uuid.NewString(), Sender: appchat.UserDTO{ID: alice.GetID().String(), DisplayName: "小爱"}, Type: "image",
		Content: token + " 看这个 [猫:" + uuid.NewString() + "]", Mentions: map[string]appchat.UserDTO{token: {DisplayName: "Mofu"}},
		Media:     []appchat.MediaDTO{{URL: "/uploads/a.png", MIMEType: "image/png"}, {URL: "https://other.example/b.png", MIMEType: "image/png"}},
		CreatedAt: time.Now().Format(time.RFC3339Nano),
	}
	rooms.MessageSaved(room, message, []shared.ID{site.bot.UserID()}, false)
	flush()
	require.Len(t, bot.chat, 1)
	got := bot.chat[0]
	assert.Equal(t, Room{ID: room.ID().String(), Name: "闲聊"}, got.Room)
	assert.Equal(t, "@Mofu 看这个 [猫]（发了图片）", got.Message.Text)
	assert.True(t, got.Message.Mentioned)
	assert.Len(t, got.Message.Images, 1, "只转交本站的图片")
	assert.Equal(t, "小爱", got.Message.Sender.Name)

	own := message
	own.Sender = appchat.UserDTO{ID: site.bot.UserID().String(), DisplayName: "Mofu", IsBot: true}
	other := message
	other.Sender = appchat.UserDTO{ID: uuid.NewString(), DisplayName: "天气播报", IsBot: true}
	rooms.MessageSaved(room, own, nil, false)
	rooms.MessageSaved(room, other, nil, false)
	rooms.MessageRemoved(room.ID(), shared.NewID())
	flush()
	require.Len(t, bot.chat, 4)
	assert.True(t, bot.chat[1].Message.Sender.Self)
	assert.True(t, bot.chat[2].Message.Sender.Automated)
	assert.True(t, bot.chat[3].Message.Deleted)

	site.member = false
	rooms.MessageSaved(room, message, []shared.ID{site.bot.UserID()}, false)
	rooms.MessageRemoved(room.ID(), shared.NewID())
	flush()
	assert.Len(t, bot.chat, 4, "不在会话中时不转交任何内容")
}

func TestRoomsListCommands(t *testing.T) {
	rooms, site, bot, _ := roomSetup(t)
	room, alice, owner := channel(t), site.users[0], roomUser(t, "owner", "站长", false)
	mofu, err := site.FindByIDs(t.Context(), []shared.ID{site.bot.UserID()})
	require.NoError(t, err)
	require.Len(t, mofu, 1)

	for _, viewer := range []*domainuser.User{alice, owner, nil} {
		list, err := rooms.Commands(t.Context(), room, mofu[0], viewer)
		require.NoError(t, err)
		assert.Len(t, list, 1)
	}
	want := Room{ID: room.ID().String(), Name: "闲聊"}
	assert.Equal(t, []CommandsRequest{{Room: want}, {Room: want, Admin: true}, {Room: want}}, bot.asked)

	list, err := rooms.Commands(t.Context(), room, alice, owner)
	require.NoError(t, err)
	assert.Empty(t, list, "不替其他账号回答")
	site.member = false
	list, err = rooms.Commands(t.Context(), room, mofu[0], owner)
	require.NoError(t, err)
	assert.Empty(t, list, "不在会话中时没有命令")
	assert.Len(t, bot.asked, 3)
}

func TestRoomsForwardQuote(t *testing.T) {
	rooms, site, bot, flush := roomSetup(t)
	room, people := channel(t), appchat.UserDTO{ID: uuid.NewString(), DisplayName: "小红"}
	for _, reply := range []appchat.MessageReferenceDTO{
		{ID: "a", Sender: people, Type: "text", Content: "明天停水"},
		{ID: "b", Sender: appchat.UserDTO{ID: site.bot.UserID().String(), DisplayName: "Mofu"}, Type: "image", Content: "给你"},
		{ID: "c", Sender: people, Type: "music_share"},
		{ID: "d", Sender: people, Type: "text", IsDeleted: true},
	} {
		rooms.MessageSaved(room, appchat.MessageDTO{
			ID: uuid.NewString(), Sender: appchat.UserDTO{ID: site.users[0].GetID().String()}, Type: "text", Content: "什么意思",
			ReplyTo: &reply, CreatedAt: time.Now().Format(time.RFC3339Nano),
		}, nil, false)
	}
	flush()
	require.Len(t, bot.chat, 4)
	assert.Equal(t, &Quote{Name: "小红", Text: "明天停水"}, bot.chat[0].Message.Quote)
	assert.Equal(t, &Quote{Name: "Mofu", Text: "给你（发了图片）", Self: true}, bot.chat[1].Message.Quote)
	assert.Equal(t, &Quote{Name: "小红", Text: "（分享了歌曲）"}, bot.chat[2].Message.Quote)
	assert.Nil(t, bot.chat[3].Message.Quote, "删除的消息不转述")
	assert.Equal(t, "d", bot.chat[3].Message.ReplyTo)
}

func TestRoomsFollowPersona(t *testing.T) {
	rooms, site, _, flush := roomSetup(t)
	picture := "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte("png"))
	rooms.Introduce(Profile{Name: "团子", Avatar: picture})
	rooms.Introduce(Profile{Name: "团子", Avatar: picture})
	flush()
	assert.Equal(t, "团子", site.bot.Name())
	assert.Len(t, site.avatars, 1, "同一个头像不重复上传")

	rooms.Introduce(Profile{Name: "阿澈"})
	flush()
	assert.Equal(t, "阿澈", site.bot.Name())
	assert.Len(t, site.avatars, 1, "人设没有头像时保留原来的")

	site.bot.Disable(time.Now())
	rooms.Introduce(Profile{Name: "小满"})
	flush()
	assert.Equal(t, "阿澈", site.bot.Name(), "停用后不改")
}

func TestRoomsForwardFileNameOnly(t *testing.T) {
	rooms, site, bot, flush := roomSetup(t)
	room := channel(t)
	// 读不到（如超限）时退回仅传文件名。
	rooms.MessageSaved(room, appchat.MessageDTO{
		ID: uuid.NewString(), Sender: appchat.UserDTO{ID: site.users[0].GetID().String()}, Type: "file", Content: "看看这份",
		Media:     []appchat.MediaDTO{{URL: "/api/v1/chat/file", MIMEType: "image/png", Name: "原图.png"}},
		CreatedAt: time.Now().Format(time.RFC3339Nano),
	}, nil, false)
	// 可读取的文件（含跨站其他机器人发来的文件）会随 Files 一并转交。
	rooms.MessageSaved(room, appchat.MessageDTO{
		ID: uuid.NewString(), Sender: appchat.UserDTO{ID: uuid.NewString(), DisplayName: "远端机器人", IsBot: true}, Type: "file", Content: "发一份报告",
		Media:     []appchat.MediaDTO{{ID: uuid.NewString(), URL: "/api/v1/chat/readable/report.md", MIMEType: "text/markdown", Name: "report.md"}},
		CreatedAt: time.Now().Format(time.RFC3339Nano),
	}, nil, false)
	flush()
	require.Len(t, bot.chat, 2)
	assert.Equal(t, "看看这份（发了文件：原图.png）", bot.chat[0].Message.Text)
	assert.Empty(t, bot.chat[0].Message.Images, "图片文件不当图片转交")
	assert.Empty(t, bot.chat[0].Message.Files)

	assert.True(t, bot.chat[1].Message.Sender.Automated)
	require.Len(t, bot.chat[1].Message.Files, 1)
	assert.Equal(t, "report.md", bot.chat[1].Message.Files[0].Name)
	assert.Equal(t, "data:text/markdown;base64,"+base64.StdEncoding.EncodeToString([]byte("file-body")), bot.chat[1].Message.Files[0].Data)
}

func TestRoomsSendFile(t *testing.T) {
	rooms, site, _, _ := roomSetup(t)
	room := uuid.NewString()
	dataURL := "data:text/markdown;base64," + base64.StdEncoding.EncodeToString([]byte("# Summary\n"))
	require.NoError(t, rooms.send(t.Context(), Outgoing{
		ID:     "out_file_1",
		RoomID: room,
		Text:   "请查收",
		File:   &File{Name: "summary.md", Data: dataURL},
	}))
	require.Len(t, site.saved, 1)
	assert.Equal(t, "summary.md", site.saved[0].OriginalName)
	assert.Equal(t, "# Summary\n", string(site.saved[0].Data))
	require.Len(t, site.sent, 1)
	assert.Equal(t, domainchat.MessageFile, site.sent[0].Type)
	assert.Equal(t, "请查收", site.sent[0].Content)
	assert.Len(t, site.sent[0].MediaIDs, 1)

	site.lose = true
	err := rooms.send(t.Context(), Outgoing{
		ID:     "out_file_2",
		RoomID: room,
		File:   &File{Name: "run.exe", Data: dataURL},
	})
	require.Error(t, err)
	require.Len(t, site.sent, 2)
	assert.Equal(t, domainchat.MessageText, site.sent[1].Type)
	assert.Empty(t, site.sent[1].MediaIDs)
	assert.Contains(t, site.sent[1].Content, "文件没有发出来")
	assert.Contains(t, site.sent[1].Content, "压缩成 zip")

	// 超过 10 MB 协议上限的文件在落盘前被拒绝。
	site.lose = false
	oversized := "data:text/plain;base64," + base64.StdEncoding.EncodeToString(make([]byte, maxOutgoingFileSize+1))
	err = rooms.send(t.Context(), Outgoing{
		ID:     "out_file_3",
		RoomID: room,
		File:   &File{Name: "huge.txt", Data: oversized},
	})
	require.Error(t, err)
	assert.Len(t, site.saved, 1, "超过 10 MB 上限时不得写入媒体存储")
	require.Len(t, site.sent, 3)
	assert.Equal(t, domainchat.MessageText, site.sent[2].Type)
	assert.Empty(t, site.sent[2].MediaIDs)
	assert.Contains(t, site.sent[2].Content, "10MB")

	// 保存成功但发消息失败时，回退通知必须是纯文本且不携带文件附件。
	site.refuse = errors.New("send failed")
	err = rooms.send(t.Context(), Outgoing{
		ID:     "out_file_4",
		RoomID: room,
		File:   &File{Name: "summary.md", Data: dataURL},
	})
	require.Error(t, err)
	assert.Len(t, site.saved, 2)
	require.Len(t, site.sent, 4)
	assert.Equal(t, domainchat.MessageText, site.sent[3].Type)
	assert.Empty(t, site.sent[3].MediaIDs)
	assert.Equal(t, "（文件没有发出来）", site.sent[3].Content)
}

func TestRoomsIgnoreDisabledAccount(t *testing.T) {
	rooms, site, bot, flush := roomSetup(t)
	site.bot.Disable(time.Now())
	rooms.MessageSaved(channel(t), appchat.MessageDTO{ID: "m", Type: "text", Content: "嗨", CreatedAt: time.Now().Format(time.RFC3339Nano)}, nil, false)
	flush()
	assert.Empty(t, bot.chat)
	require.NoError(t, rooms.send(t.Context(), Outgoing{ID: "out", RoomID: uuid.NewString(), Text: "嗨"}))
	assert.Empty(t, site.sent)
	assert.Error(t, rooms.prepare(t.Context()))

	site.bot = nil // 凭证被吊销后只留下账号，不能自动恢复
	assert.Error(t, rooms.prepare(t.Context()))
	assert.Nil(t, site.bot)
}

func TestRoomsNeverUseAHumanAccount(t *testing.T) {
	site := &roomSite{member: true, users: []*domainuser.User{roomUser(t, "mofu", "真人", false)}}
	rooms := NewRooms(&fakeBot{}, "mofu", RoomPorts{Accounts: site, Users: site, Members: site, Chat: site})
	assert.Error(t, rooms.prepare(t.Context()))
	require.NoError(t, rooms.send(t.Context(), Outgoing{ID: "out", RoomID: uuid.NewString(), Text: "嗨"}))
	assert.Empty(t, site.sent)
}

func TestRoomsSend(t *testing.T) {
	rooms, site, _, _ := roomSetup(t)
	room, reply, alice := uuid.NewString(), uuid.NewString(), site.users[0]
	mention := "<@" + alice.GetID().String() + ">"
	out := Outgoing{ID: "out_1", RoomID: room, ReplyTo: reply, Text: mention + " 你好 <@" + uuid.NewString() + ">"}
	require.NoError(t, rooms.send(t.Context(), out))
	require.NoError(t, rooms.send(t.Context(), out))
	require.Len(t, site.sent, 2)
	assert.Equal(t, "@(alice:"+alice.GetID().String()+") 你好 ", site.sent[0].Content)
	assert.Equal(t, reply, site.sent[0].ReplyToID.String())
	assert.Equal(t, site.sent[0].IdempotencyKey, site.sent[1].IdempotencyKey, "重复投递使用相同的幂等键")

	site.refuse = errors.New("被 @ 的人不在会话中")
	require.NoError(t, rooms.send(t.Context(), out))
	require.Len(t, site.sent, 3)
	assert.Equal(t, "@小爱 你好 ", site.sent[2].Content)
	assert.True(t, site.sent[2].ReplyToID.IsZero())

	require.NoError(t, rooms.send(t.Context(), Outgoing{ID: "out_2", RoomID: room, Typing: true}))
	assert.Equal(t, 1, site.typing)
	require.NoError(t, rooms.send(t.Context(), Outgoing{ID: "out_3", RoomID: room, Sticker: "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte("图"))}))
	require.Len(t, site.saved, 1)
	assert.Equal(t, "image/png", site.saved[0].MIMEType)
	assert.Equal(t, domainchat.MessageImage, site.sent[3].Type)
	assert.True(t, site.sent[3].Sticker, "表情图片按贴纸展示")
	require.NoError(t, rooms.send(t.Context(), Outgoing{ID: "out_4", RoomID: room, Image: "data:image/gif;base64," + base64.StdEncoding.EncodeToString([]byte("图"))}))
	require.Len(t, site.saved, 2)
	assert.Equal(t, "image/webp", site.saved[1].MIMEType, "发送压缩后的图片")
	assert.False(t, site.sent[4].Sticker)
	require.NoError(t, rooms.send(t.Context(), Outgoing{ID: "out_5", RoomID: room, Text: "晚安", Voice: "data:audio/wav;base64," + base64.StdEncoding.EncodeToString([]byte("声音"))}))
	require.Len(t, site.sent, 6)
	assert.Equal(t, "audio/mpeg", site.saved[2].MIMEType)
	assert.Equal(t, domainchat.MessageVoice, site.sent[5].Type)
	assert.Equal(t, "晚安", site.sent[5].Content)
	assert.Len(t, site.sent[5].MediaIDs, 1)

	draft := out
	draft.ID, draft.Process = "out_6", &Process{State: "working", Steps: []Step{
		{ID: "t", Kind: "think", Text: "先查一下", Status: "ok", MS: 1200},
		{ID: "c", Kind: "tool", Title: "联网检索", Icon: "web", Detail: "虎尾兰", Status: "rejected"},
		{ID: "a", Kind: "tool", Title: "分头查资料", Icon: "agent", Status: "running", Tasks: []StepTask{
			{Title: "查光照", Status: "running", Note: "联网检索"}, {Title: "查浇水", Status: "error", MS: 900},
		}},
	}}
	require.NoError(t, rooms.send(t.Context(), draft))
	draft.Process.State, draft.Process.Model, draft.Process.Tokens = "done", "某模型", 1200
	draft.Process.Steps[0].Plan = []PlanItem{{Title: "查光照", Status: "ok"}, {Title: "写总结"}}
	site.refuse = errors.New("被 @ 的人不在会话中")
	require.NoError(t, rooms.send(t.Context(), draft))
	site.refuse = shared.Conflict("已经删除")
	require.NoError(t, rooms.send(t.Context(), draft), "被删掉的发言不再重发")
	require.Len(t, site.written, 2)
	first, last := site.written[0], site.written[1]
	assert.Equal(t, domainchat.BotReplyThinking, first.Status)
	assert.Equal(t, reply, first.ReplyToID.String())
	assert.Equal(t, first.IdempotencyKey, last.IdempotencyKey)
	assert.Equal(t, domainchat.BotReplyCompleted, last.Status)
	assert.Equal(t, "@小爱 你好 ", last.Content)
	assert.Equal(t, domainchat.BotReplyDetails{Reference: "out_6", Model: "某模型", Tokens: 1200}, last.Details)
	assert.Equal(t, []domainchat.BotPlanItem{{Title: "查光照", Status: domainchat.BotToolCallCompleted}, {Title: "写总结"}}, last.Steps[0].Plan)
	assert.Equal(t, []domainchat.BotToolCall{
		{ID: "t", Kind: domainchat.BotStepThink, Name: "思考", Text: "先查一下", Status: domainchat.BotToolCallCompleted, DurationMS: 1200},
		{ID: "c", Name: "联网检索", Icon: "web", Detail: "虎尾兰", Status: domainchat.BotToolCallFailed, Error: "已取消"},
		{ID: "a", Name: "分头查资料", Icon: "agent", Status: domainchat.BotToolCallRunning, Tasks: []domainchat.BotStepTask{
			{Title: "查光照", Status: domainchat.BotToolCallRunning, Note: "联网检索"},
			{Title: "查浇水", Status: domainchat.BotToolCallFailed, DurationMS: 900},
		}},
	}, first.Steps)
	assert.Len(t, site.sent, 6)

	site.member = false
	require.NoError(t, rooms.send(t.Context(), out))
	assert.Len(t, site.sent, 6, "离开会话后不再发言")
}

func TestRoomsTweets(t *testing.T) {
	rooms, site, bot, flush := roomSetup(t)
	alice := site.users[0]
	author := apptweet.AuthorDTO{ID: alice.GetID().String(), Username: "alice"}
	post := func(content string) (*domaintweet.Tweet, string) {
		tweet, err := domaintweet.NewTweet(alice.GetID(), content, nil, nil)
		require.NoError(t, err)
		id := tweet.ID().String()
		site.tweets[id] = apptweet.TweetDTO{ID: id, Author: author, Content: content, CreatedAt: time.Now().Format(time.RFC3339)}
		return tweet, id
	}
	comment := func(tweet *domaintweet.Tweet, body string, replied *shared.ID) string {
		c, err := domaintweet.NewComment(tweet.ID(), alice.GetID(), body)
		require.NoError(t, err)
		id := c.ID().String()
		site.replies[id] = apptweet.CommentDTO{ID: id, Author: author, Body: body, CreatedAt: time.Now().Format(time.RFC3339)}
		require.NoError(t, rooms.HandleEvent(t.Context(), domaintweet.NewTweetCommented(c, tweet, replied)))
		flush()
		return id
	}

	plain, id := post("今天天气不错，@mofumofu 你说呢")
	require.NoError(t, rooms.HandleEvent(t.Context(), domaintweet.NewTweetCreated(plain)))
	flush()
	comment(plain, "确实不错", nil)
	assert.Empty(t, bot.chat, "没有 @ 它的推文和评论不转交")

	first := comment(plain, "@Mofu 你觉得呢", nil)
	require.Len(t, bot.chat, 2)
	assert.Equal(t, Room{ID: "tweet:" + id, Name: "alice 的推文", Comments: true}, bot.chat[0].Room)
	assert.False(t, bot.chat[0].Message.Mentioned)
	assert.True(t, bot.chat[1].Message.Mentioned)
	botUser := site.bot.UserID()
	comment(plain, "还有呢", &botUser)
	assert.Len(t, bot.chat, 4, "回复它的评论时不需要 @")

	called, calledID := post("@mofu 推荐一篇文章")
	require.NoError(t, rooms.HandleEvent(t.Context(), domaintweet.NewTweetCreated(called)))
	flush()
	assert.True(t, bot.chat[4].Message.Mentioned)
	delete(site.tweets, calledID)
	require.NoError(t, rooms.HandleEvent(t.Context(), domaintweet.NewTweetCreated(called)))
	flush()
	assert.Len(t, bot.chat, 5, "读不到的推文不转交")

	require.NoError(t, rooms.send(t.Context(), Outgoing{ID: "a", RoomID: "tweet:" + id, ReplyTo: first, Text: "挺好的"}))
	require.NoError(t, rooms.send(t.Context(), Outgoing{ID: "b", RoomID: "tweet:" + id, ReplyTo: id, Text: "嗯嗯"}))
	require.NoError(t, rooms.send(t.Context(), Outgoing{ID: "c", RoomID: "tweet:" + id, Typing: true}))
	require.Len(t, site.comments, 2)
	assert.Equal(t, first, site.comments[0].ParentID)
	assert.Empty(t, site.comments[1].ParentID, "回复推文本身时是顶层评论")
	assert.Equal(t, botUser.String(), site.comments[1].AuthorID)
}

func TestRoomsForwardVoice(t *testing.T) {
	rooms, site, bot, flush := roomSetup(t)
	message := appchat.MessageDTO{
		ID: uuid.NewString(), Sender: appchat.UserDTO{ID: site.users[0].GetID().String(), DisplayName: "小爱"}, Type: "voice",
		Media: []appchat.MediaDTO{{URL: "AAAA", MIMEType: "audio/webm;codecs=opus"}}, CreatedAt: time.Now().Format(time.RFC3339Nano),
	}
	rooms.MessageSaved(channel(t), message, nil, false)
	flush()
	require.Len(t, bot.chat, 1)
	assert.Equal(t, "（发了语音）", bot.chat[0].Message.Text)
	assert.Equal(t, "data:audio/webm;base64,AAAA", bot.chat[0].Message.Voice)
}

func TestRoomsSayWhenMediaIsLost(t *testing.T) {
	rooms, site, _, _ := roomSetup(t)
	site.lose = true
	broken := ";base64,AA=="
	for _, c := range []struct {
		out  Outgoing
		want string
	}{
		{Outgoing{Image: "data:image/png" + broken}, "（图片没有发出来）"},
		{Outgoing{Voice: "data:audio/mpeg" + broken, Text: "晚安"}, "（语音没有发出来）"},
		{Outgoing{Sticker: "data:image/png" + broken}, ""},
	} {
		site.sent = nil
		c.out.ID, c.out.RoomID = uuid.NewString(), uuid.NewString()
		require.Error(t, rooms.send(t.Context(), c.out), "失败原因仍要写进日志")
		if c.want == "" {
			require.Empty(t, site.sent, "表情丢了不用说")
			continue
		}
		require.Len(t, site.sent, 1)
		assert.Equal(t, c.want, site.sent[0].Content)
		assert.Equal(t, domainchat.MessageText, site.sent[0].Type)
	}
}

func TestSplitRawChunksForLimitPreservesMentions(t *testing.T) {
	rooms, site, _, _ := roomSetup(t)
	token := "<@" + site.users[0].GetID().String() + ">"
	// 原始文本含 2 个 mention，总长低于 limit，但展开成 @(alice:<uuid>) 后超过 limit。
	raw := strings.Repeat("a", 20) + token + strings.Repeat("b", 20) + token
	formatMention := func(u *domainuser.User) string {
		return "@(" + u.Username().String() + ":" + u.GetID().String() + ")"
	}
	chunks := rooms.splitRawChunksForLimit(t.Context(), raw, 90, formatMention)
	require.Greater(t, len(chunks), 1)
	assert.Equal(t, raw, strings.Join(chunks, ""))
	for _, chunk := range chunks {
		expanded, err := rooms.mentions(t.Context(), chunk, formatMention)
		require.NoError(t, err)
		assert.LessOrEqual(t, len([]rune(expanded)), 90)
		assert.NotContains(t, expanded, "<@", "不应把 <@uuid> 切碎")
	}
}

func TestRoomsPassOnQueueAndWhyItEnded(t *testing.T) {
	rooms, site, _, _ := roomSetup(t)
	room, waiting, resets := uuid.NewString(), shared.NewID(), time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC)
	require.NoError(t, rooms.send(t.Context(), Outgoing{RoomID: room, Queue: &Queue{MessageIDs: []string{waiting.String(), "不是编号"}}}))
	require.NoError(t, rooms.send(t.Context(), Outgoing{RoomID: room, Queue: &Queue{}}))
	assert.Equal(t, [][]shared.ID{{waiting}, {}}, site.queued)

	files := []domainchat.BotStepAttachment{{MessageID: waiting.String(), Name: "清单.pdf", Pages: 12}}
	require.NoError(t, rooms.send(t.Context(), Outgoing{ID: uuid.NewString(), RoomID: room, Process: &Process{
		State: "stopped", Problem: "额度用完了。", Reason: domainchat.BotReasonQuota, ResetsAt: &resets, Steps: []Step{{ID: "1", Title: "读文件", Status: "ok", Attachments: files}},
	}}))
	require.Len(t, site.written, 1)
	assert.Equal(t, domainchat.BotReplyDetails{Reference: site.written[0].Details.Reference, Problem: "额度用完了。", Reason: domainchat.BotReasonQuota, ResetsAt: &resets}, site.written[0].Details)
	assert.Equal(t, files, site.written[0].Steps[0].Attachments)
}

func TestRoomsStopRemainingChunksOnConflict(t *testing.T) {
	rooms, site, _, _ := roomSetup(t)
	site.refuse = shared.Conflict("消息已被删除")
	longText := strings.Repeat("长", domainchat.MaxMessageContentLength+100)
	err := rooms.send(t.Context(), Outgoing{
		ID:      uuid.NewString(),
		RoomID:  uuid.NewString(),
		Text:    longText,
		Process: &Process{State: "done"},
	})
	require.NoError(t, err)
	assert.Empty(t, site.sent, "首片返回 Conflict 后不应继续发送后续分片")
}

func TestRoomsCheckAccess(t *testing.T) {
	rooms, site, _, _ := roomSetup(t)
	roomID := shared.NewID().String()
	alice := site.users[0].GetID()
	admin := shared.NewID()
	bob := shared.NewID()
	site.owner = alice
	site.admin = admin
	site.kind = domainchat.ConversationRoom

	// 房主与房间管理员均有管理权限
	got := rooms.CheckAccess(t.Context(), RoomRequest{ID: "r1", RoomID: roomID, UserID: alice.String()})
	assert.Equal(t, RoomResult{Access: true, Manage: true, Name: "永无止境"}, got)
	got = rooms.CheckAccess(t.Context(), RoomRequest{ID: "r1b", RoomID: roomID, UserID: admin.String()})
	assert.Equal(t, RoomResult{Access: true, Manage: true, Name: "永无止境"}, got)

	// 普通成员可访问但无管理权限
	got = rooms.CheckAccess(t.Context(), RoomRequest{ID: "r2", RoomID: roomID, UserID: bob.String()})
	assert.Equal(t, RoomResult{Access: true, Manage: false, Name: "永无止境"}, got)

	// 被禁言成员拒绝访问
	site.silenced = bob
	got = rooms.CheckAccess(t.Context(), RoomRequest{ID: "r2b", RoomID: roomID, UserID: bob.String()})
	assert.Equal(t, RoomResult{Access: false}, got)
	site.silenced = shared.ID{}

	// 频道只有站点管理员有管理权限
	site.kind = domainchat.ConversationChannel
	rooms.IsAdmin = func(u *domainuser.User) bool { return u.GetID().Equal(alice) }
	got = rooms.CheckAccess(t.Context(), RoomRequest{ID: "r3", RoomID: roomID, UserID: alice.String()})
	assert.Equal(t, RoomResult{Access: true, Manage: true, Name: "永无止境"}, got)
	got = rooms.CheckAccess(t.Context(), RoomRequest{ID: "r4", RoomID: roomID, UserID: bob.String()})
	assert.Equal(t, RoomResult{Access: true, Manage: false, Name: "永无止境"}, got)

	// 频道查询管理员身份失败时返回内部错误，不静默降权
	site.usersErr = errors.New("db down")
	got = rooms.CheckAccess(t.Context(), RoomRequest{ID: "r4b", RoomID: roomID, UserID: alice.String()})
	require.NotNil(t, got.Error)
	assert.False(t, got.Access)
	site.usersErr = nil

	// 已归档频道拒绝访问
	site.archived = true
	got = rooms.CheckAccess(t.Context(), RoomRequest{ID: "r4c", RoomID: roomID, UserID: alice.String()})
	assert.Equal(t, RoomResult{Access: false}, got)
	site.archived = false

	// 私聊名称默认回退为「私聊」，且无管理权限
	site.kind = domainchat.ConversationDirect
	got = rooms.CheckAccess(t.Context(), RoomRequest{ID: "r4d", RoomID: roomID, UserID: alice.String()})
	assert.Equal(t, RoomResult{Access: true, Manage: false, Name: "私聊"}, got)

	// 推文评论区和非法用户 ID 拒绝访问
	got = rooms.CheckAccess(t.Context(), RoomRequest{ID: "r5", RoomID: "tweet:42", UserID: alice.String()})
	assert.Equal(t, RoomResult{Access: false}, got)
	got = rooms.CheckAccess(t.Context(), RoomRequest{ID: "r5b", RoomID: roomID, UserID: "not-a-uuid"})
	assert.Equal(t, RoomResult{Access: false}, got)

	// 不在聊天室里时拒绝访问
	site.member = false
	got = rooms.CheckAccess(t.Context(), RoomRequest{ID: "r6", RoomID: roomID, UserID: alice.String()})
	assert.Equal(t, RoomResult{Access: false}, got)
}
