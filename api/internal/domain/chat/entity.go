// Package chat 定义站内集中式聊天的领域模型。
package chat

import (
	"bytes"
	"strings"
	"time"

	"violet-api/internal/domain/shared"
)

// ConversationKind 会话形态。
type ConversationKind string

const (
	// ConversationDirect 一对一私聊。
	ConversationDirect ConversationKind = "direct"
	// ConversationRoom 私有多人房间。
	ConversationRoom ConversationKind = "room"
	// ConversationSaved 收藏，只有自己的会话。
	ConversationSaved ConversationKind = "saved"
	// ConversationChannel 公开频道：登录用户无需邀请即可加入，由站长创建与归档。
	ConversationChannel ConversationKind = "channel"
)

// IsValid 判断会话形态是否合法。
func (k ConversationKind) IsValid() bool {
	return k == ConversationDirect || k == ConversationRoom || k == ConversationChannel || k == ConversationSaved
}

// IsGroup 房间与频道都是多人会话，沿用房间的消息、回应与已读能力。
func (k ConversationKind) IsGroup() bool { return k == ConversationRoom || k == ConversationChannel }

// MemberRole 会话成员角色。
type MemberRole string

const (
	// MemberOwner 房主，可管理房间成员、管理员与名称。
	MemberOwner MemberRole = "owner"
	// MemberAdmin 房间管理员，可禁言或移出普通成员与机器人。
	MemberAdmin MemberRole = "admin"
	// MemberMember 普通成员。
	MemberMember MemberRole = "member"
)

// IsAdmin 判断成员是否具有房间管理权限（房主或管理员）。
func (r MemberRole) IsAdmin() bool {
	return r == MemberOwner || r == MemberAdmin
}

// MessageType 消息载体类型。
type MessageType string

const (
	// MessageText 文本消息。
	MessageText MessageType = "text"
	// MessageImage 图片消息。
	MessageImage MessageType = "image"
	// MessageVideo 视频消息。
	MessageVideo MessageType = "video"
	// MessageVoice 语音消息，正文是语音内容的文字，可以为空。
	MessageVoice MessageType = "voice"
	// MessageFile 文件消息，带一个只供下载的文件，正文是可选的说明。
	MessageFile MessageType = "file"
	// MessageSystem 群聊系统事件消息。
	MessageSystem MessageType = "system"
	// MessageTweetShare 推文分享消息（分享到聊天，见 CONTEXT.md「分享到聊天」词条）。
	MessageTweetShare MessageType = "tweet_share"
	// MessageMusicShare 保存发送时的歌曲资料快照。
	MessageMusicShare MessageType = "music_share"
)

// ChatEventType 聊天事件类型。
type ChatEventType string

const (
	// EventMessageCreated 新消息事件。
	EventMessageCreated ChatEventType = "message.created"
	// EventRoomInvited 房间邀请事件。
	EventRoomInvited ChatEventType = "room.invited"
	// EventConversationCreated 会话创建事件。私聊发起时通知对端刷新会话列表。
	EventConversationCreated ChatEventType = "conversation.created"
	// EventMemberChanged 成员变更事件。
	EventMemberChanged ChatEventType = "member.changed"
	// EventPinsUpdated 置顶消息变化事件，客户端重新读取置顶列表。
	EventPinsUpdated ChatEventType = "pins.updated"
	// EventMessageDeleted 消息被撤回或被管理员删除事件。
	EventMessageDeleted ChatEventType = "message.deleted"
	// EventMessageReactionUpdated 消息反应发生变化事件。
	EventMessageReactionUpdated ChatEventType = "message.reaction.updated"
	// EventMessageUpdated 消息被发送者编辑事件。
	EventMessageUpdated ChatEventType = "message.updated"
	// EventTypingUpdated 输入状态变化事件。不持久化、不参与 SSE 断线补发，
	// 与在线状态事件同属纯内存实时推送（见 CONTEXT.md「输入状态」词条）。
	EventTypingUpdated ChatEventType = "typing.updated"
	// EventPresenceUpdated 成员在线状态变化事件。与输入状态一样不持久化、不参与断线补发：
	// 在线是瞬态事实，客户端重连后以成员列表对账。
	EventPresenceUpdated ChatEventType = "presence.updated"
	// EventMessageDraft 其他站点正在生成的消息的当前全文。不持久化、不参与断线补发，由带相同 txn_id 的正式消息取代。
	EventMessageDraft ChatEventType = "message.draft"
	// EventReadPositionAdvanced 成员阅读位置推进事件，是已读回执的实时通道
	//（见 CONTEXT.md「已读回执」词条）。
	EventReadPositionAdvanced ChatEventType = "read.advanced"
)

// RoomInvited 私有房间成员邀请事实。
type RoomInvited struct {
	shared.BaseEvent
	// InviterID 发起邀请的用户 ID（建房时为房主）。
	InviterID shared.ID
	// InviteeID 被邀请用户 ID。
	InviteeID shared.ID
	// Title 房间名称快照。
	Title string
}

// NewRoomInvited 创建房间邀请事件。
func NewRoomInvited(conversationID, inviterID, inviteeID shared.ID, title string) RoomInvited {
	return RoomInvited{BaseEvent: shared.NewBaseEvent("chat.room.invited", conversationID), InviterID: inviterID, InviteeID: inviteeID, Title: title}
}

// ChannelMentioned 频道消息里点名提及某人的事实（频道消息只有被提及才进全站通知铃铛）。
type ChannelMentioned struct {
	shared.BaseEvent
	// MessageID 提及所在的消息 ID。
	MessageID shared.ID
	// SenderID 发消息的用户 ID。
	SenderID shared.ID
	// MentionedID 被提及的用户 ID。
	MentionedID shared.ID
	// Title 频道名称快照。
	Title string
	// Preview 消息预览（提及已还原为可读名字）。
	Preview string
}

// NewChannelMentioned 创建频道提及事件。
func NewChannelMentioned(conversationID, messageID, senderID, mentionedID shared.ID, title, preview string) ChannelMentioned {
	return ChannelMentioned{
		BaseEvent:   shared.NewBaseEvent("chat.channel.mentioned", conversationID),
		MessageID:   messageID,
		SenderID:    senderID,
		MentionedID: mentionedID,
		Title:       title,
		Preview:     preview,
	}
}

const (
	// MaxRoomTitleLength 房间名称最大字符数。
	MaxRoomTitleLength = 80
	// MaxMessageContentLength 文本消息最大字符数。
	MaxMessageContentLength = 30_000
	// MaxIdempotencyKeyLength 幂等键最大字节数。
	MaxIdempotencyKeyLength = 128
)

// Conversation 会话聚合根。
//
// direct 会话的 ownerID 仅记录创建者；room 会话的 ownerID 具有房主管理语义。
type Conversation struct {
	shared.AggregateRoot
	// kind 会话形态：direct 或 room。
	kind ConversationKind
	// ownerID 创建者；room 会话中同时是房主。
	ownerID shared.ID
	// title 房间名称；direct 会话为空。
	title string
	// lastMessageAt 最近一条消息时间；空值表示尚未发送消息。
	lastMessageAt *time.Time
	// description 频道简介；其它形态为空。
	description string
	// archivedAt 频道归档时间；归档后只读，不能加入或发消息。
	archivedAt *time.Time
	// rules 房间的发言与加入规则；其它形态为零值。
	rules RoomRules
	// removal 查看者被移出的事实；仍是成员时为 nil，不属于会话本身的状态。
	removal *Removal
	// timestamps 会话创建与更新时间。
	shared.Timestamps
}

// NewConversation 创建会话。
func NewConversation(kind ConversationKind, ownerID shared.ID, title string, now time.Time) (*Conversation, error) {
	if !kind.IsValid() {
		return nil, shared.BadRequest("非法会话类型")
	}
	if ownerID.IsZero() {
		return nil, shared.BadRequest("会话创建者不能为空")
	}
	if kind == ConversationDirect || kind == ConversationSaved {
		title = ""
	} else {
		title = strings.TrimSpace(title)
		if title == "" {
			return nil, shared.BadRequest("房间名称不能为空")
		}
		if len([]rune(title)) > MaxRoomTitleLength {
			return nil, shared.BadRequest("房间名称过长")
		}
	}
	conversation := &Conversation{
		kind: kind, ownerID: ownerID, title: title,
		Timestamps: shared.Timestamps{CreatedAt: now, UpdatedAt: now},
	}
	conversation.SetID(shared.NewID())
	return conversation, nil
}

// ReconstructConversation 从持久化数据重建会话。
func ReconstructConversation(id, ownerID shared.ID, kind ConversationKind, title string, lastMessageAt *time.Time, createdAt, updatedAt time.Time) *Conversation {
	c := &Conversation{
		kind: kind, ownerID: ownerID, title: title, lastMessageAt: lastMessageAt,
		Timestamps: shared.Timestamps{CreatedAt: createdAt, UpdatedAt: updatedAt},
	}
	c.SetID(id)
	return c
}

// Rename 更新房间名称。
func (c *Conversation) Rename(title string, now time.Time) error {
	if c.kind != ConversationRoom {
		return shared.BadRequest("私聊不能修改房间名称")
	}
	title = strings.TrimSpace(title)
	if title == "" || len([]rune(title)) > MaxRoomTitleLength {
		return shared.BadRequest("房间名称无效")
	}
	c.title = title
	c.UpdatedAt = now
	return nil
}

// TransferOwnership 将房主职责转给当前有效成员。
func (c *Conversation) TransferOwnership(userID shared.ID, now time.Time) error {
	if c.kind != ConversationRoom {
		return shared.BadRequest("私聊不能转移房主")
	}
	if userID.IsZero() {
		return shared.BadRequest("房主不能为空")
	}
	c.ownerID = userID
	c.UpdatedAt = now
	return nil
}

// TouchMessage 更新会话最近消息时间。
func (c *Conversation) TouchMessage(at time.Time) {
	c.lastMessageAt = &at
	c.UpdatedAt = at
}

// ID 返回会话 ID。
func (c *Conversation) ID() shared.ID { return c.GetID() }

// Kind 返回会话形态。
func (c *Conversation) Kind() ConversationKind { return c.kind }

// OwnerID 返回创建者/房主 ID。
func (c *Conversation) OwnerID() shared.ID { return c.ownerID }

// Title 返回房间名称。
func (c *Conversation) Title() string { return c.title }

// LastMessageAt 返回最近消息时间。
func (c *Conversation) LastMessageAt() *time.Time { return c.lastMessageAt }

// Member 会话成员实体。
type Member struct {
	// conversationID 所属会话 ID。
	conversationID shared.ID
	// userID 成员用户 ID。
	userID shared.ID
	// role 成员角色。
	role MemberRole
	// joinedAt 首次加入时间。
	joinedAt time.Time
	// leftAt 离开时间；非空表示当前不在会话中。
	leftAt *time.Time
	// muted 是否静音该会话的系统通知。
	muted bool
	// pinnedAt 本人把会话置顶的时间，只影响自己的列表。
	pinnedAt *time.Time
	// silenced 是否被禁言；被禁言成员（含真人、机器人与跨站成员）在到期前不能在会话中发言。
	silenced bool
	// silencedUntil 禁言截止时间；nil 表示永久禁言或未禁言。
	silencedUntil *time.Time
	// silencedReason 可选禁言原因说明。
	silencedReason string
	// invitedBy 把他请进来的人；自己加入、建房的人或以前没有记下的为空。
	invitedBy *shared.ID
}

// NewMember 创建成员。
func NewMember(conversationID, userID shared.ID, role MemberRole, joinedAt time.Time) (*Member, error) {
	if conversationID.IsZero() || userID.IsZero() {
		return nil, shared.BadRequest("成员归属不能为空")
	}
	if role != MemberOwner && role != MemberAdmin && role != MemberMember {
		return nil, shared.BadRequest("非法成员角色")
	}
	return &Member{conversationID: conversationID, userID: userID, role: role, joinedAt: joinedAt}, nil
}

// ReconstructMember 从持久化数据重建成员。
func ReconstructMember(conversationID, userID shared.ID, role MemberRole, joinedAt time.Time, leftAt *time.Time, muted bool) *Member {
	return &Member{conversationID: conversationID, userID: userID, role: role, joinedAt: joinedAt, leftAt: leftAt, muted: muted}
}

// Leave 标记成员离开。
func (m *Member) Leave(now time.Time) { m.leftAt = &now }

// Reactivate 重新加入会话。
func (m *Member) Reactivate(now time.Time) { m.leftAt = nil; m.joinedAt = now }

// InvitedBy 返回把他请进来的人，没有记下时为 nil。
func (m *Member) InvitedBy() *shared.ID { return m.invitedBy }

// SetInvitedBy 记下是谁请进来的。
func (m *Member) SetInvitedBy(id *shared.ID) { m.invitedBy = id }

// ConversationID 返回会话 ID。
func (m *Member) ConversationID() shared.ID { return m.conversationID }

// UserID 返回用户 ID。
func (m *Member) UserID() shared.ID { return m.userID }

// Role 返回成员角色。
func (m *Member) Role() MemberRole { return m.role }

// PromoteToOwner 将成员提升为房主。
func (m *Member) PromoteToOwner() { m.role = MemberOwner }

// DemoteToMember 将房主或管理员降为普通成员。
func (m *Member) DemoteToMember() { m.role = MemberMember }

// SetRole 设置成员角色。
func (m *Member) SetRole(role MemberRole) { m.role = role }

// JoinedAt 返回加入时间。
func (m *Member) JoinedAt() time.Time { return m.joinedAt }

// LeftAt 返回离开时间。
func (m *Member) LeftAt() *time.Time { return m.leftAt }

// IsActive 判断成员是否仍在会话中。
func (m *Member) IsActive() bool { return m.leftAt == nil }

// IsSilenced 判断成员当前是否被禁言。
func (m *Member) IsSilenced() bool { return m.silenced }

// SilencedUntil 返回禁言截止时间；未禁言或永久禁言为 nil。
func (m *Member) SilencedUntil() *time.Time { return m.silencedUntil }

// SilencedReason 返回禁言原因说明。
func (m *Member) SilencedReason() string { return m.silencedReason }

// SetSilenced 设置成员是否被禁言（不指定截止时间与原因）。
func (m *Member) SetSilenced(silenced bool) {
	m.SetSilence(silenced, nil, "")
}

// SetSilence 设置成员禁言状态、截止时间与原因。
func (m *Member) SetSilence(silenced bool, until *time.Time, reason string) {
	m.silenced = silenced
	if silenced {
		m.silencedUntil = until
		m.silencedReason = reason
	} else {
		m.silencedUntil = nil
		m.silencedReason = ""
	}
}

// SetMuted 设置当前成员的系统通知静音状态。
func (m *Member) SetMuted(muted bool) { m.muted = muted }

// IsMuted 判断当前成员是否静音会话通知。
func (m *Member) IsMuted() bool { return m.muted }

// Message 会话消息实体。
type Message struct {
	shared.AggregateRoot
	// conversationID 所属会话 ID。
	conversationID shared.ID
	// senderID 发送者 ID，创建后不可变。
	senderID shared.ID
	// messageType 消息载体类型。
	messageType MessageType
	// content 文本内容；图片消息可选携带说明文字（caption），系统消息不为空。
	content string
	// mediaIDs 图片消息引用的上传文件 ID，按输入流中的占位符顺序排列；非图片消息为空。
	mediaIDs []shared.ID
	// sticker 图片消息是一张贴纸，展示时不套气泡和边框。
	sticker bool
	// sharedTweetID 分享消息引用的推文 ID；不建外键，推文物理删除后仍保留（与 tweets.quote_of 同构）。
	sharedTweetID *shared.ID
	// musicShare 歌曲发送时的资料快照；读取历史时不查询音乐服务。
	musicShare *MusicShare
	// replyToID 被引用的同会话文本或图片消息 ID；nil 表示普通消息。
	replyToID *shared.ID
	// forwardedFrom 转发来源的最初作者；nil 表示不是转发或没带来源。
	forwardedFrom *shared.ID
	// poll 随新消息一起保存的投票；从存储读取时不带。
	poll *Poll
	// videoRenditions 随新消息一起保存的视频清晰度；从存储读取时不带。
	videoRenditions []VideoRendition
	// idempotencyKey 客户端发送幂等键。
	idempotencyKey string
	// deletedAt 删除时间；非空表示内容已删除。
	deletedAt *time.Time
	// deletedBy 删除的人；是发送者自己时为撤回。
	deletedBy *shared.ID
	// editedAt 最后编辑时间；非空表示发送者修订过内容，界面展示「已编辑」标识。
	editedAt *time.Time
	// botReply bot 生成信息；nil 表示普通消息或旧版 bot 文本消息。
	botReply *BotReply
	// timestamps 消息创建与更新时间。
	shared.Timestamps
}

// NewTextMessage 创建文本消息。
func NewTextMessage(conversationID, senderID shared.ID, content, idempotencyKey string, now time.Time, replyToID *shared.ID) (*Message, error) {
	content = strings.TrimSpace(content)
	if conversationID.IsZero() || senderID.IsZero() {
		return nil, shared.BadRequest("消息归属不能为空")
	}
	if content == "" || len([]rune(content)) > MaxMessageContentLength {
		return nil, shared.BadRequest("文本消息无效")
	}
	if err := validateIdempotencyKey(idempotencyKey); err != nil {
		return nil, err
	}
	if err := validateReplyToID(replyToID); err != nil {
		return nil, err
	}
	return newMessage(conversationID, senderID, MessageText, content, nil, nil, replyToID, idempotencyKey, now), nil
}

// NewSystemMessage 创建群聊系统事件消息。
func NewSystemMessage(conversationID, senderID shared.ID, content, idempotencyKey string, now time.Time) (*Message, error) {
	content = strings.TrimSpace(content)
	if conversationID.IsZero() || senderID.IsZero() {
		return nil, shared.BadRequest("消息归属不能为空")
	}
	if content == "" || len([]rune(content)) > MaxMessageContentLength {
		return nil, shared.BadRequest("系统消息无效")
	}
	if err := validateIdempotencyKey(idempotencyKey); err != nil {
		return nil, err
	}
	return newMessage(conversationID, senderID, MessageSystem, content, nil, nil, nil, idempotencyKey, now), nil
}

// NewImageMessage 创建图片消息。
//
// mediaIDs 至少一张，按输入流中的占位符顺序排列；重复 ID 按首次出现去重。
// content 为可选说明文字（caption），trim 后按文本消息同一长度上限校验，允许为空；
// 图文合一发送场景下与 mediaIDs 共存（见 CONTEXT.md「图片消息」词条）。
func NewImageMessage(conversationID, senderID shared.ID, mediaIDs []shared.ID, content, idempotencyKey string, now time.Time, replyToID *shared.ID) (*Message, error) {
	content = strings.TrimSpace(content)
	if conversationID.IsZero() || senderID.IsZero() {
		return nil, shared.BadRequest("图片消息参数不完整")
	}
	unique, err := normalizeMediaIDs(mediaIDs)
	if err != nil {
		return nil, err
	}
	if len([]rune(content)) > MaxMessageContentLength {
		return nil, shared.BadRequest("图片消息说明文字过长")
	}
	if err := validateIdempotencyKey(idempotencyKey); err != nil {
		return nil, err
	}
	if err := validateReplyToID(replyToID); err != nil {
		return nil, err
	}
	return newMessage(conversationID, senderID, MessageImage, content, unique, nil, replyToID, idempotencyKey, now), nil
}

// MarkSticker 把图片消息标成贴纸，重建已保存的贴纸时也使用。其他类型的消息不受影响。
func (m *Message) MarkSticker() { m.sticker = m.messageType == MessageImage }

// IsSticker 返回图片消息是不是一张贴纸。
func (m *Message) IsSticker() bool { return m.sticker }

// NewVideoMessage 创建聊天视频消息。
//
// mediaIDs 须为单个视频文件 ID；content 为可选说明文字（caption），trim 后按文本消息同一长度上限校验，允许为空。
func NewVideoMessage(conversationID, senderID shared.ID, mediaIDs []shared.ID, content, idempotencyKey string, now time.Time, replyToID *shared.ID) (*Message, error) {
	content = strings.TrimSpace(content)
	if conversationID.IsZero() || senderID.IsZero() {
		return nil, shared.BadRequest("视频消息参数不完整")
	}
	unique, err := normalizeMediaIDs(mediaIDs)
	if err != nil {
		return nil, err
	}
	if len(unique) != 1 {
		return nil, shared.BadRequest("视频消息需携带单个视频")
	}
	if len([]rune(content)) > MaxMessageContentLength {
		return nil, shared.BadRequest("视频消息说明文字过长")
	}
	if err := validateIdempotencyKey(idempotencyKey); err != nil {
		return nil, err
	}
	if err := validateReplyToID(replyToID); err != nil {
		return nil, err
	}
	return newMessage(conversationID, senderID, MessageVideo, content, unique, nil, replyToID, idempotencyKey, now), nil
}

// NewVoiceMessage 创建语音消息。transcript 是语音内容的文字，没有时为空。
func NewVoiceMessage(conversationID, senderID, mediaID shared.ID, transcript, idempotencyKey string, now time.Time, replyToID *shared.ID) (*Message, error) {
	transcript = strings.TrimSpace(transcript)
	if conversationID.IsZero() || senderID.IsZero() || mediaID.IsZero() {
		return nil, shared.BadRequest("语音消息参数不完整")
	}
	if len([]rune(transcript)) > MaxMessageContentLength {
		return nil, shared.BadRequest("语音消息的文字过长")
	}
	if err := validateIdempotencyKey(idempotencyKey); err != nil {
		return nil, err
	}
	if err := validateReplyToID(replyToID); err != nil {
		return nil, err
	}
	return newMessage(conversationID, senderID, MessageVoice, transcript, []shared.ID{mediaID}, nil, replyToID, idempotencyKey, now), nil
}

// NewFileMessage 创建文件消息，caption 可以为空。
func NewFileMessage(conversationID, senderID, mediaID shared.ID, caption, idempotencyKey string, now time.Time, replyToID *shared.ID) (*Message, error) {
	caption = strings.TrimSpace(caption)
	if conversationID.IsZero() || senderID.IsZero() || mediaID.IsZero() {
		return nil, shared.BadRequest("文件消息参数不完整")
	}
	if len([]rune(caption)) > MaxMessageContentLength {
		return nil, shared.BadRequest("文件消息说明文字过长")
	}
	if err := validateIdempotencyKey(idempotencyKey); err != nil {
		return nil, err
	}
	if err := validateReplyToID(replyToID); err != nil {
		return nil, err
	}
	return newMessage(conversationID, senderID, MessageFile, caption, []shared.ID{mediaID}, nil, replyToID, idempotencyKey, now), nil
}

// NewTweetShareMessage 创建推文分享消息（分享到聊天）。
//
// tweetID 必填；caption 为可选文字说明，trim 后按文本消息同一长度上限校验，允许为空。
func NewTweetShareMessage(conversationID, senderID, tweetID shared.ID, caption, idempotencyKey string, now time.Time, replyToID *shared.ID) (*Message, error) {
	caption = strings.TrimSpace(caption)
	if conversationID.IsZero() || senderID.IsZero() || tweetID.IsZero() {
		return nil, shared.BadRequest("分享消息参数不完整")
	}
	if len([]rune(caption)) > MaxMessageContentLength {
		return nil, shared.BadRequest("分享消息配文过长")
	}
	if err := validateIdempotencyKey(idempotencyKey); err != nil {
		return nil, err
	}
	if err := validateReplyToID(replyToID); err != nil {
		return nil, err
	}
	return newMessage(conversationID, senderID, MessageTweetShare, caption, nil, &tweetID, replyToID, idempotencyKey, now), nil
}

func NewMusicShareMessage(conversationID, senderID shared.ID, song MusicShare, caption, idempotencyKey string, now time.Time, replyToID *shared.ID) (*Message, error) {
	caption = strings.TrimSpace(caption)
	song.TrackID = strings.TrimSpace(song.TrackID)
	song.Title = strings.TrimSpace(song.Title)
	if conversationID.IsZero() || senderID.IsZero() || song.TrackID == "" || song.Title == "" || song.DurationMS < 0 {
		return nil, shared.BadRequest("歌曲分享参数不完整")
	}
	if len([]rune(caption)) > MaxMessageContentLength {
		return nil, shared.BadRequest("分享消息配文过长")
	}
	if err := validateIdempotencyKey(idempotencyKey); err != nil {
		return nil, err
	}
	if err := validateReplyToID(replyToID); err != nil {
		return nil, err
	}
	m := newMessage(conversationID, senderID, MessageMusicShare, caption, nil, nil, replyToID, idempotencyKey, now)
	m.musicShare = &song
	return m, nil
}

func newMessage(conversationID, senderID shared.ID, messageType MessageType, content string, mediaIDs []shared.ID, sharedTweetID, replyToID *shared.ID, idempotencyKey string, now time.Time) *Message {
	m := &Message{
		conversationID: conversationID, senderID: senderID, messageType: messageType,
		content: content, mediaIDs: mediaIDs, sharedTweetID: sharedTweetID, replyToID: replyToID, idempotencyKey: idempotencyKey,
		Timestamps: shared.Timestamps{CreatedAt: now, UpdatedAt: now},
	}
	m.SetID(shared.NewID())
	return m
}

func validateIdempotencyKey(key string) error {
	key = strings.TrimSpace(key)
	if key == "" || len(key) > MaxIdempotencyKeyLength {
		return shared.BadRequest("Idempotency-Key 无效")
	}
	return nil
}

func validateReplyToID(replyToID *shared.ID) error {
	if replyToID != nil && replyToID.IsZero() {
		return shared.BadRequest("引用消息不能为空")
	}
	return nil
}

// normalizeMediaIDs 校验并去重图片媒体 ID 列表；至少一张、不含零值，重复 ID 按首次出现保留。
func normalizeMediaIDs(mediaIDs []shared.ID) ([]shared.ID, error) {
	if len(mediaIDs) == 0 {
		return nil, shared.BadRequest("图片消息参数不完整")
	}
	seen := make(map[shared.ID]struct{}, len(mediaIDs))
	unique := make([]shared.ID, 0, len(mediaIDs))
	for _, mediaID := range mediaIDs {
		if mediaID.IsZero() {
			return nil, shared.BadRequest("图片消息参数不完整")
		}
		if _, ok := seen[mediaID]; ok {
			continue
		}
		seen[mediaID] = struct{}{}
		unique = append(unique, mediaID)
	}
	return unique, nil
}

// ReconstructMessage 从持久化数据重建消息。
func ReconstructMessage(id, conversationID, senderID shared.ID, messageType MessageType, content string, mediaIDs []shared.ID, sharedTweetID, replyToID *shared.ID, idempotencyKey string, deletedAt *time.Time, deletedBy *shared.ID, editedAt *time.Time, botReply *BotReply, musicShare *MusicShare, createdAt, updatedAt time.Time) *Message {
	m := &Message{
		conversationID: conversationID, senderID: senderID, messageType: messageType,
		content: content, mediaIDs: mediaIDs, sharedTweetID: sharedTweetID, replyToID: replyToID, idempotencyKey: idempotencyKey,
		deletedAt: deletedAt, deletedBy: deletedBy, editedAt: editedAt, botReply: botReply, musicShare: musicShare,
		Timestamps: shared.Timestamps{CreatedAt: createdAt, UpdatedAt: updatedAt},
	}
	m.SetID(id)
	return m
}

// Delete 标记消息已删除，actorID 是发送者自己时为撤回。
func (m *Message) Delete(actorID shared.ID, now time.Time) error {
	if m.messageType == MessageSystem {
		return shared.BadRequest("系统消息不能删除")
	}
	if actorID.IsZero() {
		return shared.BadRequest("删除者不能为空")
	}
	if m.deletedAt != nil {
		return shared.Conflict("消息已删除")
	}
	m.deletedAt = &now
	m.deletedBy = &actorID
	m.UpdatedAt = now
	return nil
}

// Edit 修订消息内容：文本消息改正文，图片消息改说明文字并增删媒体（至少保留一张），
// 视频消息可改说明文字或替换视频；语音、文件、分享卡片、系统消息与已删除消息不可编辑。内容与媒体均无变化时不产生编辑标记。
func (m *Message) Edit(content string, mediaIDs []shared.ID, now time.Time) error {
	if m.botReply != nil {
		return shared.BadRequest("自动账号的回复不能编辑")
	}
	if m.deletedAt != nil {
		return shared.Conflict("消息已删除")
	}
	content = strings.TrimSpace(content)
	switch m.messageType {
	case MessageText:
		if content == "" || len([]rune(content)) > MaxMessageContentLength {
			return shared.BadRequest("文本消息无效")
		}
		if len(mediaIDs) > 0 {
			return shared.BadRequest("文本消息不能携带图片")
		}
	case MessageImage:
		if len([]rune(content)) > MaxMessageContentLength {
			return shared.BadRequest("图片消息说明文字过长")
		}
		unique, err := normalizeMediaIDs(mediaIDs)
		if err != nil {
			return err
		}
		mediaIDs = unique
	case MessageVideo:
		if len([]rune(content)) > MaxMessageContentLength {
			return shared.BadRequest("视频消息说明文字过长")
		}
		if len(mediaIDs) == 0 {
			mediaIDs = m.mediaIDs
		} else {
			unique, err := normalizeMediaIDs(mediaIDs)
			if err != nil {
				return err
			}
			if len(unique) != 1 {
				return shared.BadRequest("视频消息需携带单个视频")
			}
			mediaIDs = unique
		}
	case MessageTweetShare, MessageMusicShare:
		return shared.BadRequest("分享卡片不可编辑")
	case MessageVoice:
		return shared.BadRequest("语音消息不可编辑")
	case MessageFile:
		return shared.BadRequest("文件消息不可编辑")
	default:
		return shared.BadRequest("系统消息不可编辑")
	}
	if m.content == content && equalIDs(m.mediaIDs, mediaIDs) {
		return nil
	}
	m.content = content
	m.mediaIDs = mediaIDs
	m.editedAt = &now
	m.UpdatedAt = now
	return nil
}

func equalIDs(a, b []shared.ID) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// ID 返回消息 ID。
func (m *Message) ID() shared.ID { return m.GetID() }

// ConversationID 返回会话 ID。
func (m *Message) ConversationID() shared.ID { return m.conversationID }

// SenderID 返回发送者 ID。
func (m *Message) SenderID() shared.ID { return m.senderID }

// Type 返回消息类型。
func (m *Message) Type() MessageType { return m.messageType }

// Content 返回文本内容。
func (m *Message) Content() string { return m.content }

// HasTextContent 判断消息是否携带正文或可选配文；
// system 消息始终有 content 但走独立展示路径，不计入此判定。
func (m *Message) HasTextContent() bool {
	return m.messageType == MessageText || m.messageType == MessageImage || m.messageType == MessageVideo || m.messageType == MessageVoice || m.messageType == MessageFile || m.messageType == MessageTweetShare || m.messageType == MessageMusicShare
}

// MediaIDs 返回图片媒体 ID 列表（按输入流顺序）；非图片消息为空。
func (m *Message) MediaIDs() []shared.ID { return m.mediaIDs }

// SharedTweetID 返回分享消息引用的推文 ID。
func (m *Message) SharedTweetID() *shared.ID { return m.sharedTweetID }

func (m *Message) MusicShare() *MusicShare { return m.musicShare }

// ReplyToID 返回被引用的消息 ID。
func (m *Message) ReplyToID() *shared.ID { return m.replyToID }

// IdempotencyKey 返回客户端幂等键。
func (m *Message) IdempotencyKey() string { return m.idempotencyKey }

// DeletedAt 返回删除时间。
func (m *Message) DeletedAt() *time.Time { return m.deletedAt }

// DeletedBy 返回删除者 ID。
func (m *Message) DeletedBy() *shared.ID { return m.deletedBy }

// EditedAt 返回最后编辑时间；nil 表示从未编辑。
func (m *Message) EditedAt() *time.Time { return m.editedAt }

// CreatedAt 返回创建时间。
func (m *Message) CreatedAt() time.Time { return m.Timestamps.CreatedAt }

// ReadPosition 用户在会话中的阅读位置。
type ReadPosition struct {
	// conversationID 会话 ID。
	conversationID shared.ID
	// userID 用户 ID。
	userID shared.ID
	// lastMessageID 用户读到的最后一条消息 ID。
	lastMessageID *shared.ID
	// readAt 最近标记阅读位置的时间。
	readAt *time.Time
}

// ReconstructReadPosition 从持久化数据重建阅读位置。
func ReconstructReadPosition(conversationID, userID shared.ID, lastMessageID *shared.ID, readAt *time.Time) *ReadPosition {
	return &ReadPosition{conversationID: conversationID, userID: userID, lastMessageID: lastMessageID, readAt: readAt}
}

// ConversationID 返回会话 ID。
func (p *ReadPosition) ConversationID() shared.ID { return p.conversationID }

// UserID 返回用户 ID。
func (p *ReadPosition) UserID() shared.ID { return p.userID }

// LastMessageID 返回最后阅读消息 ID。
func (p *ReadPosition) LastMessageID() *shared.ID { return p.lastMessageID }

// ReadAt 返回阅读时间。
func (p *ReadPosition) ReadAt() *time.Time { return p.readAt }

// MemberReadState 会话成员已读水位读模型，供已读回执推导。
type MemberReadState struct {
	// UserID 成员用户 ID。
	UserID shared.ID
	// LastMessageID 最后读到的消息 ID；从未读过为 nil。
	LastMessageID *shared.ID
	// LastReadAt 最后读到的消息创建时间；从未读过为 nil。
	LastReadAt *time.Time
	// ReadAt 最近一次标记阅读的时间；从未读过为 nil。
	ReadAt *time.Time
}

// Covers 判断水位是否已读到指定消息，与未读计数同一比较口径：
// 消息创建时间早于水位消息，或同时刻但消息 ID 不大于水位 ID。
func (s MemberReadState) Covers(message *Message) bool {
	if s.LastReadAt == nil || s.LastMessageID == nil {
		return false
	}
	if s.LastReadAt.After(message.CreatedAt()) {
		return true
	}
	if !s.LastReadAt.Equal(message.CreatedAt()) {
		return false
	}
	messageID := message.ID().UUID()
	watermarkID := s.LastMessageID.UUID()
	return bytes.Compare(messageID[:], watermarkID[:]) <= 0
}

// Event 持久化的用户聊天事件，用于 SSE 补发。
type Event struct {
	// Sequence 全局单调递增事件序号。
	Sequence int64
	// UserID 事件接收者。
	UserID shared.ID
	// Type 事件类型。
	Type ChatEventType
	// Payload 事件结构化数据。
	Payload map[string]any
	// CreatedAt 事件创建时间。
	CreatedAt time.Time
}

// PushSubscription 浏览器 Web Push 订阅。
type PushSubscription struct {
	// UserID 订阅所属用户。
	UserID shared.ID
	// Endpoint 推送服务 endpoint。
	Endpoint string
	// P256DH 浏览器公钥。
	P256DH string
	// Auth 浏览器认证密钥。
	Auth string
	// UserAgent 订阅设备标识，可空。
	UserAgent string
	// ShowPreview 是否允许系统通知显示消息摘要。
	ShowPreview bool
	// CreatedAt 首次注册时间。
	CreatedAt time.Time
	// UpdatedAt 最近更新时间。
	UpdatedAt time.Time
}
