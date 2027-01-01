package mofubot

import (
	"context"
	"encoding/base64"
	"errors"
	"io"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/rs/zerolog/log"

	appchat "violet-api/internal/application/chat"
	appdiary "violet-api/internal/application/diary"
	appmedia "violet-api/internal/application/media"
	apppost "violet-api/internal/application/post"
	appseries "violet-api/internal/application/series"
	apptweet "violet-api/internal/application/tweet"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	domaintweet "violet-api/internal/domain/tweet"
	domainuser "violet-api/internal/domain/user"
)

// ErrChatDisabled MofuBot 没有为本站开启聊天室发言。
var ErrChatDisabled = errors.New("MofuBot 没有开启聊天室")

const (
	tweetRoom = "tweet:"
	// defaultName 是自动账号刚创建时的名字。
	defaultName = "Mofu"
	// roomQueue 积压超过上限时丢弃新消息，不能拖慢站内聊天。
	roomQueue   = 512
	roomTimeout = 30 * time.Second
	// roomLanes 是同时收发的聊天室数量，一个聊天室的图片读得慢时不耽误其他的。
	roomLanes   = 8
	maxIncoming = 8000
	// maxOutgoingFileSize 是 MofuBot 聊天文件协议允许的单文件上限（10 MB）。
	maxOutgoingFileSize = 10 << 20
)

// RoomPorts 收发站内消息所需的能力。
type RoomPorts struct {
	Accounts Accounts
	Users    RoomUsers
	Members  RoomMembers
	Chat     RoomChat
	Tweets   RoomTweets
	Media    RoomMedia
	Images   ImageReader
	Pictures PictureCompressor
	Posts    RoomPosts
	Series   RoomSeries
	Diaries  RoomDiaries
	// IsAdmin 判断用户能否进入后台。
	IsAdmin func(*domainuser.User) bool
	// CanRedact 判断用户能否撤回别人的聊天消息，与删除消息的接口要求相同。
	CanRedact func(*domainuser.User) bool
}

// Accounts 管理 MofuBot 使用的自动账号。
type Accounts interface {
	FindByUserID(ctx context.Context, userID shared.ID) (*domainchat.Bot, error)
	GetBot(ctx context.Context, id shared.ID) (appchat.BotDTO, error)
	CreateBot(ctx context.Context, in appchat.CreateBotInput) (appchat.BotDTO, error)
	UpdateBot(ctx context.Context, in appchat.UpdateBotInput) (appchat.BotDTO, error)
}

type RoomUsers interface {
	FindByUsername(ctx context.Context, username domainuser.Username) (*domainuser.User, error)
	FindByIDs(ctx context.Context, ids []shared.ID) ([]*domainuser.User, error)
}

type RoomMembers interface {
	FindByIDForMember(ctx context.Context, conversationID, userID shared.ID) (*domainchat.Conversation, error)
	ListMembers(ctx context.Context, conversationID shared.ID, includeInactive bool) ([]*domainchat.Member, error)
	FindMember(ctx context.Context, conversationID, userID shared.ID) (*domainchat.Member, error)
	FindMessage(ctx context.Context, conversationID, messageID shared.ID) (*domainchat.Message, error)
}

type RoomChat interface {
	SendBotMessage(ctx context.Context, in appchat.SendMessageInput) (appchat.MessageDTO, error)
	SetTyping(ctx context.Context, in appchat.SetTypingInput) error
	SaveBotReply(ctx context.Context, in appchat.BotReplyInput) error
	// SetBotQueue 保存排队等它回应的消息。
	SetBotQueue(ctx context.Context, botUserID, conversationID shared.ID, messageIDs []shared.ID) error
}

type RoomTweets interface {
	GetByID(ctx context.Context, id string) (apptweet.TweetDTO, error)
	GetComment(ctx context.Context, id string) (apptweet.CommentDTO, error)
	CreateComment(ctx context.Context, in apptweet.CreateCommentInput) (apptweet.CommentDTO, error)
	Create(ctx context.Context, in apptweet.CreateInput) (apptweet.TweetDTO, error)
}

type RoomPosts interface {
	Create(ctx context.Context, in apppost.CreateInput) (apppost.PostDTO, error)
	Publish(ctx context.Context, id string) error
	Delete(ctx context.Context, id string) error
}

type RoomSeries interface {
	ListAdmin(ctx context.Context, page, limit int) ([]appseries.SeriesAdminDTO, int64, error)
	Create(ctx context.Context, in appseries.CreateInput) (appseries.SeriesAdminDTO, error)
	Update(ctx context.Context, id string, in appseries.UpdateInput) (appseries.SeriesAdminDTO, error)
	AttachChapters(ctx context.Context, seriesID string, in appseries.AttachInput) (appseries.SeriesDetailDTO, error)
}

type RoomDiaries interface {
	Create(ctx context.Context, in appdiary.CreateInput) (appdiary.DiaryDTO, error)
}

type RoomMedia interface {
	SaveBotMedia(ctx context.Context, in appmedia.SaveBotMediaInput) (appmedia.BotMediaDTO, error)
	SaveBotVoice(ctx context.Context, in appmedia.SaveBotMediaInput) (appmedia.BotMediaDTO, error)
	SaveBotFile(ctx context.Context, in appmedia.SaveBotMediaInput) (appmedia.BotMediaDTO, error)
	SaveBotTweetImage(ctx context.Context, in appmedia.SaveBotMediaInput) (appmedia.BotMediaDTO, error)
	SavePostImage(ctx context.Context, in appmedia.SavePostImageInput) (appmedia.BotMediaDTO, error)
}

type ImageReader interface {
	// DataURL 读取站内图片和其他站点成员发来的图片，读不到时返回空。
	DataURL(ctx context.Context, address string) string
	// VoiceURL 读取同样来源的语音，读不到时返回空。
	VoiceURL(ctx context.Context, address, mime string) string
	// FileURL 读取聊天文件（本站私密聊天文件或跨站群聊文件），超过上限或读不到时返回空。
	FileURL(ctx context.Context, botID, roomID, messageID, mediaID shared.ID, address, name, mime string) string
}

type PictureCompressor interface {
	// Compress 返回更适合传输的图片，出错时返回的仍是可用的原图。
	Compress(ctx context.Context, mime string, data []byte) (string, []byte, error)
	// CompressVoice 把 wav 转为 mp3，出错时返回的仍是可用的原文件。
	CompressVoice(ctx context.Context, mime string, data []byte) (string, []byte, error)
}

// Rooms 让 MofuBot 以自动账号的身份参与聊天室与推文评论。
//
// 只转交该账号是成员的聊天室，以及公开推文下与它有关的评论。
type Rooms struct {
	RoomPorts
	client   Client
	username string
	// called 匹配推文正文中对它的 @。
	called   *regexp.Regexp
	incoming *lanes
	outgoing *lanes
	// avatar 是上一次换上的头像，只在 Introduce 排队的任务里读写。
	avatar string
	// 跨站端口在没有接入 Kizuna 时为 nil。
	peers      PeerRooms
	cards      PeerCards
	sites      PeerSites
	pauses     PeerGrantPauses
	guardTasks GuardTaskPort
	// reactionMu 保护站点可用消息回应表情目录（EmojiID <-> 标签）。
	reactionMu        sync.RWMutex
	reactionByKey     map[string]int32
	reactionLabelByID map[int32]string
	// later 过一段时间再执行，测试时换成立即执行。
	later func(time.Duration, func())
}

func NewRooms(client Client, username string, ports RoomPorts) *Rooms {
	rooms := &Rooms{
		RoomPorts: ports, client: client, username: username,
		called: regexp.MustCompile(`(?i)@` + regexp.QuoteMeta(username) + `(?:[^a-z0-9_-]|$)`),

		later: func(d time.Duration, f func()) { time.AfterFunc(d, f) },
		incoming: newLanes(roomLanes, roomQueue, func(_ string, err error) {
			if !errors.Is(err, ErrChatDisabled) {
				log.Warn().Err(err).Msg("为 MofuBot 转交消息或更新账号失败")
			}
		}),
		outgoing: newLanes(roomLanes, roomQueue, func(room string, err error) {
			log.Warn().Err(err).Str("room_id", room).Msg("MofuBot 发言失败")
		}),
	}
	if gtc, ok := client.(GuardTaskClient); ok {
		rooms.guardTasks = clientGuardTasks{client: gtc}
	}
	return rooms
}

var (
	_ appchat.MessageObserver          = (*Rooms)(nil)
	_ appchat.MemberModerationObserver = (*Rooms)(nil)
	_ appchat.MessageReactionObserver  = (*Rooms)(nil)
	_ appchat.BotReplyControl          = (*Rooms)(nil)
)

func (r *Rooms) run(ctx context.Context) {
	if err := r.prepare(ctx); err != nil && ctx.Err() == nil {
		log.Warn().Err(err).Str("username", r.username).Msg("准备 MofuBot 账号失败，暂时不能在聊天室发言")
	}
	var workers sync.WaitGroup
	defer workers.Wait()
	r.incoming.start(ctx, &workers)
	r.outgoing.start(ctx, &workers)
	<-ctx.Done()
	r.incoming.stop()
	r.outgoing.stop()
}

// enqueue 排队转交消息或更新账号，key 相同的按顺序执行。
func (r *Rooms) enqueue(key string, task func(context.Context) error) {
	if !r.incoming.add(key, task) {
		log.Warn().Msg("MofuBot 消息积压过多，丢弃新消息")
	}
}

// Deliver 发出 MofuBot 的一条消息，同一个聊天室按收到的顺序执行。
func (r *Rooms) Deliver(out Outgoing) {
	if !r.outgoing.add(out.RoomID, func(ctx context.Context) error { return r.send(ctx, out) }) {
		log.Warn().Str("room_id", out.RoomID).Msg("MofuBot 发言积压过多，丢弃新消息")
	}
}

// Introduce 把自动账号的名字和头像换成 MofuBot 现在的人设。账号已停用时不改。
func (r *Rooms) Introduce(profile Profile) {
	r.enqueue("", func(ctx context.Context) error {
		bot, err := r.account(ctx)
		if err != nil || bot == nil {
			return err
		}
		in := AccountInput{}
		if profile.Name != "" && profile.Name != bot.Name() {
			in.Name = &profile.Name
		}
		// 人设没有头像或头像在别的网站上时，保留管理员设置的那张。
		if profile.Avatar != r.avatar && strings.HasPrefix(profile.Avatar, "data:image/") {
			file, err := attachment(ctx, bot, profile.Avatar, r.Pictures.Compress)
			if err != nil {
				return err
			}
			saved, err := r.Media.SaveBotMedia(ctx, file)
			if err != nil {
				return err
			}
			in.AvatarID = &saved.ID
		}
		if in.Name == nil && in.AvatarID == nil {
			return nil
		}
		if _, err := r.UpdateAccount(ctx, in); err != nil {
			return err
		}
		r.avatar = profile.Avatar
		return nil
	})
}

// account 返回可用的自动账号，没有时返回 nil。
func (r *Rooms) account(ctx context.Context) (*domainchat.Bot, error) {
	_, bot, err := r.identity(ctx)
	if errors.Is(err, errUsernameTaken) {
		return nil, nil
	}
	if err != nil || bot == nil || !bot.IsEnabled() {
		return nil, err
	}
	return bot, nil
}

// prepare 确保自动账号存在，让管理员可以把它加进频道。
func (r *Rooms) prepare(ctx context.Context) error {
	bot, err := r.account(ctx)
	if err == nil && bot == nil {
		return errors.New("用户名被其他账号占用，或账号已停用")
	}
	return err
}

// member 返回自动账号，它不在会话中或被禁言时返回 nil。
func (r *Rooms) member(ctx context.Context, conversationID shared.ID) (*domainchat.Bot, error) {
	bot, err := r.account(ctx)
	if err != nil || bot == nil {
		return nil, err
	}
	member, err := r.Members.FindMember(ctx, conversationID, bot.UserID())
	if shared.IsDomainError(err, shared.CodeNotFound) || (err == nil && (!member.IsActive() || member.IsSilenced())) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return bot, nil
}

type peerReadOnlyChecker interface {
	IsReadOnly(ctx context.Context, room shared.ID) (bool, error)
}

func isMemberSilenced(member *domainchat.Member, now time.Time) bool {
	if !member.IsSilenced() {
		return false
	}
	until := member.SilencedUntil()
	return until == nil || until.After(now)
}

// CheckAccess 核对一个用户现在能否看与管理指定聊天室，不缓存结果。
// 聊天室不存在、已归档/只读、自动账号不在其中或用户已离开/被禁言时均返回 Access=false，不区分具体原因。
func (r *Rooms) CheckAccess(ctx context.Context, req RoomRequest) RoomResult {
	roomID, err := shared.ParseID(req.RoomID)
	if err != nil {
		return RoomResult{}
	}
	userID, err := shared.ParseID(req.UserID)
	if err != nil {
		return RoomResult{}
	}
	bot, err := r.member(ctx, roomID)
	if err != nil {
		return RoomResult{Error: &ResultError{Code: "internal", Message: "暂时无法核对聊天室成员"}}
	}
	if bot == nil {
		return RoomResult{}
	}
	member, err := r.Members.FindMember(ctx, roomID, userID)
	if shared.IsDomainError(err, shared.CodeNotFound) {
		return RoomResult{}
	}
	if err != nil {
		return RoomResult{Error: &ResultError{Code: "internal", Message: "暂时无法核对聊天室成员"}}
	}
	if member == nil || !member.IsActive() || isMemberSilenced(member, time.Now()) {
		return RoomResult{}
	}
	conv, err := r.Members.FindByIDForMember(ctx, roomID, userID)
	if shared.IsDomainError(err, shared.CodeNotFound) || shared.IsDomainError(err, shared.CodeForbidden) {
		return RoomResult{}
	}
	if err != nil {
		return RoomResult{Error: &ResultError{Code: "internal", Message: "暂时无法读取聊天室信息"}}
	}
	if conv == nil || conv.IsArchived() {
		return RoomResult{}
	}
	if conv.Kind() == domainchat.ConversationRoom && r.peers != nil {
		if checker, ok := r.peers.(peerReadOnlyChecker); ok {
			readOnly, err := checker.IsReadOnly(ctx, roomID)
			if err != nil {
				return RoomResult{Error: &ResultError{Code: "internal", Message: "暂时无法核对聊天室状态"}}
			}
			if readOnly {
				return RoomResult{}
			}
		}
	}
	var manage bool
	switch conv.Kind() {
	case domainchat.ConversationRoom:
		manage = member.Role().IsAdmin()
	case domainchat.ConversationChannel:
		if r.IsAdmin != nil && r.Users != nil {
			users, err := r.Users.FindByIDs(ctx, []shared.ID{userID})
			if err != nil {
				return RoomResult{Error: &ResultError{Code: "internal", Message: "暂时无法核对管理员权限"}}
			}
			if len(users) > 0 {
				manage = r.IsAdmin(users[0])
			}
		}
	}
	name := conv.Title()
	if name == "" && conv.Kind() == domainchat.ConversationDirect {
		name = "私聊"
	}
	return RoomResult{Access: true, Manage: manage, Name: clip(name, 200)}
}

// MessageSaved 见 appchat.MessageObserver。
func (r *Rooms) MessageSaved(conversation *domainchat.Conversation, message appchat.MessageDTO, mentioned []shared.ID, edited bool) {
	if message.Type == string(domainchat.MessageSystem) {
		return
	}
	id, title, direct := conversation.ID(), conversation.Title(), conversation.Kind() == domainchat.ConversationDirect
	if message.Card != nil && message.Card.Content.Result != nil && r.cards != nil {
		task := laneTask{drain: true, run: r.finishPeerCard(id.String(), *message.Card)}
		if !r.incoming.push(id.String(), task) {
			log.Warn().Str("card_id", message.Card.ID).Msg("MofuBot 未能接收跨站卡片答复")
		}
	}
	r.enqueue(id.String(), func(ctx context.Context) error {
		bot, err := r.member(ctx, id)
		if err != nil || bot == nil {
			return err
		}
		self := message.Sender.ID == bot.UserID().String()
		in := Incoming{Room: Room{ID: id.String(), Name: title, Direct: direct}, Message: Message{
			ID: message.ID, Sender: Sender{ID: message.Sender.ID, Name: message.Sender.DisplayName, Automated: message.Sender.IsBot && !self, Self: self},
			Text: messageText(message),
		}}
		if self {
			in.Message.Text = withoutLink(in.Message.Text)
		}
		if direct && !self {
			in.Room.Name = message.Sender.DisplayName
		}
		if in.Message.SentAt, err = time.Parse(time.RFC3339Nano, message.CreatedAt); err != nil {
			return err
		}
		if message.ReplyTo != nil {
			in.Message.ReplyTo, in.Message.Quote = message.ReplyTo.ID, r.quoted(ctx, message.ReplyTo, bot.UserID())
		}
		for _, user := range mentioned {
			in.Message.Mentioned = in.Message.Mentioned || user.Equal(bot.UserID())
		}
		if !message.Sender.IsBot {
			for _, media := range message.Media {
				if message.Type == string(domainchat.MessageVoice) && appchat.FederationAudioMIME(media.MIMEType) {
					in.Message.Voice = r.Images.VoiceURL(ctx, media.URL, appchat.NormalizeFederationMIME(media.MIMEType))
				}
				if image := r.image(ctx, media); image != "" && len(in.Message.Images) < 4 {
					in.Message.Images = append(in.Message.Images, image)
				}
			}
		}
		if !self && message.Type == string(domainchat.MessageFile) && r.Images != nil {
			msgID, msgErr := shared.ParseID(message.ID)
			if msgErr != nil {
				msgID = shared.ID{}
			}
			for _, media := range message.Media {
				if len(in.Message.Files) >= 4 {
					break
				}
				var mediaID shared.ID
				if media.ID != "" {
					mediaID, _ = shared.ParseID(media.ID)
				}
				if data := r.Images.FileURL(ctx, bot.UserID(), id, msgID, mediaID, media.URL, media.Name, media.MIMEType); data != "" {
					name := media.Name
					if name == "" {
						name = "file"
					}
					in.Message.Files = append(in.Message.Files, File{Name: name, Data: data})
				}
			}
		}
		if in.Message.Text == "" {
			return nil // 正在生成的自动回复还没有正文
		}
		if !message.Sender.IsBot {
			if in.Message.Sender.Admin, err = r.allowed(ctx, message.Sender.ID, r.IsAdmin); err != nil {
				return err
			}
		}
		var hostErr error
		if r.peers != nil && !direct {
			lookup, cancel := context.WithTimeout(ctx, peerLookup)
			in.Peer, hostErr = r.peers.Host(lookup, id)
			cancel()
		}
		// 其他站点只认 @ 它或回复它的消息，其余的附上也用不了。
		// 私聊里仅为具备跨群指挥资格的用户附上私聊指令工具，不修改人设提示词。
		if !message.Sender.IsBot && !edited {
			if direct {
				if r.hasDirectAccess(ctx, bot.UserID(), message.Sender.ID) {
					in.Functions = directFunctions()
				}
			} else if in.Message.Mentioned || (in.Message.Quote != nil && in.Message.Quote.Self) {
				switch {
				case hostErr != nil:
					in.FunctionNotes = "无法核实群所属站点，暂不提供群操作。"
				case in.Peer != "":
					in.Functions, in.FunctionNotes = r.peerFunctions(ctx, id, bot.UserID(), in.Peer, message.Sender.ID, in.Message.Sender.Admin)
				default:
					if in.Functions, err = r.localRoomFunctions(ctx, conversation, message.Sender.ID); err != nil {
						return err
					}
				}
			}
		}
		return r.client.Chat(ctx, in)
	})
}

// Commands 列出自动账号在会话里接受的命令，其他机器人返回空。viewer 为 nil 时只列普通成员可用的。
func (r *Rooms) Commands(ctx context.Context, conversation *domainchat.Conversation, bot, viewer *domainuser.User) ([]appchat.BotCommand, error) {
	account, err := r.member(ctx, conversation.ID())
	if err != nil || account == nil || !account.UserID().Equal(bot.GetID()) {
		return nil, err
	}
	list, err := r.client.ChatCommands(ctx, CommandsRequest{
		Room:  Room{ID: conversation.ID().String(), Name: conversation.Title(), Direct: conversation.Kind() == domainchat.ConversationDirect},
		Admin: viewer != nil && r.IsAdmin(viewer),
	})
	if errors.Is(err, ErrChatDisabled) {
		return nil, nil
	}
	return list, err
}

// allowed 按编号查出用户，再用 check 判断。
func (r *Rooms) allowed(ctx context.Context, id string, check func(*domainuser.User) bool) (bool, error) {
	userID, err := shared.ParseID(id)
	if err != nil {
		return false, nil
	}
	users, err := r.Users.FindByIDs(ctx, []shared.ID{userID})
	return len(users) == 1 && check(users[0]), err
}

func (r *Rooms) image(ctx context.Context, media appchat.MediaDTO) string {
	// 文件消息里的图片只能下载，没有可公开读取的地址。
	if media.Name != "" || !strings.HasPrefix(media.MIMEType, "image/") {
		return ""
	}
	return r.Images.DataURL(ctx, media.URL)
}

// MessageRemoved 见 appchat.MessageObserver。
func (r *Rooms) MessageRemoved(conversationID, messageID shared.ID) {
	r.enqueue(conversationID.String(), func(ctx context.Context) error {
		bot, err := r.member(ctx, conversationID)
		if err != nil || bot == nil {
			return err
		}
		return r.client.Chat(ctx, Incoming{Room: Room{ID: conversationID.String()}, Message: Message{ID: messageID.String(), Deleted: true}})
	})
}

var (
	userMention = regexp.MustCompile(`@\(([a-zA-Z0-9_-]{3,32}):([0-9a-fA-F-]{36}|all)\)`)
	customEmoji = regexp.MustCompile(`\[([^\[\]:]+):[0-9a-fA-F-]{36}\]`)
	outMention  = regexp.MustCompile(`<@([0-9a-fA-F-]{36})>`)
)

// messageText 把站内消息写成模型能读懂的文字。
func messageText(m appchat.MessageDTO) string {
	text := userMention.ReplaceAllStringFunc(m.Content, func(token string) string {
		if user, ok := m.Mentions[token]; ok {
			return "@" + user.DisplayName
		}
		if match := userMention.FindStringSubmatch(token); match[2] != "all" {
			return "@" + match[1]
		}
		return "@所有人"
	})
	text = strings.TrimSpace(customEmoji.ReplaceAllString(text, "[$1]"))
	note := ""
	switch {
	case m.IsDeleted:
		return ""
	case m.Poll != nil:
		note = "（发起了投票）"
	case m.SharedTweet != nil && !m.SharedTweet.IsDeleted:
		note = "（分享了推文：" + clip(m.SharedTweet.Content, 300) + "）"
	case m.MusicShare != nil:
		note = "（分享了歌曲《" + m.MusicShare.Title + "》）"
	case m.Type == string(domainchat.MessageImage):
		note = "（发了图片）"
	case m.Type == string(domainchat.MessageVideo):
		note = "（发了视频）"
	case m.Type == string(domainchat.MessageVoice):
		note = "（发了语音）"
	case m.Type == string(domainchat.MessageFile):
		note = "（发了文件）"
		if len(m.Media) > 0 && m.Media[0].Name != "" {
			note = "（发了文件：" + clip(m.Media[0].Name, 120) + "）"
		}
	}
	return clip(text+note, maxIncoming)
}

// quoted 转述被回复的消息，已删除的不转述；同时把被引用正文里的 @(username:uuid) 解析为显示名。
func (r *Rooms) quoted(ctx context.Context, reply *appchat.MessageReferenceDTO, bot shared.ID) *Quote {
	of := appchat.MessageDTO{Type: reply.Type, Content: reply.Content, IsDeleted: reply.IsDeleted}
	if r != nil && r.Users != nil && strings.Contains(reply.Content, "@(") {
		var ids []shared.ID
		for _, match := range userMention.FindAllStringSubmatch(reply.Content, -1) {
			if match[2] != "all" {
				if id, err := shared.ParseID(match[2]); err == nil {
					ids = append(ids, id)
				}
			}
		}
		if len(ids) > 0 {
			if users, err := r.Users.FindByIDs(ctx, ids); err == nil && len(users) > 0 {
				byID := make(map[string]*domainuser.User, len(users))
				for _, u := range users {
					byID[u.GetID().String()] = u
				}
				mentions := make(map[string]appchat.UserDTO)
				for _, match := range userMention.FindAllStringSubmatch(reply.Content, -1) {
					if u, ok := byID[match[2]]; ok {
						mentions[match[0]] = appchat.UserDTO{ID: u.GetID().String(), Username: u.Username().String(), DisplayName: displayName(u)}
					}
				}
				of.Mentions = mentions
			}
		}
	}
	if reply.Media != nil {
		of.Media = []appchat.MediaDTO{*reply.Media}
	}
	text := messageText(of)
	switch domainchat.MessageType(reply.Type) {
	case domainchat.MessageMusicShare:
		text += "（分享了歌曲）"
	case domainchat.MessageTweetShare:
		text += "（分享了推文）"
	}
	if text == "" || reply.IsDeleted {
		return nil
	}
	return &Quote{Name: reply.Sender.DisplayName, Text: text, Self: reply.Sender.ID == bot.String()}
}

func clip(text string, limit int) string {
	if runes := []rune(text); len(runes) > limit {
		return string(runes[:limit])
	}
	return text
}

// HandleEvent 订阅推文事件：评论了 MofuBot 的推文、回复了它的评论，或在正文里 @ 它时转交。
func (r *Rooms) HandleEvent(_ context.Context, event shared.DomainEvent) error {
	switch e := event.(type) {
	case domaintweet.TweetCreated:
		r.enqueue(tweetRoom+event.AggregateID().String(), func(ctx context.Context) error {
			bot, err := r.account(ctx)
			if err != nil || bot == nil || e.AuthorID.Equal(bot.UserID()) {
				return err
			}
			tweet, err := r.Tweets.GetByID(ctx, e.AggregateID().String())
			if err != nil || !r.called.MatchString(tweet.Content) {
				return ignoreMissing(err)
			}
			message := r.tweet(ctx, tweet, bot)
			message.Mentioned = true
			return r.client.Chat(ctx, Incoming{Room: commentRoom(tweet), Message: message})
		})
	case domaintweet.TweetCommented:
		r.enqueue(tweetRoom+event.AggregateID().String(), func(ctx context.Context) error {
			bot, err := r.account(ctx)
			if err != nil || bot == nil || e.ActorID.Equal(bot.UserID()) {
				return err
			}
			comment, err := r.Tweets.GetComment(ctx, e.CommentID.String())
			if err != nil {
				return ignoreMissing(err)
			}
			if !e.TweetAuthorID.Equal(bot.UserID()) && (e.RepliedToAuthorID == nil || !e.RepliedToAuthorID.Equal(bot.UserID())) && !r.called.MatchString(comment.Body) {
				return nil
			}
			return r.forwardComment(ctx, e.AggregateID().String(), comment, bot)
		})
	}
	return nil
}

// forwardComment 连同推文正文和上一条评论一起转交，让 MofuBot 看得懂在说什么。
func (r *Rooms) forwardComment(ctx context.Context, tweetID string, comment apptweet.CommentDTO, bot *domainchat.Bot) error {
	// 这里没有登录用户，读不到隐藏的推文，因此只会转交公开内容。
	tweet, err := r.Tweets.GetByID(ctx, tweetID)
	if err != nil {
		return ignoreMissing(err)
	}
	messages := []Message{r.tweet(ctx, tweet, bot)}
	if comment.ParentID != "" {
		if parent, err := r.Tweets.GetComment(ctx, comment.ParentID); err == nil {
			messages = append(messages, r.comment(parent, bot))
		}
	}
	message := r.comment(comment, bot)
	message.Mentioned = true
	if !message.Sender.Automated {
		if message.Sender.Admin, err = r.allowed(ctx, message.Sender.ID, r.IsAdmin); err != nil {
			return err
		}
	}
	for _, m := range append(messages, message) {
		if err := r.client.Chat(ctx, Incoming{Room: commentRoom(tweet), Message: m}); err != nil {
			return err
		}
	}
	return nil
}

func commentRoom(tweet apptweet.TweetDTO) Room {
	return Room{ID: tweetRoom + tweet.ID, Name: tweet.Author.Username + " 的推文", Comments: true}
}

func (r *Rooms) tweet(ctx context.Context, t apptweet.TweetDTO, bot *domainchat.Bot) Message {
	m := Message{ID: t.ID, Sender: r.author(t.Author, bot), Text: tweetText(t.Content), SentAt: parseTime(t.CreatedAt)}
	for _, image := range t.Images {
		if data := r.Images.DataURL(ctx, image.URL); data != "" && len(m.Images) < 4 {
			m.Images = append(m.Images, data)
		}
	}
	return m
}

func tweetText(content string) string {
	if text := clip(strings.TrimSpace(customEmoji.ReplaceAllString(content, "[$1]")), maxIncoming); text != "" {
		return text
	}
	return "（发了图片）"
}

// ignoreMissing 推文或评论在处理前已经删除时不算错误。
func ignoreMissing(err error) error {
	if shared.IsDomainError(err, shared.CodeNotFound) {
		return nil
	}
	return err
}

func (r *Rooms) comment(c apptweet.CommentDTO, bot *domainchat.Bot) Message {
	return Message{ID: c.ID, Sender: r.author(c.Author, bot), Text: tweetText(c.Body), ReplyTo: c.ParentID, SentAt: parseTime(c.CreatedAt)}
}

func (r *Rooms) author(a apptweet.AuthorDTO, bot *domainchat.Bot) Sender {
	self := a.ID == bot.UserID().String()
	return Sender{ID: a.ID, Name: a.Username, Self: self, Automated: a.IsBot && !self}
}

func (r *Rooms) send(ctx context.Context, out Outgoing) error {
	if id, ok := strings.CutPrefix(out.RoomID, tweetRoom); ok {
		return r.sendComment(ctx, id, out)
	}
	conversationID, err := shared.ParseID(out.RoomID)
	if err != nil {
		return err
	}
	bot, err := r.member(ctx, conversationID)
	if err != nil || bot == nil {
		return err
	}
	if out.Typing {
		return r.Chat.SetTyping(ctx, appchat.SetTypingInput{UserID: bot.UserID(), ConversationID: conversationID, IsTyping: true})
	}
	if out.Reaction != nil {
		return r.sendReaction(ctx, bot, conversationID, *out.Reaction)
	}
	if out.Queue != nil {
		ids := make([]shared.ID, 0, len(out.Queue.MessageIDs))
		for _, raw := range out.Queue.MessageIDs {
			if id, err := shared.ParseID(raw); err == nil {
				ids = append(ids, id)
			}
		}
		return r.Chat.SetBotQueue(ctx, bot.UserID(), conversationID, ids)
	}
	in := appchat.SendMessageInput{UserID: bot.UserID(), ConversationID: conversationID, Type: domainchat.MessageText, IdempotencyKey: messageID(out.ID)}
	if out.ReplyTo != "" {
		if in.ReplyToID, err = shared.ParseID(out.ReplyTo); err != nil {
			return err
		}
	}
	if out.Card != nil {
		if err := setCard(&in, *out.Card); err != nil {
			return err
		}
		_, err = r.Chat.SendBotMessage(ctx, in)
		return err
	}
	if out.File != nil {
		err := r.sendFile(ctx, bot, in, out)
		if err == nil {
			return nil
		}
		in.Type = domainchat.MessageText
		in.MediaIDs = nil
		in.Content = "（文件没有发出来）"
		var de *shared.DomainError
		if errors.As(err, &de) && de.Code == shared.CodeBadRequest && de.Message != "" {
			in.Content = "（文件没有发出来：" + de.Message + "）"
		}
		_, notice := r.Chat.SendBotMessage(ctx, in)
		return errors.Join(err, notice)
	}
	if out.Sticker+out.Image+out.Voice != "" {
		err := r.sendMedia(ctx, bot, in, out)
		if err == nil || out.Sticker != "" {
			return err
		}
		// 对方在等这张图或这段语音，不能什么也不说。
		in.Content = "（图片没有发出来）"
		if out.Voice != "" {
			in.Content = "（语音没有发出来）"
		}
		_, notice := r.Chat.SendBotMessage(ctx, in)
		return errors.Join(err, notice)
	}
	post := func(msg appchat.SendMessageInput) error {
		_, err := r.Chat.SendBotMessage(ctx, msg)
		return err
	}
	streaming := out.Process != nil && (out.Process.State == "working" || out.Process.State == "writing")
	if out.Process != nil {
		post = func(msg appchat.SendMessageInput) error {
			return r.Chat.SaveBotReply(ctx, botReply(msg, out.ID, *out.Process))
		}
	}
	formatMention := func(u *domainuser.User) string {
		return "@(" + u.Username().String() + ":" + u.GetID().String() + ")"
	}
	formatPlain := func(u *domainuser.User) string { return "@" + displayName(u) }
	sendWithFallback := func(base appchat.SendMessageInput, raw string, deliver func(appchat.SendMessageInput) error) (stopped bool, err error) {
		if base.Content, err = r.mentions(ctx, raw, formatMention); err != nil {
			return false, err
		}
		err = deliver(base)
		if shared.IsDomainError(err, shared.CodeConflict) {
			// 管理员已经删掉这条消息，立即终止，不再发出后续分片。
			return true, nil
		}
		if err != nil && (base.Content != raw || !base.ReplyToID.IsZero()) {
			// 被 @ 的人已经离开或原消息已经删除时，改成普通文字仅重试当前分片。
			base.ReplyToID = shared.ID{}
			if base.Content, err = r.mentions(ctx, raw, formatPlain); err == nil {
				err = deliver(base)
				if shared.IsDomainError(err, shared.CodeConflict) {
					return true, nil
				}
			}
		}
		return false, err
	}
	if streaming {
		_, err := sendWithFallback(in, out.Text, func(msg appchat.SendMessageInput) error {
			msg.Content = clip(msg.Content, domainchat.MaxMessageContentLength)
			return post(msg)
		})
		return err
	}
	rawChunks := r.splitRawChunksForLimit(ctx, out.Text, domainchat.MaxMessageContentLength, formatMention, formatPlain)
	stopped, err := sendWithFallback(in, rawChunks[0], func(msg appchat.SendMessageInput) error {
		return post(msg)
	})
	if err != nil || stopped {
		return err
	}
	for i := 1; i < len(rawChunks); i++ {
		next := in
		next.ReplyToID = shared.ID{}
		if next.IdempotencyKey != "" {
			next.IdempotencyKey = clip(next.IdempotencyKey+":part:"+strconv.Itoa(i), domainchat.MaxIdempotencyKeyLength)
		}
		stopped, err := sendWithFallback(next, rawChunks[i], func(msg appchat.SendMessageInput) error {
			_, sendErr := r.Chat.SendBotMessage(ctx, msg)
			return sendErr
		})
		if err != nil || stopped {
			return err
		}
	}
	return nil
}

// splitRawChunksForLimit 按展开 mention 后的站内字符上限拆分原文，保证不截断 <@uuid> 标记且不静默丢尾。
func (r *Rooms) splitRawChunksForLimit(ctx context.Context, raw string, limit int, formats ...func(*domainuser.User) string) []string {
	pending := splitBotContent(raw, limit)
	var out []string
	exceeds := func(chunk string) bool {
		for _, format := range formats {
			expanded, err := r.mentions(ctx, chunk, format)
			if err == nil && utf8.RuneCountInString(expanded) > limit {
				return true
			}
		}
		return false
	}
	for len(pending) > 0 {
		chunk := pending[0]
		pending = pending[1:]
		if !exceeds(chunk) {
			out = append(out, chunk)
			continue
		}
		// 展开 mention 后超出上限时对当前分片继续二分（保护边界不切碎 <@uuid>）。
		runes := []rune(chunk)
		if len(runes) <= 1 {
			out = append(out, chunk)
			continue
		}
		halves := splitBotContent(chunk, max(len(runes)/2, 1))
		if len(halves) <= 1 {
			out = append(out, chunk)
			continue
		}
		pending = append(halves, pending...)
	}
	if len(out) == 0 {
		return []string{raw}
	}
	return out
}

// splitBotContent 按字符数上限切分超长机器人回复，尽量在换行边界切分且不切碎 <@uuid> 标记。
func splitBotContent(text string, limit int) []string {
	if limit <= 0 || utf8.RuneCountInString(text) <= limit {
		return []string{text}
	}
	var out []string
	runes := []rune(text)
	for len(runes) > limit {
		cut := limit
		for i := limit; i > limit/2; i-- {
			if runes[i-1] == '\n' {
				cut = i
				break
			}
		}
		// 避免把 <@uuid> 提及标记切在中间。
		for j := cut - 1; j >= max(cut-40, 0); j-- {
			if runes[j] == '>' {
				break
			}
			if runes[j] == '<' && j+1 < len(runes) && runes[j+1] == '@' {
				if j > 0 {
					cut = j
				} else {
					for k := cut; k < min(len(runes), 40); k++ {
						if runes[k] == '>' {
							cut = k + 1
							break
						}
					}
				}
				break
			}
		}
		part := strings.TrimRight(string(runes[:cut]), "\n")
		if part != "" {
			out = append(out, part)
		}
		runes = runes[cut:]
	}
	if rest := strings.TrimLeft(string(runes), "\n"); rest != "" {
		out = append(out, rest)
	}
	if len(out) == 0 {
		return []string{text}
	}
	return out
}

// sendMedia 保存并发出表情、图片或语音。
func (r *Rooms) sendMedia(ctx context.Context, bot *domainchat.Bot, in appchat.SendMessageInput, out Outgoing) error {
	in.Type = domainchat.MessageImage
	address, prepare, save := out.Sticker+out.Image, r.Pictures.Compress, r.Media.SaveBotMedia
	if out.Voice != "" {
		address, in.Type, in.Content = out.Voice, domainchat.MessageVoice, out.Text
		prepare, save = r.Pictures.CompressVoice, r.Media.SaveBotVoice
	}
	file, err := attachment(ctx, bot, address, prepare)
	if err != nil {
		return err
	}
	saved, err := save(ctx, file)
	if err != nil {
		return err
	}
	media, err := shared.ParseID(saved.ID)
	if err != nil {
		return err
	}
	in.MediaIDs, in.Sticker = []shared.ID{media}, out.Sticker != ""
	_, err = r.Chat.SendBotMessage(ctx, in)
	return err
}

// sendFile 校验并保存 MofuBot 发出的文件附件，再作为聊天文件消息发送。
func (r *Rooms) sendFile(ctx context.Context, bot *domainchat.Bot, in appchat.SendMessageInput, out Outgoing) error {
	head, encoded, ok := strings.Cut(out.File.Data, ";base64,")
	if !ok || !strings.HasPrefix(head, "data:") {
		return shared.BadRequest("文件格式不正确")
	}
	mimeType, _, _ := strings.Cut(strings.TrimPrefix(head, "data:"), ";")
	data, err := io.ReadAll(io.LimitReader(base64.NewDecoder(base64.StdEncoding, strings.NewReader(encoded)), maxOutgoingFileSize+1))
	if err != nil {
		return shared.BadRequest("文件内容无法解码")
	}
	if len(data) == 0 || len(data) > maxOutgoingFileSize {
		return shared.BadRequest("文件不能为空，且不能超过 10MB")
	}
	saved, err := r.Media.SaveBotFile(ctx, appmedia.SaveBotMediaInput{
		OwnerID:      bot.UserID(),
		OriginalName: out.File.Name,
		MIMEType:     strings.TrimSpace(mimeType),
		Data:         data,
	})
	if err != nil {
		return err
	}
	mediaID, err := shared.ParseID(saved.ID)
	if err != nil {
		return err
	}
	in.Type = domainchat.MessageFile
	in.MediaIDs = []shared.ID{mediaID}
	if strings.TrimSpace(out.Text) != "" {
		if in.Content, err = r.mentions(ctx, out.Text, func(u *domainuser.User) string {
			return "@(" + u.Username().String() + ":" + u.GetID().String() + ")"
		}); err != nil {
			return err
		}
	}
	_, err = r.Chat.SendBotMessage(ctx, in)
	return err
}

// botReply 把还在写的发言换成站内的格式。
func botReply(in appchat.SendMessageInput, id string, p Process) appchat.BotReplyInput {
	status := domainchat.BotReplyFailed
	switch p.State {
	case "working":
		status = domainchat.BotReplyThinking
	case "writing":
		status = domainchat.BotReplyStreaming
	case "done":
		status = domainchat.BotReplyCompleted
	}
	steps := make([]domainchat.BotToolCall, len(p.Steps))
	for i, s := range p.Steps {
		step := domainchat.BotToolCall{ID: s.ID, Name: s.Title, Icon: s.Icon, Detail: s.Detail, Text: s.Text, Sources: s.Sources, DurationMS: s.MS, Output: s.Output, Omitted: s.Omitted, Files: s.Files, Attachments: s.Attachments}
		if s.Kind == domainchat.BotStepThink {
			step.Kind, step.Name = domainchat.BotStepThink, "思考"
		}
		step.Status, step.Error = stepStatus(s.Status)
		for _, t := range s.Tasks {
			status, _ := stepStatus(t.Status)
			step.Tasks = append(step.Tasks, domainchat.BotStepTask{Title: t.Title, Status: status, Note: t.Note, DurationMS: t.MS})
		}
		for _, item := range s.Plan {
			var status domainchat.BotToolCallStatus
			if item.Status != "" {
				status, _ = stepStatus(item.Status)
			}
			step.Plan = append(step.Plan, domainchat.BotPlanItem{Title: item.Title, Status: status})
		}
		steps[i] = step
	}
	return appchat.BotReplyInput{
		UserID: in.UserID, ConversationID: in.ConversationID, ReplyToID: in.ReplyToID, IdempotencyKey: in.IdempotencyKey,
		Content: in.Content, Steps: steps, Status: status,
		Details: domainchat.BotReplyDetails{
			Reference: id, Model: p.Model, Tokens: p.Tokens, DurationMS: p.MS, StoppedByUser: p.StoppedByUser, Problem: p.Problem, Reason: p.Reason, ResetsAt: p.ResetsAt,
			Choices: p.Choices, Approval: p.Approval, Picks: p.Picks,
		},
	}
}

// StopReply 见 appchat.BotReplyControl。
func (r *Rooms) StopReply(ctx context.Context, conversationID shared.ID, reference string) error {
	return r.client.StopChat(ctx, conversationID.String(), reference)
}

// DecideApproval 见 appchat.BotReplyControl。
func (r *Rooms) DecideApproval(ctx context.Context, conversationID, userID shared.ID, approvalID string, decision appchat.BotDecision) error {
	return r.client.DecideChat(ctx, approvalID, ChatDecision{RoomID: conversationID.String(), UserID: userID.String(), Decision: decision})
}

// AnswerNext 见 appchat.BotReplyControl。
func (r *Rooms) AnswerNext(ctx context.Context, conversationID, messageID shared.ID) error {
	return r.client.NextChat(ctx, conversationID.String(), messageID.String())
}

// stepStatus 返回步骤的阶段，没有成功时附带原因。
func stepStatus(status string) (domainchat.BotToolCallStatus, string) {
	switch status {
	case "running":
		return domainchat.BotToolCallRunning, ""
	case "ok":
		return domainchat.BotToolCallCompleted, ""
	case "rejected":
		return domainchat.BotToolCallFailed, "已取消"
	case "unknown":
		return domainchat.BotToolCallFailed, "结果未知"
	case "stopped":
		return domainchat.BotToolCallFailed, "停下了"
	default:
		return domainchat.BotToolCallFailed, "没有成功"
	}
}

// attachment 准备要保存的图片或语音，address 是 data URL。
func attachment(ctx context.Context, bot *domainchat.Bot, address string, prepare func(context.Context, string, []byte) (string, []byte, error)) (appmedia.SaveBotMediaInput, error) {
	mime, encoded, _ := strings.Cut(strings.TrimPrefix(address, "data:"), ";base64,")
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return appmedia.SaveBotMediaInput{}, err
	}
	if mime, data, err = prepare(ctx, mime, data); err != nil {
		log.Warn().Err(err).Msg("压缩 MofuBot 的附件失败，发送原文件")
	}
	return appmedia.SaveBotMediaInput{OwnerID: bot.UserID(), OriginalName: "mofubot." + strings.TrimPrefix(mime, "image/"), MIMEType: mime, Data: data}, nil
}

func (r *Rooms) sendComment(ctx context.Context, tweetID string, out Outgoing) error {
	if out.Text == "" {
		return nil // 评论区不显示输入状态，也不发表情图片
	}
	bot, err := r.account(ctx)
	if err != nil || bot == nil {
		return err
	}
	body, err := r.mentions(ctx, out.Text, func(u *domainuser.User) string { return "@" + displayName(u) })
	if err != nil {
		return err
	}
	in := apptweet.CreateCommentInput{TweetID: tweetID, AuthorID: bot.UserID().String(), Body: clip(body, domaintweet.MaxCommentBodyLen), CommentID: messageID(out.ID)}
	if out.ReplyTo != tweetID {
		in.ParentID = out.ReplyTo
	}
	_, err = r.Tweets.CreateComment(ctx, in)
	return err
}

// mentions 把协议中的 <@用户 ID> 换成站内写法，找不到的用户直接去掉。
func (r *Rooms) mentions(ctx context.Context, text string, format func(*domainuser.User) string) (string, error) {
	var ids []shared.ID
	for _, match := range outMention.FindAllStringSubmatch(text, -1) {
		if id, err := shared.ParseID(match[1]); err == nil {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return text, nil
	}
	users, err := r.Users.FindByIDs(ctx, ids)
	if err != nil {
		return "", err
	}
	return outMention.ReplaceAllStringFunc(text, func(token string) string {
		for _, u := range users {
			if u.GetID().String() == outMention.FindStringSubmatch(token)[1] {
				return format(u)
			}
		}
		return ""
	}), nil
}

// messageID 由发言编号得到固定的 UUID，重复投递时不会发出两条。
func messageID(id string) string { return uuid.NewSHA1(uuid.NameSpaceOID, []byte(id)).String() }

func displayName(u *domainuser.User) string {
	if name := u.DisplayName().String(); name != "" {
		return name
	}
	return u.Username().String()
}

func parseTime(value string) time.Time {
	t, _ := time.Parse(time.RFC3339Nano, value)
	return t
}
