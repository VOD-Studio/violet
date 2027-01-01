package chat

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"
	"github.com/rs/zerolog/log"

	appshared "violet-api/internal/application/shared"
	apptweet "violet-api/internal/application/tweet"
	domainchat "violet-api/internal/domain/chat"
	domainchatreaction "violet-api/internal/domain/chatreaction"
	domainshared "violet-api/internal/domain/shared"
	domaintweet "violet-api/internal/domain/tweet"
	domainupload "violet-api/internal/domain/upload"
	domainuser "violet-api/internal/domain/user"
)

const (
	defaultLimit        = 20
	maxLimit            = 50
	cursorSep           = "|"
	maxAsyncPushWorkers = 16
	maxAsyncPushQueue   = 256
)

// Service 聊天用例服务。
type Service struct {
	repo                    domainchat.ConversationRepository
	users                   UserRepository
	files                   FileRepository
	tweets                  TweetRepository
	tweetReader             TweetReader
	reactions               domainchatreaction.Store
	notifier                EventNotifier
	push                    PushSender
	bus                     appshared.EventBus
	now                     func() time.Time
	publicKey               string
	customEmojis            CustomEmojiResolver
	botRepo                 domainchat.BotRepository
	channelBotOptions       func(context.Context) ([]BotRef, error)
	localBotCommands        LocalBotCommands
	botReplyControl         BotReplyControl
	botActivity             domainchat.BotActivityRepository
	federatedBotCommands    FederatedBotCommands
	botCommandsMu           sync.Mutex
	botCommandsCache        map[botCommandsKey]*botCommandsEntry
	observer                MessageObserver
	channels                domainchat.ChannelRepository
	rooms                   domainchat.RoomRepository
	presence                PresenceReader
	settings                domainchat.UserSettingsRepository
	presenceMu              sync.Mutex
	music                   MusicResolver
	mediaRefs               domainupload.ReferenceSyncer
	federationRoom          func(context.Context, uuid.UUID) (v1.Room, error)
	federationRoomsBatch    func(context.Context, []uuid.UUID) (map[uuid.UUID]v1.Room, error)
	federationEphemeral     func(context.Context, FederationEphemeral)
	federationMedia         func(context.Context, uuid.UUID, uuid.UUID) ([]v1.MediaItem, error)
	federationMediaBatch    func(context.Context, uuid.UUID, []uuid.UUID) (map[uuid.UUID][]v1.MediaItem, error)
	federationReactionMedia func(context.Context, uuid.UUID, uuid.UUID, string) (v1.MediaItem, bool, error)
	federationAction        func(context.Context, uuid.UUID, uuid.UUID, FederationRichAction) ([]domainchat.Event, error)
	federationPoll          func(context.Context, uuid.UUID, uuid.UUID) (*FederationPoll, error)
	federationCard          func(context.Context, uuid.UUID, uuid.UUID) (*FederationCard, error)
	asyncPush               bool
	pushMu                  sync.Mutex
	pushClosed              bool
	pushCtx                 context.Context
	pushCancel              context.CancelFunc
	pushQueue               chan []domainchat.Event
	pushActiveWorkers       int
	pushWG                  sync.WaitGroup
}

// Close 取消并等待在途异步 Web Push 投递结束，避免进程优雅退出后继续访问已关闭的底层连接。
func (s *Service) Close() {
	s.pushMu.Lock()
	if s.pushClosed {
		s.pushMu.Unlock()
		return
	}
	s.pushClosed = true
	cancel := s.pushCancel
	s.pushMu.Unlock()
	if cancel != nil {
		cancel()
	}
	s.pushWG.Wait()
}

// WithAsyncPush 开启后 Web Push 通知脱离请求与 SSE 扇出路径异步投递，避免外网推送端点阻塞实时消息送达。
func (s *Service) WithAsyncPush(enabled bool) *Service {
	s.asyncPush = enabled
	return s
}

// WithFederationRoomsBatch 注入按会话 ID 批量查询联邦房间信息的读取器，消除会话列表 N+1。
func (s *Service) WithFederationRoomsBatch(lookup func(context.Context, []uuid.UUID) (map[uuid.UUID]v1.Room, error)) {
	s.federationRoomsBatch = lookup
}

// WithFederationMediaBatch 注入按消息 ID 批量查询联邦媒体的读取器，消除消息分页 N+1。
func (s *Service) WithFederationMediaBatch(lookup func(context.Context, uuid.UUID, []uuid.UUID) (map[uuid.UUID][]v1.MediaItem, error)) {
	s.federationMediaBatch = lookup
}

// WithMediaRefs 注入权威素材引用同步器，同步维护聊天图片消息的素材引用登记。
func (s *Service) WithMediaRefs(syncer domainupload.ReferenceSyncer) *Service {
	s.mediaRefs = syncer
	return s
}

// WithBotRepository 注入 Bot 展示配置，供思考内容读写策略使用。
func (s *Service) WithBotRepository(repo domainchat.BotRepository) *Service {
	s.botRepo = repo
	return s
}

func (s *Service) WithTweetReader(reader TweetReader) *Service { s.tweetReader = reader; return s }

// NewService 构造聊天服务。
// customEmojis 为 nil 时跳过消息正文中 [name:uuid] 自定义表情占位符的解析。
func NewService(repo domainchat.ConversationRepository, users UserRepository, files FileRepository, notifier EventNotifier, push PushSender, publicKey string, now func() time.Time, bus appshared.EventBus, reactions domainchatreaction.Store, tweets TweetRepository, customEmojis CustomEmojiResolver) *Service {
	if now == nil {
		now = time.Now
	}
	if push == nil {
		push = NoopPushSender{}
	}
	pushCtx, pushCancel := context.WithCancel(context.Background())
	return &Service{repo: repo, users: users, files: files, tweets: tweets, reactions: reactions, notifier: notifier, push: push, bus: bus, publicKey: publicKey, now: now, customEmojis: customEmojis, pushCtx: pushCtx, pushCancel: pushCancel, pushQueue: make(chan []domainchat.Event, maxAsyncPushQueue)}
}

// CreateConversationInput 创建会话入参。
type CreateConversationInput struct {
	// UserID 当前用户 ID。
	UserID domainshared.ID
	// Kind 会话形态。
	Kind domainchat.ConversationKind
	// Title 房间名称；私聊忽略。
	Title string
	// ParticipantIDs 其他参与者 ID。
	ParticipantIDs []domainshared.ID
}

// RenameConversationInput 修改房间名称入参。
type RenameConversationInput struct {
	// UserID 操作者 ID。
	UserID domainshared.ID
	// ConversationID 会话 ID。
	ConversationID domainshared.ID
	// Title 新房间名称。
	Title string
}

// SendMessageInput 发送消息入参。
type SendMessageInput struct {
	// UserID 当前用户 ID。
	UserID domainshared.ID
	// ConversationID 会话 ID。
	ConversationID domainshared.ID
	// Type 消息类型。
	Type domainchat.MessageType
	// Content 文本内容。
	Content string
	// MediaIDs 图片媒体 ID 列表，按输入流中的占位符顺序排列。
	MediaIDs []domainshared.ID
	// VideoQualities 视频消息有哪几档清晰度，第一档是 MediaIDs 里这份，其余随后补上；不分档时为空。
	VideoQualities []domainchat.VideoQuality
	// Sticker 把图片当贴纸展示；仅自动账号使用。
	Sticker bool
	// SharedTweetID 分享消息引用的推文 ID；零值表示不分享推文。
	SharedTweetID domainshared.ID
	// MusicTrackID 音乐服务的歌曲 ID；仅 music_share 消息使用。
	MusicTrackID string
	// ReplyToID 被引用的同会话消息 ID；零值表示不引用消息。
	ReplyToID domainshared.ID
	// IdempotencyKey 客户端发送幂等键。
	IdempotencyKey string
	// sameTurn 与上一条是同一次操作，慢速模式不再计时。
	sameTurn bool
}

// EditMessageInput 编辑消息入参。
type EditMessageInput struct {
	// UserID 当前用户 ID，必须是消息发送者。
	UserID domainshared.ID
	// ConversationID 所属会话 ID。
	ConversationID domainshared.ID
	// MessageID 目标消息 ID。
	MessageID domainshared.ID
	// Content 修订后的文本内容。
	Content string
	// MediaIDs 修订后的图片媒体 ID 列表（仅图片消息），整体替换原有列表。
	MediaIDs []domainshared.ID
}

// AddMessageReactionInput 添加聊天消息反应入参。
type AddMessageReactionInput struct {
	// UserID 当前用户 ID。
	UserID domainshared.ID
	// ConversationID 所属会话 ID。
	ConversationID domainshared.ID
	// MessageID 目标消息 ID。
	MessageID domainshared.ID
	// EmojiID 表情 ID。
	EmojiID int32
}

// RemoveMessageReactionInput 移除聊天消息反应入参。
type RemoveMessageReactionInput struct {
	// UserID 当前用户 ID。
	UserID domainshared.ID
	// ConversationID 所属会话 ID。
	ConversationID domainshared.ID
	// MessageID 目标消息 ID。
	MessageID domainshared.ID
	// EmojiID 表情 ID。
	EmojiID int32
}

// MessageReactionDTO 消息反应聚合读模型。
type MessageReactionDTO struct {
	// EmojiID 表情 ID。
	EmojiID int32 `json:"emoji_id"`
	// EmojiName 表情名称。
	EmojiName string `json:"emoji_name"`
	// EmojiURL 表情静态图 URL。
	EmojiURL string `json:"emoji_url"`
	// GifURL 表情动图 URL；无动图时为空。
	GifURL string `json:"gif_url"`
	// Count 该表情的反应数量。
	Count int64 `json:"count"`
	// Self 当前用户是否已添加该表情。
	Self bool `json:"self"`
	// RecentUsers 最近的至多三位回应者，按回应时间倒序；空值为 []。
	RecentUsers []domainchatreaction.RecentUser `json:"recent_users"`
}

// UserDTO 用户公开资料读模型。
type UserDTO struct {
	// ID 用户 ID。
	ID string `json:"id"`
	// Username 用户名，用于寻址。
	Username string `json:"username"`
	// DisplayName 展示名，未设置时回退用户名。
	DisplayName string `json:"display_name"`
	// AvatarURL 头像地址。
	AvatarURL string `json:"avatar_url"`
	IsBot     bool   `json:"is_bot"`
	// IsSiteOwner 是否为站长（root 账号），用于在成员列表中标出。
	IsSiteOwner  bool                   `json:"is_site_owner"`
	FederationID string                 `json:"federation_id,omitempty"`
	SiteBadges   []domainuser.SiteBadge `json:"site_badges,omitempty"`
}

// BotToolCallDTO 生成过程中一步的读模型。
type BotToolCallDTO struct {
	// ID 调用方稳定标识；未上报时为空。
	ID string `json:"id,omitempty"`
	// Kind think 表示一段思考；工具调用时省略。
	Kind string `json:"kind,omitempty"`
	// Name 给用户看的名称；早先外部程序上报的是工具名。
	Name string `json:"name"`
	// Icon 适合这一步的图标，例如 web、image；没有时省略。
	Icon string `json:"icon,omitempty"`
	// Detail 使用的对象，例如检索词或网址。
	Detail string `json:"detail,omitempty"`
	// Text 思考的内容。
	Text string `json:"text,omitempty"`
	// Sources 工具找到的内容。
	Sources []domainchat.BotSource `json:"sources,omitempty"`
	// Tasks 分给几个助手同时去做的事。
	Tasks []domainchat.BotStepTask `json:"tasks,omitempty"`
	// Plan 是这一步列出的计划。
	Plan []domainchat.BotPlanItem `json:"plan,omitempty"`
	// Output 是命令输出的末尾，Omitted 是前面省略的行数。
	Output  string `json:"output,omitempty"`
	Omitted int    `json:"omitted,omitempty"`
	// Files 是这一步改动的文件。
	Files []domainchat.BotFileChange `json:"files,omitempty"`
	// Attachments 是这一步看的图片或文件。
	Attachments []domainchat.BotStepAttachment `json:"attachments,omitempty"`
	// Status running、completed 或 failed；已存记录恒有值。
	Status string `json:"status"`
	// Arguments 调用参数原文。
	Arguments string `json:"arguments,omitempty"`
	// Result 返回内容原文。
	Result string `json:"result,omitempty"`
	// Error 失败原因原文。
	Error string `json:"error,omitempty"`
	// DurationMS 调用耗时（毫秒）。
	DurationMS int64 `json:"duration_ms,omitempty"`
}

// BotReplyDTO 提供可恢复的生成状态。
type BotReplyDTO struct {
	Status                  string `json:"status"`
	Thinking                string `json:"thinking,omitempty"`
	ThinkingDefaultExpanded bool   `json:"thinking_default_expanded"`
	// ToolCalls 工具调用累计快照；为空时省略。
	ToolCalls []BotToolCallDTO `json:"tool_calls,omitempty"`
	// Model 与 Tokens 是用的模型和用量，MofuBot 没有给出时省略。
	Model  string `json:"model,omitempty"`
	Tokens int64  `json:"tokens,omitempty"`
	// DurationMS 一共用了多久，没有给出时省略。
	DurationMS int64 `json:"duration_ms,omitempty"`
	// Stoppable 表示还在写，并且写它的服务接受停下。
	Stoppable bool `json:"stoppable,omitempty"`
	// StoppedByUser 表示是有人让它停下的。
	StoppedByUser bool `json:"stopped_by_user,omitempty"`
	// Problem 没有写完的原因。
	Problem string `json:"problem,omitempty"`
	// Reason 是没有写完的原因类别，ResetsAt 是额度恢复的时间。
	Reason   domainchat.BotReplyReason `json:"reason,omitempty"`
	ResetsAt *time.Time                `json:"resets_at,omitempty"`
	// Choices 是反问时给出的现成答案。
	Choices []domainchat.BotChoice `json:"choices,omitempty"`
	// Approval 是正在等提出要求的人同意的一件事。
	Approval *domainchat.BotApproval `json:"approval,omitempty"`
	// Picks 是推荐的几样东西。
	Picks     *domainchat.BotPicks `json:"picks,omitempty"`
	Revision  int64                `json:"revision"`
	UpdatedAt string               `json:"updated_at"`
}

// MediaDTO 图片媒体读模型。
type MediaDTO struct {
	// ID 媒体文件 ID。
	ID string `json:"id"`
	// URL 原图访问地址。
	URL string `json:"url"`
	// Thumbnail 缩略图地址。
	Thumbnail string `json:"thumbnail,omitempty"`
	// MIMEType 实际媒体类型。
	MIMEType string `json:"mime_type"`
	// Size 文件字节数。
	Size int64 `json:"size"`
	// Width 图片宽度。
	Width *int `json:"width,omitempty"`
	// Height 图片高度。
	Height *int `json:"height,omitempty"`
	// Alt 远端为图片提供的替代文字。
	Alt string `json:"alt,omitempty"`
	// Name 文件消息的文件名，其他媒体为空。
	Name string `json:"name,omitempty"`
	// EmojiSize 保留跨站表情的行内尺寸，本站自动账号发的贴纸固定为 sticker。
	EmojiSize string `json:"emoji_size,omitempty"`
	// Qualities 视频能选的几档清晰度，从清楚到省流量，含 URL 这一份；只有一档时省略。
	Qualities []VideoQualityDTO `json:"qualities,omitempty"`
}

// SharedTweetDTO 分享到聊天时读取的当前推文内容。
//
// 本站推文物理删除后仅保留 ID 与 IsDeleted；外部原文撤回时保留本站内容。
type SharedTweetDTO struct {
	// ID 推文 ID。
	ID string `json:"id"`
	// Author 推文作者资料；推文已删除时为空。
	Author *UserDTO `json:"author,omitempty"`
	// Content 推文正文；推文已删除时为空。
	Content string `json:"content,omitempty"`
	// Images 推文图片（url + 尺寸快照，尺寸可为 nil）；推文已删除时为空。
	Images []apptweet.TweetImageDTO `json:"images,omitempty"`
	// CreatedAt 推文创建时间；推文已删除时为空。
	CreatedAt string `json:"created_at,omitempty"`
	// QuoteOf 保留被分享推文的引用关系，不展开更深层正文。
	QuoteOf *string `json:"quote_of,omitempty"`
	// IsDeleted 被分享的推文是否已被物理删除。
	IsDeleted     bool                       `json:"is_deleted"`
	ExternalTweet *apptweet.ExternalTweetDTO `json:"external_tweet,omitempty"`
	QuotedTweet   *apptweet.QuotedTweetDTO   `json:"quoted_tweet,omitempty"`
}

// MemberDTO 会话成员读模型。
type MemberDTO struct {
	// User 成员用户资料。
	User UserDTO `json:"user"`
	// Role 成员角色。
	Role string `json:"role"`
	// JoinedAt 加入时间。
	JoinedAt string `json:"joined_at"`
	// IsMuted 当前用户是否静音该会话。
	IsMuted bool `json:"is_muted"`
	// Online 成员当前是否在线（有聊天 SSE 连接）。选择隐身的成员对其他人恒为 false，
	// 本人看到自己的真实状态；机器人不计在线。
	Online bool `json:"online"`
	// CanSpeak 成员当前是否允许在本会话发言；被禁言为 false。
	CanSpeak bool `json:"can_speak"`
	// SilencedUntil 禁言截止时间（RFC3339）；未禁言或永久禁言为 nil。
	SilencedUntil *string `json:"silenced_until,omitempty"`
	// SilencedReason 禁言原因说明；未禁言或未填写时省略。
	SilencedReason string `json:"silenced_reason,omitempty"`
	// Description 机器人成员的一句话简介，会话列表不返回。
	Description string `json:"description,omitempty"`
	// InvitedBy 是谁把这个机器人请进来的，会话列表不返回，没有记下时省略。
	InvitedBy *UserDTO `json:"invited_by,omitempty"`
}

// MessageDTO 消息读模型。
type MessageDTO struct {
	// Poll 消息里的投票；不是投票时省略。
	Poll *PollDTO `json:"poll,omitempty"`
	// Card is set for a permission request or an action confirmation posted for a bot.
	Card *FederationCard `json:"card,omitempty"`
	// ClientMessageID 原始发送幂等键；仅发送者可见，用于合并本地待发送消息。
	ClientMessageID string `json:"client_message_id,omitempty"`
	// ID 消息 ID。
	ID string `json:"id"`
	// ConversationID 所属会话 ID。
	ConversationID string `json:"conversation_id"`
	// Sender 发送者资料。
	Sender   UserDTO      `json:"sender"`
	BotReply *BotReplyDTO `json:"bot_reply,omitempty"`
	// BotQueued 表示灵伴正在回答别的，答完就回这条。
	BotQueued bool `json:"bot_queued,omitempty"`
	// Type 消息类型。
	Type string `json:"type"`
	// Content 文本内容；删除消息为空。
	Content string `json:"content,omitempty"`
	// CustomEmote 正文中 [name:uuid] 自定义表情占位符的解析结果，key 为完整占位符
	// （含方括号，如 "[mycat:<uuid>]"）。系统表情不在此列，继续走客户端全局目录。
	CustomEmote map[string]CustomEmojiRefDTO `json:"custom_emote,omitempty"`
	// Mentions 用户提及的解析结果，key 为完整 @(username:uuid)；全体提及 @(all:all) 不进入用户映射
	// （如 "@(luai:<uuid>)"）。解析不到的 token 省略，前端按 token 内的 username 兜底渲染。
	Mentions map[string]UserDTO `json:"mentions,omitempty"`
	// Media 图片媒体列表，按输入流顺序；文本消息为空。
	Media []MediaDTO `json:"media,omitempty"`
	// SharedTweet 读取当前推文与来源状态；本站推文删除后为占位。
	SharedTweet *SharedTweetDTO `json:"shared_tweet,omitempty"`
	// MusicShare 发送时保存的歌曲资料，删除消息时省略。
	MusicShare *MusicShareDTO `json:"music_share,omitempty"`
	// ReplyTo 被引用消息的动态预览；原消息物理清理后为空。
	ReplyTo *MessageReferenceDTO `json:"reply_to,omitempty"`
	// Reactions 消息的聚合表情反应。
	Reactions []MessageReactionDTO `json:"reactions"`
	// ForwardedFrom 转发来源的最初作者；不是转发或没带来源时省略。
	ForwardedFrom *UserDTO `json:"forwarded_from,omitempty"`
	// IsDeleted 是否已撤回或被管理员删除。
	IsDeleted bool `json:"is_deleted"`
	// IsRecalled 是否由发送者自己撤回。
	IsRecalled bool `json:"is_recalled,omitempty"`
	// DeletedAt 删除时间。
	DeletedAt *string `json:"deleted_at,omitempty"`
	// EditedAt 最后编辑时间；空值表示从未编辑。
	EditedAt *string `json:"edited_at,omitempty"`
	// CreatedAt 消息创建时间。
	CreatedAt string `json:"created_at"`
	// ReadState 已读回执；仅查看者本人发送的非系统消息附带（见 CONTEXT.md「已读回执」词条）。
	ReadState *MessageReadStateDTO `json:"read_state,omitempty"`
}

// MessageReadStateDTO 消息已读回执读模型。
type MessageReadStateDTO struct {
	// ReadCount 已读到该消息的其他有效成员数。
	ReadCount int `json:"read_count"`
	// MemberCount 会话中除发送者外的当前有效成员数。
	MemberCount int `json:"member_count"`
}

// MessageReaderDTO 已读成员名单项。
type MessageReaderDTO struct {
	User UserDTO `json:"user"`
	// ReadAt 该成员最近一次标记阅读的时间（RFC3339）。
	ReadAt string `json:"read_at"`
}

// MessageReferenceDTO 引用消息的紧凑读模型。
type MessageReferenceDTO struct {
	// ID 被引用消息 ID。
	ID string `json:"id"`
	// Sender 被引用消息发送者资料。
	Sender UserDTO `json:"sender"`
	// Type 被引用消息类型。
	Type string `json:"type"`
	// Content 被引用文本的最多 120 个 Unicode 字符预览。
	Content string `json:"content,omitempty"`
	// Media 被引用图片的首图媒体预览。
	Media *MediaDTO `json:"media,omitempty"`
	// IsDeleted 原消息是否已撤回或被管理员删除。
	IsDeleted bool `json:"is_deleted"`
	// IsRecalled 原消息是否由发送者自己撤回。
	IsRecalled bool `json:"is_recalled,omitempty"`
}

// ConversationDTO 会话读模型。
type ConversationDTO struct {
	// ID 会话 ID。
	ID string `json:"id"`
	// Kind 会话形态。
	Kind string `json:"kind"`
	// Title 房间名称；私聊为空。
	Title string `json:"title"`
	// Description 频道简介；其它形态为空。
	Description string `json:"description,omitempty"`
	// ArchivedAt 频道归档时间；归档后只读。
	ArchivedAt *string `json:"archived_at,omitempty"`
	// Owner 房主资料。
	Owner UserDTO `json:"owner"`
	// OnlyAdminsSpeak 房间里只有房主、房管和自动账号能发言与点回应。
	OnlyAdminsSpeak bool `json:"only_admins_speak"`
	// SlowModeSeconds 普通成员两次发言之间至少隔这么多秒，0 为不限。
	SlowModeSeconds int `json:"slow_mode_seconds"`
	// JoinApproval 普通成员邀请的人要等房主或房管同意。
	JoinApproval bool `json:"join_approval"`
	// Removed 当前用户被移出后只能翻之前的消息；仍是成员时省略。
	Removed *RemovedDTO `json:"removed,omitempty"`
	// Members 当前有效成员。
	Members []MemberDTO `json:"members,omitempty"`
	// LastMessage 最近一条消息。
	LastMessage *MessageDTO `json:"last_message,omitempty"`
	// ActiveReplies 灵伴还在写的回复，先写的在前；没有时省略。
	ActiveReplies []MessageDTO `json:"active_replies,omitempty"`
	// UnreadCount 当前用户未读数。
	UnreadCount int64 `json:"unread_count"`
	// IsPinned 当前用户是否把会话置顶。
	IsPinned bool `json:"is_pinned"`
	// UnreadMentionCount 当前用户未读消息中提及自己（含 @所有人）的条数。
	UnreadMentionCount int64 `json:"unread_mention_count"`
	// CreatedAt 创建时间。
	CreatedAt string `json:"created_at"`
	// UpdatedAt 最近更新时间。
	UpdatedAt  string   `json:"updated_at"`
	Federation *v1.Room `json:"federation,omitempty"`
}

// EventDTO SSE 聊天事件信封。
type EventDTO struct {
	// ID 单调递增事件序号。
	ID string `json:"id"`
	// Type 事件类型。
	Type string `json:"type"`
	// Version 事件契约版本。
	Version int `json:"version"`
	// OccurredAt 事件发生时间。
	OccurredAt string `json:"occurred_at"`
	// Data 事件数据。
	Data map[string]any `json:"data"`
	// CustomEmote 新消息正文中自定义表情占位符的解析结果，key 为完整 token。
	// 关系按事件接收者计算；系统表情继续由客户端全局表情目录解析。
	CustomEmote map[string]CustomEmojiRefDTO `json:"custom_emote,omitempty"`
	// Message message.created 事件附带的完整消息快照，前端可直接合入缓存无需回查整页。
	Message *MessageDTO `json:"message,omitempty"`
}

// ListResult 聊天列表 cursor 结果。
type ListResult[T any] struct {
	// Items 当前页数据。
	Items []T `json:"items"`
	// HasMore 是否还有下一页。
	HasMore bool `json:"has_more"`
	// NextCursor 下一页游标。
	NextCursor string `json:"next_cursor,omitempty"`
}

// ListConversations 列出当前用户会话。
func (s *Service) ListConversations(ctx context.Context, userID domainshared.ID, cursorValue string, limit int) (ListResult[ConversationDTO], error) {
	cursor, err := decodeConversationCursor(cursorValue)
	if err != nil {
		return ListResult[ConversationDTO]{}, err
	}
	limit = clampLimit(limit)
	rows, err := s.repo.ListForMember(ctx, userID, cursor, limit+1)
	if err != nil {
		return ListResult[ConversationDTO]{}, err
	}
	result := ListResult[ConversationDTO]{Items: make([]ConversationDTO, 0, min(len(rows), limit))}
	if len(rows) > limit {
		result.HasMore = true
		rows = rows[:limit]
	}
	items, err := s.hydrateConversationList(ctx, rows, userID)
	if err != nil {
		return ListResult[ConversationDTO]{}, err
	}
	result.Items = items
	if result.HasMore && len(rows) > 0 {
		last := rows[len(rows)-1]
		result.NextCursor = encodeConversationCursor(domainchat.ConversationCursor{Pinned: items[len(items)-1].IsPinned, UpdatedAt: last.UpdatedAt, ID: last.ID()})
	}
	return result, nil
}

// CreateConversation 创建私聊或私有房间。
func (s *Service) CreateConversation(ctx context.Context, in CreateConversationInput) (ConversationDTO, error) {
	if in.UserID.IsZero() {
		return ConversationDTO{}, domainshared.Unauthorized("请先登录")
	}
	participants := uniqueIDs(in.ParticipantIDs)
	participants = withoutID(participants, in.UserID)
	now := s.now()
	switch in.Kind {
	case domainchat.ConversationDirect:
		if len(participants) != 1 {
			return ConversationDTO{}, domainshared.BadRequest("私聊必须指定一个其他用户")
		}
		target, err := s.users.FindByID(ctx, participants[0])
		if err != nil {
			return ConversationDTO{}, err
		}
		if target.IsShadow() {
			return ConversationDTO{}, domainshared.Forbidden("远端用户须通过跨站入口发起私聊")
		}
		if existing, err := s.repo.FindDirect(ctx, in.UserID, participants[0]); err == nil {
			_ = s.repo.SaveMember(ctx, mustMember(existing.ID(), in.UserID, domainchat.MemberMember, now))
			_ = s.repo.SaveMember(ctx, mustMember(existing.ID(), participants[0], domainchat.MemberMember, now))
			return s.conversationDTO(ctx, existing, in.UserID, true)
		} else if !errors.Is(err, domainchat.ErrConversationNotFound) {
			return ConversationDTO{}, err
		}
	case domainchat.ConversationRoom:
		if len(participants) == 0 {
			return ConversationDTO{}, domainshared.BadRequest("房间至少需要一名其他成员")
		}
	case domainchat.ConversationSaved:
		saved, err := s.SavedConversation(ctx, in.UserID)
		if err != nil {
			return ConversationDTO{}, err
		}
		return s.conversationDTO(ctx, saved, in.UserID, true)
	default:
		return ConversationDTO{}, domainshared.BadRequest("非法会话类型")
	}
	participantUsers := make([]*domainuser.User, 0, len(participants))
	for _, participantID := range participants {
		user, err := s.users.FindByID(ctx, participantID)
		if err != nil {
			return ConversationDTO{}, err
		}
		if user.IsShadow() {
			return ConversationDTO{}, domainshared.Forbidden("远端用户须通过联邦房间邀请")
		}
		participantUsers = append(participantUsers, user)
	}
	if in.Kind == domainchat.ConversationRoom && strings.TrimSpace(in.Title) == "" {
		names := make([]string, 0, len(participantUsers))
		for _, user := range participantUsers {
			displayName := user.DisplayName().String()
			if displayName == "" {
				displayName = user.Username().String()
			}
			names = append(names, displayName)
		}
		in.Title = generatedRoomTitle(names)
	}
	conversation, err := domainchat.NewConversation(in.Kind, in.UserID, in.Title, now)
	if err != nil {
		return ConversationDTO{}, err
	}
	members := make([]*domainchat.Member, 0, len(participants)+1)
	ownerRole := domainchat.MemberMember
	if in.Kind == domainchat.ConversationRoom {
		ownerRole = domainchat.MemberOwner
	}
	members = append(members, mustMember(conversation.ID(), in.UserID, ownerRole, now))
	for _, participantID := range participants {
		member := mustMember(conversation.ID(), participantID, domainchat.MemberMember, now)
		member.SetInvitedBy(&in.UserID)
		members = append(members, member)
	}
	if err := s.repo.SaveConversation(ctx, conversation, members); err != nil {
		return ConversationDTO{}, err
	}
	switch in.Kind {
	case domainchat.ConversationRoom:
		events, err := s.repo.SaveEvent(ctx, participants, domainchat.EventRoomInvited, map[string]any{"conversation_id": conversation.ID().String()})
		if err != nil {
			return ConversationDTO{}, err
		}
		s.publishRoomInvites(ctx, conversation, in.UserID, participants)
		s.notifyEvents(ctx, events)
	case domainchat.ConversationDirect:
		// 对端不在场：没有会话创建事件就只能刷新才能看到新私聊。
		events, err := s.repo.SaveEvent(ctx, participants, domainchat.EventConversationCreated, map[string]any{"conversation_id": conversation.ID().String()})
		if err != nil {
			return ConversationDTO{}, err
		}
		s.notifyEvents(ctx, events)
	}
	return s.conversationDTO(ctx, conversation, in.UserID, true)
}

// GetConversation 获取当前用户可见的会话详情。
func (s *Service) GetConversation(ctx context.Context, userID, conversationID domainshared.ID) (ConversationDTO, error) {
	conversation, err := s.readableConversation(ctx, conversationID, userID)
	if err != nil {
		return ConversationDTO{}, err
	}
	return s.conversationDTO(ctx, conversation, userID, true)
}

// RenameConversation 修改房间名称。
func (s *Service) RenameConversation(ctx context.Context, in RenameConversationInput) (ConversationDTO, error) {
	conversation, err := s.repo.FindByIDForMember(ctx, in.ConversationID, in.UserID)
	if err != nil {
		return ConversationDTO{}, err
	}
	if conversation.Kind() == domainchat.ConversationChannel {
		return ConversationDTO{}, domainchat.ErrChannelManaged
	}
	member, err := s.repo.FindMember(ctx, in.ConversationID, in.UserID)
	if err != nil || member.Role() != domainchat.MemberOwner {
		return ConversationDTO{}, domainshared.Forbidden("只有房主可以修改房间")
	}
	if err := conversation.Rename(in.Title, s.now()); err != nil {
		return ConversationDTO{}, err
	}
	if err := s.repo.RenameConversation(ctx, conversation); err != nil {
		return ConversationDTO{}, err
	}
	if err := s.saveSystemMessage(ctx, in.ConversationID, in.UserID, "群聊名称已修改为「"+conversation.Title()+"」"); err != nil {
		return ConversationDTO{}, err
	}
	return s.conversationDTO(ctx, conversation, in.UserID, true)
}

// InviteMember 邀请成员加入房间，直接加入并收到提醒；房间要先同意时，普通成员的邀请改为等待
// 房主或房管处理，pending 为 true。
func (s *Service) InviteMember(ctx context.Context, userID, conversationID, inviteeID domainshared.ID) (pending bool, err error) {
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, userID)
	if err != nil {
		return false, err
	}
	if conversation.Kind() == domainchat.ConversationChannel {
		return false, domainchat.ErrChannelManaged
	}
	if conversation.Kind() != domainchat.ConversationRoom {
		return false, domainshared.BadRequest("私聊不能邀请成员")
	}
	inviter, err := s.repo.FindMember(ctx, conversationID, userID)
	if err != nil {
		return false, err
	}
	invitee, err := s.users.FindByID(ctx, inviteeID)
	if err != nil {
		return false, err
	}
	if inviteeID.Equal(userID) {
		return false, domainshared.BadRequest("不能邀请自己")
	}
	if invitee.IsShadow() {
		return false, domainshared.Forbidden("远端用户须通过联邦房间邀请")
	}
	if err := s.requireWritableFederationRoom(ctx, conversationID); err != nil {
		return false, err
	}
	if existing, err := s.repo.FindMember(ctx, conversationID, inviteeID); err == nil && existing.IsActive() {
		return false, domainshared.Conflict("对方已经在房间里了")
	}
	if conversation.Rules().JoinApproval && !inviter.Role().IsAdmin() {
		return true, s.requestJoin(ctx, conversationID, userID, inviteeID)
	}
	return false, s.admitMember(ctx, conversation, userID, userID, invitee)
}

func (s *Service) publishRoomInvites(ctx context.Context, conversation *domainchat.Conversation, inviterID domainshared.ID, inviteeIDs []domainshared.ID) {
	if s.bus == nil {
		return
	}
	events := make([]domainshared.DomainEvent, 0, len(inviteeIDs))
	for _, inviteeID := range inviteeIDs {
		events = append(events, domainchat.NewRoomInvited(conversation.ID(), inviterID, inviteeID, conversation.Title()))
	}
	if len(events) > 0 {
		_ = s.bus.Publish(ctx, events)
	}
}

// publishChannelMentions 频道消息点名提及的人各收一条铃铛通知；不提及自己。
// 频道不支持「@所有人」，这里只有逐个点名的提及。
func (s *Service) publishChannelMentions(ctx context.Context, conversation *domainchat.Conversation, message *domainchat.Message, mentioned []domainshared.ID, preview string) {
	if s.bus == nil || len(mentioned) == 0 {
		return
	}
	events := make([]domainshared.DomainEvent, 0, len(mentioned))
	for _, id := range mentioned {
		if id.Equal(message.SenderID()) {
			continue
		}
		events = append(events, domainchat.NewChannelMentioned(conversation.ID(), message.ID(), message.SenderID(), id, conversation.Title(), preview))
	}
	if len(events) > 0 {
		_ = s.bus.Publish(ctx, events)
	}
}

// RemoveMember 房主或房间管理员移出成员。被移出的人还能翻之前的消息，直到自己从列表拿掉。
func (s *Service) RemoveMember(ctx context.Context, in RemoveMemberInput) error {
	userID, conversationID, targetID := in.ActorID, in.ConversationID, in.TargetUserID
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, userID)
	if err != nil {
		return err
	}
	if conversation.Kind() == domainchat.ConversationChannel {
		return domainchat.ErrChannelManaged
	}
	if conversation.Kind() != domainchat.ConversationRoom {
		return domainshared.BadRequest("私聊没有成员管理")
	}
	actor, err := s.repo.FindMember(ctx, conversationID, userID)
	if err != nil || !actor.Role().IsAdmin() {
		return domainshared.Forbidden("只有房主或房间管理员可以移除成员")
	}
	if targetID.Equal(userID) {
		return domainshared.BadRequest("不能移除自己")
	}
	if targetMember, err := s.repo.FindMember(ctx, conversationID, targetID); err == nil {
		if targetMember.Role() == domainchat.MemberOwner {
			return domainshared.Forbidden("不能移除房主")
		}
		if actor.Role() == domainchat.MemberAdmin && targetMember.Role().IsAdmin() {
			return domainshared.Forbidden("房间管理员不能移除其他管理员")
		}
	} else if !errors.Is(err, domainchat.ErrMemberNotFound) {
		return err
	}
	target, err := s.users.FindByID(ctx, targetID)
	if err != nil {
		return err
	}
	if err := s.requireAuthoritativeFederationRoom(ctx, conversationID); err != nil {
		return err
	}
	if in.Ban && (target.IsShadow() || target.IsBot()) {
		return domainshared.BadRequest("只有本站的成员能加进不能再加入的名单")
	}
	if err := s.repo.RemoveMember(ctx, domainchat.RemoveMemberInput{
		ConversationID: conversationID, UserID: targetID, ActorID: userID,
		KeepReadable: !target.IsBot() && !target.IsShadow(), Ban: in.Ban, At: s.now(),
	}); err != nil {
		return err
	}
	s.logRoom(ctx, conversationID, userID, domainchat.RoomActionRemove, &targetID, removalDetail(in))
	if in.ClearMessages {
		if err := s.clearMessages(ctx, conversationID, targetID, userID); err != nil {
			return err
		}
	}
	if err := s.saveSystemMessage(ctx, conversationID, userID, userToDTO(target).DisplayName+"已被移出群聊"); err != nil {
		return err
	}
	members, err := s.repo.ListMembers(ctx, conversationID, false)
	if err != nil {
		return err
	}
	recipients := append(memberIDs(members), targetID)
	events, err := s.repo.SaveEvent(ctx, recipients, domainchat.EventMemberChanged, map[string]any{"conversation_id": conversationID.String(), "user_id": targetID.String()})
	if err != nil {
		return err
	}
	s.notifyEvents(ctx, events)
	s.notifyMemberModerated(MemberModerationEvent{
		EventID:          domainshared.NewID().String(),
		Action:           "kick",
		ConversationID:   conversationID,
		ConversationName: conversation.Title(),
		TargetUserID:     targetID,
		TargetName:       userToDTO(target).DisplayName,
		ActorUserID:      userID,
		OccurredAt:       s.now().UTC(),
	})
	return nil
}

// LeaveConversation 当前用户离开会话；房主离开时先把房主职责转给最早加入的成员。
func (s *Service) LeaveConversation(ctx context.Context, userID, conversationID domainshared.ID) error {
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, userID)
	if s.rooms != nil && errors.Is(err, domainchat.ErrConversationNotFound) {
		// 已经被移出，离开就是把它从自己的列表拿掉。
		return s.rooms.DismissRemoved(ctx, conversationID, userID)
	}
	if err != nil {
		return err
	}
	if conversation.Kind() == domainchat.ConversationSaved {
		return domainshared.BadRequest("收藏不能离开")
	}
	member, err := s.repo.FindMember(ctx, conversationID, userID)
	if err != nil {
		return err
	}
	leaver, err := s.users.FindByID(ctx, userID)
	if err != nil {
		return err
	}
	now := s.now()
	ownerLeft := conversation.Kind() == domainchat.ConversationRoom && member.Role() == domainchat.MemberOwner
	if ownerLeft && s.federationRoom != nil {
		room, err := s.federationRoom(ctx, conversationID.UUID())
		if err != nil {
			return err
		}
		if room.Federated {
			return domainshared.Conflict("房主离开前须退出房间联邦")
		}
		ownerLeft = !room.ReadOnly
	}
	members, err := s.repo.ListMembers(ctx, conversationID, false)
	if err != nil {
		return err
	}
	recipients := memberIDs(members)
	if ownerLeft {
		var nextOwner *domainchat.Member
		for _, candidate := range members {
			if !candidate.UserID().Equal(userID) {
				nextOwner = candidate
				break
			}
		}
		if nextOwner == nil {
			return s.repo.DeleteConversation(ctx, conversationID)
		}
		if err := conversation.TransferOwnership(nextOwner.UserID(), now); err != nil {
			return err
		}
		if err := s.repo.TransferOwnership(ctx, conversationID, userID, nextOwner.UserID(), now); err != nil {
			return err
		}
	}
	if err := s.repo.LeaveMember(domainchat.WithFederationActor(ctx, userID), conversationID, userID, member.Role(), now); err != nil {
		return err
	}
	leaverName := userToDTO(leaver).DisplayName
	systemContent := leaverName + "已离开群聊"
	if ownerLeft {
		systemContent += "，房主已转交"
	}
	if conversation.Kind() == domainchat.ConversationRoom {
		if err := s.saveSystemMessage(ctx, conversationID, userID, systemContent); err != nil {
			return err
		}
	}
	recipients = withoutID(recipients, userID)
	events, err := s.repo.SaveEvent(ctx, recipients, domainchat.EventMemberChanged, map[string]any{
		"conversation_id": conversationID.String(),
		"user_id":         userID.String(),
	})
	if err != nil {
		return err
	}
	s.notifyEvents(ctx, events)
	return nil
}

// ListMembers 列出当前会话成员。
func (s *Service) ListMembers(ctx context.Context, userID, conversationID domainshared.ID) ([]MemberDTO, error) {
	conversation, err := s.readableConversation(ctx, conversationID, userID)
	if err != nil {
		return nil, err
	}
	members, err := s.repo.ListMembers(ctx, conversationID, false)
	if err != nil {
		return nil, err
	}
	return s.membersToDTO(ctx, readableMembers(conversation, members), userID)
}

// SetConversationMuted 设置当前用户的会话通知静音状态。
func (s *Service) SetConversationMuted(ctx context.Context, userID, conversationID domainshared.ID, muted bool) error {
	if _, err := s.repo.FindByIDForMember(ctx, conversationID, userID); err != nil {
		return err
	}
	return s.repo.SetMemberMuted(ctx, conversationID, userID, muted)
}

// ListMessageReactions 查询当前会话成员可见的消息反应。
func (s *Service) ListMessageReactions(ctx context.Context, userID, conversationID, messageID domainshared.ID) ([]MessageReactionDTO, error) {
	_, message, err := s.validateMessageReactionTarget(ctx, userID, conversationID, messageID, false)
	if err != nil {
		return nil, err
	}
	reactions, err := s.reactions.ListByMessages(ctx, []domainshared.ID{message.ID()}, userID)
	if err != nil {
		return nil, err
	}
	return messageReactionDTOs(reactions[message.ID().String()]), nil
}

// AddMessageReaction 添加聊天消息反应，并向会话成员广播变化事件。
func (s *Service) AddMessageReaction(ctx context.Context, in AddMessageReactionInput) error {
	conversation, message, err := s.validateMessageReactionTarget(ctx, in.UserID, in.ConversationID, in.MessageID, true)
	if err != nil {
		return err
	}
	if in.EmojiID <= 0 {
		return domainshared.BadRequest("表情 ID 无效")
	}
	if err := s.reactions.Add(ctx, message.ID(), in.UserID, in.EmojiID); err != nil {
		return err
	}
	if err := s.publishMessageReactionUpdated(ctx, in.ConversationID, message.ID()); err != nil {
		return err
	}
	if !message.SenderID().Equal(in.UserID) {
		s.notifyMessageReactionChanged(MessageReactionEvent{
			EventID:          domainshared.NewID().String(),
			ConversationID:   in.ConversationID,
			ConversationName: conversation.Title(),
			MessageID:        message.ID(),
			MessageSenderID:  message.SenderID(),
			MessageText:      message.Content(),
			EmojiID:          in.EmojiID,
			ActorUserID:      in.UserID,
			OccurredAt:       s.now(),
		})
	}
	return nil
}

// RemoveMessageReaction 移除当前用户对聊天消息的指定反应。
func (s *Service) RemoveMessageReaction(ctx context.Context, in RemoveMessageReactionInput) error {
	conversation, message, err := s.validateMessageReactionTarget(ctx, in.UserID, in.ConversationID, in.MessageID, true)
	if err != nil {
		return err
	}
	if in.EmojiID <= 0 {
		return domainshared.BadRequest("表情 ID 无效")
	}
	if err := s.reactions.Remove(ctx, message.ID(), in.UserID, in.EmojiID); err != nil {
		return err
	}
	if err := s.publishMessageReactionUpdated(ctx, in.ConversationID, message.ID()); err != nil {
		return err
	}
	if !message.SenderID().Equal(in.UserID) {
		s.notifyMessageReactionChanged(MessageReactionEvent{
			EventID:          domainshared.NewID().String(),
			ConversationID:   in.ConversationID,
			ConversationName: conversation.Title(),
			MessageID:        message.ID(),
			MessageSenderID:  message.SenderID(),
			MessageText:      message.Content(),
			EmojiID:          in.EmojiID,
			ActorUserID:      in.UserID,
			Removed:          true,
			OccurredAt:       s.now(),
		})
	}
	return nil
}

// write 为 true 时是增删反应：归档频道只读，和发消息、编辑一样拒绝。
func (s *Service) validateMessageReactionTarget(ctx context.Context, userID, conversationID, messageID domainshared.ID, write bool) (*domainchat.Conversation, *domainchat.Message, error) {
	if s.reactions == nil {
		return nil, nil, domainshared.Internal("聊天消息反应未配置", nil)
	}
	find := s.readableConversation
	if write {
		find = s.repo.FindByIDForMember
	}
	conversation, err := find(ctx, conversationID, userID)
	if err != nil {
		return nil, nil, err
	}
	if write && conversation.IsArchived() {
		return nil, nil, domainchat.ErrChannelArchived
	}
	if write {
		if err := s.ensureMaySpeak(ctx, conversation, userID); err != nil {
			return nil, nil, err
		}
	}
	message, err := s.repo.FindMessage(ctx, conversationID, messageID)
	if err != nil {
		return nil, nil, err
	}
	if !conversation.Shows(message) {
		return nil, nil, domainchat.ErrMessageNotFound
	}
	if message.DeletedAt() != nil || message.Type() == domainchat.MessageSystem {
		return nil, nil, domainshared.BadRequest("该消息不支持表情")
	}
	return conversation, message, nil
}

func (s *Service) publishMessageReactionUpdated(ctx context.Context, conversationID, messageID domainshared.ID) error {
	members, err := s.repo.ListMembers(ctx, conversationID, false)
	if err != nil {
		return err
	}
	events, err := s.repo.SaveEvent(ctx, memberIDs(members), domainchat.EventMessageReactionUpdated, map[string]any{
		"conversation_id": conversationID.String(),
		"message_id":      messageID.String(),
	})
	if err != nil {
		return err
	}
	s.notifyEvents(ctx, events)
	return nil
}

// ListMessages 列出消息历史。
func (s *Service) ListMessages(ctx context.Context, userID, conversationID domainshared.ID, cursorValue string, limit int) (ListResult[MessageDTO], error) {
	conversation, err := s.readableConversation(ctx, conversationID, userID)
	if err != nil {
		return ListResult[MessageDTO]{}, err
	}
	cursor, err := decodeMessageCursor(cursorValue)
	if err != nil {
		return ListResult[MessageDTO]{}, err
	}
	return s.listMessagePage(ctx, userID, conversationID, cursorFor(conversation, cursor), limit)
}

// listMessagePage 读取一页消息；调用方负责判定查看者能否读这个会话。
func (s *Service) listMessagePage(ctx context.Context, userID, conversationID domainshared.ID, cursor *domainchat.MessageCursor, limit int) (ListResult[MessageDTO], error) {
	limit = clampLimit(limit)
	rows, err := s.repo.ListMessages(ctx, conversationID, cursor, limit+1)
	if err != nil {
		return ListResult[MessageDTO]{}, err
	}
	return s.messagePage(ctx, userID, conversationID, rows, limit)
}

// messagePage 把多取了一条的查询结果组装成一页消息。
func (s *Service) messagePage(ctx context.Context, userID, conversationID domainshared.ID, rows []*domainchat.Message, limit int) (ListResult[MessageDTO], error) {
	result := ListResult[MessageDTO]{Items: make([]MessageDTO, 0, min(len(rows), limit))}
	if len(rows) > limit {
		result.HasMore = true
		rows = rows[:limit]
	}
	reactions, err := s.listMessageReactions(ctx, rows, userID)
	if err != nil {
		return ListResult[MessageDTO]{}, err
	}
	states, err := s.repo.ListMemberReadStates(ctx, conversationID)
	if err != nil {
		return ListResult[MessageDTO]{}, err
	}
	cache, err := s.preloadMessageBatch(ctx, rows, userID, &conversationID, nil)
	if err != nil {
		return ListResult[MessageDTO]{}, err
	}
	for _, row := range rows {
		dto, err := s.hydrateMessageDTO(ctx, cache, row, reactions[row.ID().String()], userID)
		if err != nil {
			return ListResult[MessageDTO]{}, err
		}
		dto.ReadState = readStateFor(row, states, userID)
		result.Items = append(result.Items, dto)
	}
	if result.HasMore && len(rows) > 0 {
		last := rows[len(rows)-1]
		result.NextCursor = encodeMessageCursor(domainchat.MessageCursor{CreatedAt: last.CreatedAt(), ID: last.ID()})
	}
	return result, nil
}

// SendMessage 发送会话消息。
func (s *Service) SendMessage(ctx context.Context, in SendMessageInput) (MessageDTO, error) {
	conversation, err := s.repo.FindByIDForMember(ctx, in.ConversationID, in.UserID)
	if err != nil {
		return MessageDTO{}, err
	}
	if conversation.IsArchived() {
		return MessageDTO{}, domainchat.ErrChannelArchived
	}
	if existing, err := s.repo.FindMessageByIdempotency(ctx, in.ConversationID, in.UserID, in.IdempotencyKey); err == nil {
		return s.messageDTO(ctx, existing, in.UserID)
	} else if !errors.Is(err, domainchat.ErrMessageNotFound) {
		return MessageDTO{}, err
	}
	if err := s.requireWritableFederationRoom(ctx, in.ConversationID); err != nil {
		return MessageDTO{}, err
	}
	if !in.sameTurn {
		var err error
		if ctx, err = s.ensureTurn(ctx, conversation, in.UserID); err != nil {
			return MessageDTO{}, err
		}
	}
	var replyToID *domainshared.ID
	if !in.ReplyToID.IsZero() {
		target, err := s.repo.FindMessage(ctx, in.ConversationID, in.ReplyToID)
		if err != nil {
			return MessageDTO{}, err
		}
		if target.DeletedAt() != nil || target.Type() == domainchat.MessageSystem {
			return MessageDTO{}, domainshared.BadRequest("消息不可引用")
		}
		replyToID = &in.ReplyToID
	}
	if s.customEmojis != nil && in.Content != "" {
		if err := s.customEmojis.ValidateContent(ctx, in.Content, in.UserID); err != nil {
			return MessageDTO{}, err
		}
	}
	mentioned, err := s.validateMentions(ctx, in.ConversationID, in.Content, conversation.Kind())
	if err != nil {
		return MessageDTO{}, err
	}
	now := s.now()
	var message *domainchat.Message
	var files []*domainupload.File
	switch in.Type {
	case domainchat.MessageText:
		message, err = domainchat.NewTextMessage(in.ConversationID, in.UserID, in.Content, in.IdempotencyKey, now, replyToID)
	case domainchat.MessageImage:
		files, err = s.chatImages(ctx, in.MediaIDs, in.UserID)
		if err == nil {
			message, err = domainchat.NewImageMessage(in.ConversationID, in.UserID, in.MediaIDs, in.Content, in.IdempotencyKey, now, replyToID)
		}
		if err == nil && in.Sticker {
			message.MarkSticker()
		}
	case domainchat.MessageVideo:
		files, err = s.chatVideos(ctx, in.MediaIDs, in.UserID)
		if err == nil {
			message, err = domainchat.NewVideoMessage(in.ConversationID, in.UserID, in.MediaIDs, in.Content, in.IdempotencyKey, now, replyToID)
		}
		if err == nil {
			err = message.SetVideoQualities(in.VideoQualities)
		}
	case domainchat.MessageVoice:
		if len(in.MediaIDs) != 1 {
			return MessageDTO{}, domainshared.BadRequest("语音消息需携带单个音频")
		}
		var file *domainupload.File
		if file, err = s.chatVoice(ctx, in.MediaIDs[0], in.UserID); err == nil {
			files = []*domainupload.File{file}
			message, err = domainchat.NewVoiceMessage(in.ConversationID, in.UserID, in.MediaIDs[0], in.Content, in.IdempotencyKey, now, replyToID)
		}
	case domainchat.MessageFile:
		if len(in.MediaIDs) != 1 {
			return MessageDTO{}, domainshared.BadRequest("文件消息需携带单个文件")
		}
		var file *domainupload.File
		if file, err = s.chatFile(ctx, in.MediaIDs[0], in.UserID); err == nil {
			files = []*domainupload.File{file}
			message, err = domainchat.NewFileMessage(in.ConversationID, in.UserID, in.MediaIDs[0], in.Content, in.IdempotencyKey, now, replyToID)
		}
	case domainchat.MessageTweetShare:
		if _, err = s.tweets.FindByID(ctx, in.SharedTweetID); err == nil {
			message, err = domainchat.NewTweetShareMessage(in.ConversationID, in.UserID, in.SharedTweetID, in.Content, in.IdempotencyKey, now, replyToID)
		}
	case domainchat.MessageMusicShare:
		message, err = s.newMusicShareMessage(ctx, in, now, replyToID)
	default:
		err = domainshared.BadRequest("非法消息类型")
	}
	if err != nil {
		return MessageDTO{}, err
	}
	return s.deliverMessage(ctx, conversation, message, files, mentioned)
}

// deliverMessage 保存构造好的新消息并通知成员；files 是消息引用的媒体，mentioned 是正文提到的成员。
func (s *Service) deliverMessage(ctx context.Context, conversation *domainchat.Conversation, message *domainchat.Message, files []*domainupload.File, mentioned []domainshared.ID) (MessageDTO, error) {
	members, err := s.repo.ListMembers(ctx, message.ConversationID(), false)
	if err != nil {
		return MessageDTO{}, err
	}
	if err := s.refuseSpeaker(ctx, conversation, members, message.SenderID()); err != nil {
		return MessageDTO{}, err
	}
	recipients := memberIDs(members)
	if hasMentionAll(message.Content()) {
		mentioned = make([]domainshared.ID, 0, len(members))
		for _, member := range members {
			if member.IsActive() && member.UserID() != message.SenderID() {
				mentioned = append(mentioned, member.UserID())
			}
		}
	}
	if len(files) > 0 {
		if s.mediaRefs != nil {
			fileIDs := make([]domainshared.ID, 0, len(files))
			for _, f := range files {
				fileIDs = append(fileIDs, f.ID())
			}
			if err := s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
				OwnerType:  domainupload.RefOwnerChatMessage,
				OwnerID:    message.ID().String(),
				Field:      "media",
				Protection: domainupload.RefProtectionActive,
				OwnerTitle: "聊天消息 " + message.ID().String()[:8],
				OwnerHref:  "/chat",
			}, domainupload.ReferenceTarget{FileIDs: fileIDs}, ""); err != nil {
				return MessageDTO{}, err
			}
		} else {
			for i, file := range files {
				if err := s.files.UpdateRefCount(ctx, file.ID(), 1); err != nil {
					for _, previous := range files[:i] {
						_ = s.files.UpdateRefCount(ctx, previous.ID(), -1)
					}
					return MessageDTO{}, err
				}
			}
		}
	}
	for _, rendition := range message.VideoRenditions() {
		if rendition.MediaID == nil {
			continue
		}
		if err := s.referenceVideoQuality(ctx, message, rendition); err != nil {
			return MessageDTO{}, err
		}
	}
	preview := "发送了一张图片"
	switch message.Type() {
	case domainchat.MessageText:
		names, err := s.resolveMentions(ctx, message.Content())
		if err != nil {
			return MessageDTO{}, err
		}
		preview = truncatePreview(humanizeMentionTokens(message.Content(), names), 120)
	case domainchat.MessageVideo:
		preview = "发送了一段视频"
	case domainchat.MessageVoice:
		preview = "发送了一条语音"
	case domainchat.MessageFile:
		preview = truncatePreview("发送了文件："+files[0].OriginalName(), 120)
	case domainchat.MessageTweetShare:
		preview = "分享了一条推文"
	case domainchat.MessageMusicShare:
		preview = "分享了一首歌曲"
	}
	payload := map[string]any{"preview": preview}
	if len(mentioned) > 0 {
		payload["mentions"] = mentionIDStrings(mentioned)
	}
	events, err := s.repo.SaveMessage(ctx, message, recipients, payload)
	if err != nil {
		if len(files) > 0 {
			if s.mediaRefs != nil {
				_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerChatMessage, message.ID().String(), "消息发送失败回滚")
			} else {
				for _, file := range files {
					_ = s.files.UpdateRefCount(ctx, file.ID(), -1)
				}
			}
		}
		if existing, findErr := s.repo.FindMessageByIdempotency(ctx, message.ConversationID(), message.SenderID(), message.IdempotencyKey()); findErr == nil {
			return s.messageDTO(ctx, existing, message.SenderID())
		}
		return MessageDTO{}, err
	}
	dto, dtoErr := s.newMessageDTOWithReadState(ctx, message, message.SenderID())
	if dtoErr == nil {
		s.notifyCreatedMessage(ctx, events, message, dto)
	} else {
		s.notifyEvents(ctx, events)
	}
	if conversation.Kind() == domainchat.ConversationChannel {
		if s.asyncPush {
			convCopy, msgCopy, mentionedCopy, previewCopy := conversation, message, slices.Clone(mentioned), preview
			go func() {
				notifyCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
				defer cancel()
				s.publishChannelMentions(notifyCtx, convCopy, msgCopy, mentionedCopy, previewCopy)
			}()
		} else {
			s.publishChannelMentions(ctx, conversation, message, mentioned, preview)
		}
	}
	if dtoErr != nil {
		s.observeMessage(ctx, conversation, message, mentioned)
		return MessageDTO{}, dtoErr
	}
	s.tellObserver(conversation, dto, mentioned, false)
	return dto, nil
}

// SendBotMessage 以自动账号发送消息，并在引用回复成功后推进到被回复消息的阅读位置。
func (s *Service) SendBotMessage(ctx context.Context, in SendMessageInput) (MessageDTO, error) {
	dto, err := s.SendMessage(ctx, in)
	if err != nil || in.ReplyToID.IsZero() || dto.ReplyTo == nil || dto.ReplyTo.ID != in.ReplyToID.String() {
		return dto, err
	}
	if _, err := s.MarkRead(ctx, in.UserID, in.ConversationID, in.ReplyToID); err != nil {
		log.Warn().Err(err).Str("conversation_id", in.ConversationID.String()).Str("message_id", in.ReplyToID.String()).Msg("Bot 回复已发送，但推进已读位置失败")
	}
	return dto, nil
}

// observeMessage 把新消息的读模型快照交给观察者。
//
// viewer 取发送者：观察者只关心正文与作者，自定义表情的 viewer 关系对它无意义。
func (s *Service) observeMessage(ctx context.Context, conversation *domainchat.Conversation, message *domainchat.Message, mentioned []domainshared.ID) {
	if s.observer == nil {
		return
	}
	dto, err := s.messageDTO(ctx, message, message.SenderID())
	if err != nil {
		log.Warn().Err(err).Str("message_id", message.ID().String()).Msg("消息快照组装失败")
		return
	}
	s.tellObserver(conversation, dto, mentioned, false)
}

// MarkRead 更新用户在会话中的阅读位置。
//
// 水位推进时向其他有效成员广播 read.advanced 事件（已读回执的实时通道）；
// 重复标记同一位置不推进水位、不广播。
func (s *Service) MarkRead(ctx context.Context, userID, conversationID, messageID domainshared.ID) (int64, error) {
	if _, err := s.repo.FindByIDForMember(ctx, conversationID, userID); err != nil {
		return 0, err
	}
	var last *domainshared.ID
	var lastMessageAt time.Time
	if !messageID.IsZero() {
		message, err := s.repo.FindMessage(ctx, conversationID, messageID)
		if err != nil {
			return 0, err
		}
		last, lastMessageAt = &messageID, message.CreatedAt()
	} else {
		messages, err := s.repo.ListMessages(ctx, conversationID, nil, 1)
		if err != nil {
			return 0, err
		}
		if len(messages) > 0 {
			id := messages[0].ID()
			last, lastMessageAt = &id, messages[0].CreatedAt()
		}
	}
	readAt := new(time.Time)
	*readAt = s.now()
	position := domainchat.ReconstructReadPosition(conversationID, userID, last, readAt)
	var recipients []domainshared.ID
	var payload map[string]any
	if last != nil {
		members, err := s.repo.ListMembers(ctx, conversationID, false)
		if err != nil {
			return 0, err
		}
		recipients = withoutID(memberIDs(members), userID)
		payload = map[string]any{
			"conversation_id": conversationID.String(),
			"user_id":         userID.String(),
			"last_message_id": last.String(),
			"last_message_at": lastMessageAt.Format(time.RFC3339Nano),
			"read_at":         readAt.Format(time.RFC3339Nano),
		}
	}
	_, events, err := s.repo.SaveReadPosition(ctx, position, recipients, payload)
	if err != nil {
		return 0, err
	}
	s.notifyEvents(ctx, events)
	return s.repo.CountUnread(ctx, conversationID, userID)
}

// UnreadCount 返回当前用户全部未读数。
func (s *Service) UnreadCount(ctx context.Context, userID domainshared.ID) (int64, error) {
	return s.repo.CountAllUnread(ctx, userID)
}

type allUnreadMentionReader interface {
	CountAllUnreadMentions(ctx context.Context, userID domainshared.ID) (int64, error)
}

// UnreadMentionCount 返回当前用户在全部会话中的未读提及总数（含 @所有人）。
func (s *Service) UnreadMentionCount(ctx context.Context, userID domainshared.ID) (int64, error) {
	reader, ok := s.repo.(allUnreadMentionReader)
	if !ok {
		return 0, nil
	}
	return reader.CountAllUnreadMentions(ctx, userID)
}

// ListMessageReaders 列出发送者本人消息的已读成员名单，按标记阅读时间倒序。
func (s *Service) ListMessageReaders(ctx context.Context, userID, conversationID, messageID domainshared.ID) ([]MessageReaderDTO, error) {
	if _, err := s.repo.FindByIDForMember(ctx, conversationID, userID); err != nil {
		return nil, err
	}
	message, err := s.repo.FindMessage(ctx, conversationID, messageID)
	if err != nil {
		return nil, err
	}
	if !message.SenderID().Equal(userID) {
		return nil, domainshared.Forbidden("仅发送者可查看已读名单")
	}
	states, err := s.repo.ListMemberReadStates(ctx, conversationID)
	if err != nil {
		return nil, err
	}
	var readerIDs []domainshared.ID
	readAtByUser := make(map[domainshared.ID]*time.Time)
	for _, state := range states {
		if state.UserID.Equal(userID) || !state.Covers(message) {
			continue
		}
		readerIDs = append(readerIDs, state.UserID)
		readAtByUser[state.UserID] = state.ReadAt
	}
	if len(readerIDs) == 0 {
		return []MessageReaderDTO{}, nil
	}
	users, err := s.users.FindByIDs(ctx, readerIDs)
	if err != nil {
		return nil, err
	}
	type entry struct {
		user   *domainuser.User
		readAt *time.Time
	}
	entries := make([]entry, 0, len(users))
	for _, user := range users {
		entries = append(entries, entry{user: user, readAt: readAtByUser[user.GetID()]})
	}
	// 按时间类型排序：RFC3339Nano 零纳秒省略小数部分，字符串比较会在同秒内反转。
	sort.Slice(entries, func(i, j int) bool {
		a, b := entries[i].readAt, entries[j].readAt
		if a == nil {
			return false
		}
		if b == nil {
			return true
		}
		return a.After(*b)
	})
	readers := make([]MessageReaderDTO, 0, len(entries))
	for _, item := range entries {
		reader := MessageReaderDTO{User: userToDTO(item.user)}
		if item.readAt != nil {
			reader.ReadAt = item.readAt.Format(time.RFC3339Nano)
		}
		readers = append(readers, reader)
	}
	return readers, nil
}

// readStateFor 推导查看者本人消息的已读回执；非本人或系统消息返回 nil。
func readStateFor(message *domainchat.Message, states []domainchat.MemberReadState, viewerID domainshared.ID) *MessageReadStateDTO {
	if message.Type() == domainchat.MessageSystem || !message.SenderID().Equal(viewerID) {
		return nil
	}
	state := &MessageReadStateDTO{}
	for _, member := range states {
		if member.UserID.Equal(viewerID) {
			continue
		}
		state.MemberCount++
		if member.Covers(message) {
			state.ReadCount++
		}
	}
	return state
}

// newMessageDTOWithReadState 构造刚落库新消息的 DTO 与已读回执，跳过无意义的空反应查表。
func (s *Service) newMessageDTOWithReadState(ctx context.Context, message *domainchat.Message, viewerID domainshared.ID) (MessageDTO, error) {
	dto, err := s.messageDTOWithReactions(ctx, message, nil, viewerID)
	if err != nil {
		return MessageDTO{}, err
	}
	if err := s.attachReadState(ctx, &dto, message, viewerID); err != nil {
		return MessageDTO{}, err
	}
	return dto, nil
}

// messageDTOWithReadState 构造消息 DTO 并挂载发送者本人的已读回执。
func (s *Service) messageDTOWithReadState(ctx context.Context, message *domainchat.Message, viewerID domainshared.ID) (MessageDTO, error) {
	dto, err := s.messageDTO(ctx, message, viewerID)
	if err != nil {
		return MessageDTO{}, err
	}
	if err := s.attachReadState(ctx, &dto, message, viewerID); err != nil {
		return MessageDTO{}, err
	}
	return dto, nil
}

// attachReadState 为单条消息 DTO 挂载发送者本人的已读回执。
func (s *Service) attachReadState(ctx context.Context, dto *MessageDTO, message *domainchat.Message, viewerID domainshared.ID) error {
	if message.Type() == domainchat.MessageSystem || !message.SenderID().Equal(viewerID) {
		return nil
	}
	states, err := s.repo.ListMemberReadStates(ctx, message.ConversationID())
	if err != nil {
		return err
	}
	dto.ReadState = readStateFor(message, states, viewerID)
	return nil
}

// DeleteMessage 撤回自己的消息；canManage 时可以删除任何人的，不必在会话里。
func (s *Service) DeleteMessage(ctx context.Context, actorID, conversationID, messageID domainshared.ID, canManage bool) error {
	if !canManage {
		if _, err := s.repo.FindByIDForMember(ctx, conversationID, actorID); err != nil {
			return err
		}
	}
	message, err := s.repo.FindMessage(ctx, conversationID, messageID)
	if err != nil {
		return err
	}
	if !canManage && !message.SenderID().Equal(actorID) {
		return domainshared.Forbidden("只能撤回自己的消息")
	}
	if err := message.Delete(actorID, s.now()); err != nil {
		return err
	}
	members, err := s.repo.ListMembers(ctx, conversationID, false)
	if err != nil {
		return err
	}
	events, err := s.repo.DeleteMessage(ctx, message, memberIDs(members))
	if err != nil {
		return err
	}
	// 删除已经生效，先通知成员，后面的清理失败不影响送达。
	s.notifyEvents(ctx, events)
	if s.observer != nil {
		s.observer.MessageRemoved(conversationID, messageID)
	}
	if s.reactions != nil {
		if err := s.reactions.RemoveByMessage(ctx, message.ID()); err != nil {
			return err
		}
	}
	if s.mediaRefs != nil {
		_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerChatMessage, message.ID().String(), "聊天消息删除")
	} else {
		for _, mediaID := range message.MediaIDs() {
			_ = s.files.UpdateRefCount(ctx, mediaID, -1)
		}
	}
	return nil
}

// EditMessage 编辑发送者自己的消息（规则见 CONTEXT.md「消息编辑」词条）。
//
// 图片消息的媒体引用整体替换：新增媒体先抬引用计数、落库成功后再释放被移除的，
// 与删除消息共享「引用计数只为清理服务、不为展示服务」的口径。
func (s *Service) EditMessage(ctx context.Context, in EditMessageInput) (MessageDTO, error) {
	conversation, err := s.repo.FindByIDForMember(ctx, in.ConversationID, in.UserID)
	if err != nil {
		return MessageDTO{}, err
	}
	if conversation.IsArchived() {
		return MessageDTO{}, domainchat.ErrChannelArchived
	}
	if err := s.ensureMaySpeak(ctx, conversation, in.UserID); err != nil {
		return MessageDTO{}, err
	}
	message, err := s.repo.FindMessage(ctx, in.ConversationID, in.MessageID)
	if err != nil {
		return MessageDTO{}, err
	}
	if message.SenderID() != in.UserID {
		return MessageDTO{}, domainshared.Forbidden("只能编辑自己的消息")
	}
	if poll, err := s.messagePoll(ctx, message, in.UserID); err != nil {
		return MessageDTO{}, err
	} else if poll != nil {
		return MessageDTO{}, domainshared.BadRequest("投票可结束或撤回")
	}
	if card, err := s.messageFederationCard(ctx, message); err != nil {
		return MessageDTO{}, err
	} else if card != nil {
		return MessageDTO{}, domainshared.BadRequest("卡片不能编辑")
	}
	if s.customEmojis != nil && in.Content != "" {
		if err := s.customEmojis.ValidateContent(ctx, in.Content, in.UserID); err != nil {
			return MessageDTO{}, err
		}
	}
	// 编辑同样不允许提及非会话成员；编辑不触发提及推送（只有新消息提醒）。
	if _, err := s.validateMentions(ctx, in.ConversationID, in.Content, conversation.Kind()); err != nil {
		return MessageDTO{}, err
	}
	if message.Type() == domainchat.MessageImage {
		if _, err := s.chatImages(ctx, in.MediaIDs, in.UserID); err != nil {
			return MessageDTO{}, err
		}
	} else if message.Type() == domainchat.MessageVideo && len(in.MediaIDs) > 0 {
		if _, err := s.chatVideos(ctx, in.MediaIDs, in.UserID); err != nil {
			return MessageDTO{}, err
		}
	}
	previousMedia := message.MediaIDs()
	if err := message.Edit(in.Content, in.MediaIDs, s.now()); err != nil {
		return MessageDTO{}, err
	}
	if message.EditedAt() == nil {
		return s.messageDTOWithReadState(ctx, message, in.UserID)
	}
	members, err := s.repo.ListMembers(ctx, in.ConversationID, false)
	if err != nil {
		return MessageDTO{}, err
	}
	var events []domainchat.Event
	if s.mediaRefs != nil {
		if err := s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
			OwnerType:  domainupload.RefOwnerChatMessage,
			OwnerID:    message.ID().String(),
			Field:      "media",
			Protection: domainupload.RefProtectionActive,
			OwnerTitle: "聊天消息 " + message.ID().String()[:8],
			OwnerHref:  "/chat",
		}, domainupload.ReferenceTarget{FileIDs: message.MediaIDs()}, "聊天消息更换图片"); err != nil {
			return MessageDTO{}, err
		}
		if events, err = s.repo.UpdateMessage(ctx, message, memberIDs(members)); err != nil {
			_ = s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
				OwnerType:  domainupload.RefOwnerChatMessage,
				OwnerID:    message.ID().String(),
				Field:      "media",
				Protection: domainupload.RefProtectionActive,
				OwnerTitle: "聊天消息 " + message.ID().String()[:8],
				OwnerHref:  "/chat",
			}, domainupload.ReferenceTarget{FileIDs: previousMedia}, "聊天消息更新回滚")
			return MessageDTO{}, err
		}
	} else {
		added := diffMediaIDs(message.MediaIDs(), previousMedia)
		for i, mediaID := range added {
			if err := s.files.UpdateRefCount(ctx, mediaID, 1); err != nil {
				for _, previous := range added[:i] {
					_ = s.files.UpdateRefCount(ctx, previous, -1)
				}
				return MessageDTO{}, err
			}
		}
		if events, err = s.repo.UpdateMessage(ctx, message, memberIDs(members)); err != nil {
			for _, mediaID := range added {
				_ = s.files.UpdateRefCount(ctx, mediaID, -1)
			}
			return MessageDTO{}, err
		}
		for _, mediaID := range diffMediaIDs(previousMedia, message.MediaIDs()) {
			_ = s.files.UpdateRefCount(ctx, mediaID, -1)
		}
	}
	if message.Type() == domainchat.MessageText && s.notifier != nil {
		for _, event := range events {
			dto := eventEnvelope(event)
			dto.Data["content"] = message.Content()
			dto.Data["edited_at"] = message.EditedAt().Format(time.RFC3339Nano)
			s.notifier.Push(event.UserID, dto)
		}
	} else {
		s.notifyEvents(ctx, events)
	}
	dto, err := s.messageDTOWithReadState(ctx, message, in.UserID)
	if err == nil && s.observer != nil {
		s.tellObserver(conversation, dto, nil, true)
	}
	return dto, err
}

// diffMediaIDs 返回在 next 中出现但不在 previous 中的媒体 ID。
func diffMediaIDs(next, previous []domainshared.ID) []domainshared.ID {
	kept := make(map[domainshared.ID]struct{}, len(previous))
	for _, id := range previous {
		kept[id] = struct{}{}
	}
	var out []domainshared.ID
	for _, id := range next {
		if _, ok := kept[id]; !ok {
			out = append(out, id)
		}
	}
	return out
}

// FindUserByUsername 按用户名精确查询可聊天用户。
func (s *Service) FindUserByUsername(ctx context.Context, username string) (UserDTO, error) {
	name, err := domainuser.ParseUsername(strings.TrimSpace(username))
	if err != nil {
		return UserDTO{}, err
	}
	user, err := s.users.FindByUsername(ctx, name)
	if err != nil {
		return UserDTO{}, err
	}
	return userToDTO(user), nil
}

// ListContacts 按用户名或展示名查找可发起私聊的用户。
func (s *Service) ListContacts(ctx context.Context, userID domainshared.ID, query, cursorValue string, limit int) (ListResult[UserDTO], error) {
	if userID.IsZero() {
		return ListResult[UserDTO]{}, domainshared.Unauthorized("请先登录")
	}
	cursor, err := decodeContactCursor(cursorValue)
	if err != nil {
		return ListResult[UserDTO]{}, err
	}
	limit = clampLimit(limit)
	var afterUsername string
	var afterID domainshared.ID
	if cursor != nil {
		afterUsername = cursor.Username
		afterID = cursor.ID
	}
	users, err := s.users.ListContacts(ctx, strings.TrimSpace(query), userID, afterUsername, afterID, limit+1)
	if err != nil {
		return ListResult[UserDTO]{}, err
	}
	result := ListResult[UserDTO]{Items: make([]UserDTO, 0, min(len(users), limit))}
	if len(users) > limit {
		result.HasMore = true
		users = users[:limit]
	}
	for _, user := range users {
		result.Items = append(result.Items, userToDTO(user))
	}
	if result.HasMore && len(users) > 0 {
		last := users[len(users)-1]
		result.NextCursor = encodeContactCursor(last.Username().String(), last.GetID())
	}
	return result, nil
}

// EventsAfter 返回指定序号之后的 SSE 事件。
func (s *Service) EventsAfter(ctx context.Context, userID domainshared.ID, afterSequence int64, limit int) ([]EventDTO, error) {
	if limit <= 0 || limit > 100 {
		limit = 100
	}
	events, err := s.repo.FindEventsAfter(ctx, userID, afterSequence, limit)
	if err != nil {
		return nil, err
	}
	out := make([]EventDTO, 0, len(events))
	msgCache := make(map[string]*domainchat.Message, len(events))
	baseDTOCache := make(map[string]*MessageDTO, len(events))
	for _, event := range events {
		dto, err := s.eventToDTOWithBaseCache(ctx, event, msgCache, baseDTOCache)
		if err != nil {
			log.Warn().Err(err).Str("event_type", string(event.Type)).Msg("聊天事件载荷组装失败")
			dto = eventEnvelope(event)
		}
		out = append(out, dto)
	}
	return out, nil
}

// PushPublicKey 返回当前 VAPID 公钥；未配置时为空。
func (s *Service) PushPublicKey() string { return s.publicKey }

// HasPushSubscription 核对当前用户的 endpoint SHA-256 指纹，不返回推送凭据。
func (s *Service) HasPushSubscription(ctx context.Context, userID domainshared.ID, endpointHash string) (bool, error) {
	if endpointHash == "" {
		return false, nil
	}
	subs, err := s.repo.ListPushSubscriptions(ctx, userID)
	if err != nil {
		return false, err
	}
	for _, sub := range subs {
		if fmt.Sprintf("%x", sha256.Sum256([]byte(sub.Endpoint))) == endpointHash {
			return true, nil
		}
	}
	return false, nil
}

// SavePushSubscription 注册当前浏览器推送订阅。
func (s *Service) SavePushSubscription(ctx context.Context, userID domainshared.ID, endpoint, p256dh, auth, userAgent string, showPreview bool) error {
	if strings.TrimSpace(endpoint) == "" || strings.TrimSpace(p256dh) == "" || strings.TrimSpace(auth) == "" {
		return domainshared.BadRequest("推送订阅参数不完整")
	}
	now := s.now()
	return s.repo.SavePushSubscription(ctx, &domainchat.PushSubscription{UserID: userID, Endpoint: endpoint, P256DH: p256dh, Auth: auth, UserAgent: userAgent, ShowPreview: showPreview, CreatedAt: now, UpdatedAt: now})
}

// DeletePushSubscription 删除当前用户浏览器推送订阅。
func (s *Service) DeletePushSubscription(ctx context.Context, userID domainshared.ID, endpoint string) error {
	return s.repo.DeletePushSubscription(ctx, userID, endpoint)
}

func (s *Service) conversationDTO(ctx context.Context, conversation *domainchat.Conversation, userID domainshared.ID, includeMembers bool) (ConversationDTO, error) {
	owner, err := s.users.FindByID(ctx, conversation.OwnerID())
	if err != nil {
		return ConversationDTO{}, err
	}
	dto := ConversationDTO{ID: conversation.ID().String(), Kind: string(conversation.Kind()), Title: conversation.Title(), Description: conversation.Description(), ArchivedAt: formatOptionalTime(conversation.ArchivedAt()), Owner: userToDTO(owner), CreatedAt: conversation.CreatedAt.Format(time.RFC3339Nano), UpdatedAt: conversation.UpdatedAt.Format(time.RFC3339Nano)}
	s.fillRoomDTO(ctx, &dto, conversation)
	if s.federationRoom != nil {
		room, err := s.federationRoom(ctx, conversation.ID().UUID())
		if err != nil {
			return ConversationDTO{}, err
		}
		dto.Federation = &room
	}
	unread, err := s.repo.CountUnread(ctx, conversation.ID(), userID)
	if err != nil {
		return ConversationDTO{}, err
	}
	dto.UnreadCount = unread
	if mentionReader, ok := s.repo.(conversationUnreadMentionReader); ok && unread > 0 {
		counts, mentionErr := mentionReader.CountUnreadMentionsByConversations(ctx, []domainshared.ID{conversation.ID()}, userID)
		if mentionErr != nil {
			log.Warn().Err(mentionErr).Str("conversation_id", conversation.ID().String()).Msg("统计会话未读提及数失败")
		} else {
			dto.UnreadMentionCount = counts[conversation.ID().String()]
		}
	}
	latest, err := s.repo.ListMessages(ctx, conversation.ID(), cursorFor(conversation, nil), 1)
	if err != nil {
		return ConversationDTO{}, err
	}
	if len(latest) > 0 {
		last, err := s.messageDTO(ctx, latest[0], userID)
		if err != nil {
			return ConversationDTO{}, err
		}
		dto.LastMessage = &last
	}
	if includeMembers {
		members, err := s.repo.ListMembers(ctx, conversation.ID(), false)
		if err != nil {
			return ConversationDTO{}, err
		}
		members = readableMembers(conversation, members)
		for _, member := range members {
			if member.UserID().Equal(userID) {
				dto.IsPinned = member.PinnedAt() != nil
			}
		}
		dto.Members, err = s.membersToDTO(ctx, members, userID)
		if err != nil {
			return ConversationDTO{}, err
		}
	}
	return dto, nil
}

func (s *Service) membersToDTO(ctx context.Context, members []*domainchat.Member, viewerID domainshared.ID) ([]MemberDTO, error) {
	ids := memberIDs(members)
	lookup := slices.Clone(ids)
	for _, member := range members {
		if inviter := member.InvitedBy(); inviter != nil {
			lookup = append(lookup, *inviter)
		}
	}
	users, err := s.users.FindByIDs(ctx, uniqueIDs(lookup))
	if err != nil {
		return nil, err
	}
	byID := make(map[string]*domainuser.User, len(users))
	for _, user := range users {
		byID[user.GetID().String()] = user
	}
	hidden, err := s.hiddenOnline(ctx, ids)
	if err != nil {
		return nil, err
	}
	descriptions, err := s.botDescriptions(ctx, users)
	if err != nil {
		return nil, err
	}
	out := make([]MemberDTO, 0, len(members))
	for _, member := range members {
		user := byID[member.UserID().String()]
		if user == nil {
			continue
		}
		online := !user.IsBot() && s.isOnline(member.UserID()) && (member.UserID().Equal(viewerID) || !hidden[member.UserID()])
		var invitedBy *UserDTO
		if inviter := member.InvitedBy(); user.IsBot() && inviter != nil && byID[inviter.String()] != nil {
			who := userToDTO(byID[inviter.String()])
			invitedBy = &who
		}
		out = append(out, MemberDTO{
			User:           userToDTO(user),
			Role:           string(member.Role()),
			JoinedAt:       member.JoinedAt().Format(time.RFC3339Nano),
			IsMuted:        member.IsMuted(),
			Online:         online,
			CanSpeak:       !member.IsSilenced(),
			SilencedUntil:  formatOptionalTime(member.SilencedUntil()),
			SilencedReason: member.SilencedReason(),
			Description:    descriptions[user.GetID()],
			InvitedBy:      invitedBy,
		})
	}
	return out, nil
}

// botDescriptions 返回其中机器人的简介。
func (s *Service) botDescriptions(ctx context.Context, users []*domainuser.User) (map[domainshared.ID]string, error) {
	out := map[domainshared.ID]string{}
	var ids []domainshared.ID
	for _, user := range users {
		if user.IsBot() {
			ids = append(ids, user.GetID())
		}
	}
	if s.botRepo == nil || len(ids) == 0 {
		return out, nil
	}
	bots, err := s.botRepo.ListByUserIDs(ctx, ids)
	if err != nil {
		return nil, err
	}
	for _, bot := range bots {
		out[bot.UserID()] = bot.Description()
	}
	return out, nil
}

func (s *Service) messageDTO(ctx context.Context, message *domainchat.Message, viewerUserID domainshared.ID) (MessageDTO, error) {
	var reactions []domainchatreaction.AggregatedReaction
	if message.DeletedAt() == nil {
		byMessage, err := s.listMessageReactions(ctx, []*domainchat.Message{message}, viewerUserID)
		if err != nil {
			return MessageDTO{}, err
		}
		reactions = byMessage[message.ID().String()]
	}
	return s.messageDTOWithReactions(ctx, message, reactions, viewerUserID)
}

func (s *Service) listMessageReactions(ctx context.Context, messages []*domainchat.Message, viewerUserID domainshared.ID) (map[string][]domainchatreaction.AggregatedReaction, error) {
	if s.reactions == nil || len(messages) == 0 {
		return map[string][]domainchatreaction.AggregatedReaction{}, nil
	}
	ids := make([]domainshared.ID, 0, len(messages))
	for _, message := range messages {
		ids = append(ids, message.ID())
	}
	return s.reactions.ListByMessages(ctx, ids, viewerUserID)
}

// messageDTOWithReactions 组装单条消息，与列表页共用同一套预取和水合。
func (s *Service) messageDTOWithReactions(ctx context.Context, message *domainchat.Message, reactions []domainchatreaction.AggregatedReaction, viewerUserID domainshared.ID) (MessageDTO, error) {
	conversationID := message.ConversationID()
	cache, err := s.preloadMessageBatch(ctx, []*domainchat.Message{message}, viewerUserID, &conversationID, nil)
	if err != nil {
		return MessageDTO{}, err
	}
	return s.hydrateMessageDTO(ctx, cache, message, reactions, viewerUserID)
}

// customEmojiBodyPattern 匹配正文中的 [xxx] 占位符（含方括号）。
// 聊天只收集冒号后段为合法 UUID 的自定义表情 token，普通 [name] 继续走客户端表情目录。
var customEmojiBodyPattern = regexp.MustCompile(`\[([^\]]+)\]`)

// resolveCustomEmote 解析正文中的自定义表情占位符，返回 token → 解析结果映射。
// s.customEmojis 为 nil（未注入）或正文不含合法 token 时返回 nil（JSON 省略）。
func (s *Service) resolveCustomEmote(ctx context.Context, content string, viewerUserID domainshared.ID) (map[string]CustomEmojiRefDTO, error) {
	if s.customEmojis == nil || content == "" {
		return nil, nil
	}
	content = appshared.WithoutInlineImagePlaceholders(content)
	var ids []domainshared.ID
	tokenByID := make(map[domainshared.ID][]string)
	seenIDs := make(map[domainshared.ID]struct{})
	for _, m := range customEmojiBodyPattern.FindAllString(content, -1) {
		if len(m) < 2 {
			continue
		}
		if id, ok := appshared.ParseCustomEmojiToken(m[1 : len(m)-1]); ok {
			tokenByID[id] = append(tokenByID[id], m)
			if _, seen := seenIDs[id]; !seen {
				seenIDs[id] = struct{}{}
				ids = append(ids, id)
			}
		}
	}
	if len(ids) == 0 {
		return nil, nil
	}
	refs, err := s.customEmojis.ResolveByIDs(ctx, ids, viewerUserID)
	if err != nil {
		return nil, err
	}
	if len(refs) == 0 {
		return nil, nil
	}
	result := make(map[string]CustomEmojiRefDTO, len(refs))
	for id, ref := range refs {
		ref.CustomEmojiID = id.String()
		for _, token := range tokenByID[id] {
			result[token] = ref
		}
	}
	return result, nil
}

// resolveMentions 解析正文中的提及占位符，返回 token → 被提及用户资料的映射。
// FindByIDs 未返回的 ID 静默省略（与 resolveCustomEmote 对未命中 ID 的口径一致）。
func (s *Service) resolveMentions(ctx context.Context, content string) (map[string]UserDTO, error) {
	ids, tokensByID := parseMentionTokens(content)
	if len(ids) == 0 {
		return nil, nil
	}
	users, err := s.users.FindByIDs(ctx, ids)
	if err != nil {
		return nil, err
	}
	result := make(map[string]UserDTO, len(tokensByID))
	for _, user := range users {
		dto := userToDTO(user)
		for _, token := range tokensByID[user.GetID()] {
			result[token] = dto
		}
	}
	if len(result) == 0 {
		return nil, nil
	}
	return result, nil
}

// validateMentions 校验正文提及的用户都是该会话的有效成员，返回被提及 ID 列表。
//
// 提及会绕过静音推送，因此只允许提及会话内的人；非成员或已离开一律拒绝，
// 避免把会话正文当成向任意用户投递通知的通道。
func (s *Service) validateMentions(ctx context.Context, conversationID domainshared.ID, content string, kind domainchat.ConversationKind) ([]domainshared.ID, error) {
	if hasMentionAll(content) && kind != domainchat.ConversationRoom {
		return nil, domainshared.BadRequest("只有房间支持 @所有人")
	}
	ids, _ := parseMentionTokens(content)
	for _, id := range ids {
		member, err := s.repo.FindMember(ctx, conversationID, id)
		if err != nil || !member.IsActive() {
			return nil, domainshared.BadRequest("被提及的用户不在会话中")
		}
	}
	return ids, nil
}

func botToolCallDTOs(calls []domainchat.BotToolCall) []BotToolCallDTO {
	if len(calls) == 0 {
		return nil
	}
	out := make([]BotToolCallDTO, 0, len(calls))
	for _, call := range calls {
		out = append(out, BotToolCallDTO{
			ID: call.ID, Kind: call.Kind, Name: call.Name, Icon: call.Icon, Detail: call.Detail, Text: call.Text, Sources: call.Sources, Tasks: call.Tasks, Plan: call.Plan, Output: call.Output, Omitted: call.Omitted, Files: call.Files, Attachments: call.Attachments, Status: string(call.Status),
			Arguments: call.Arguments, Result: call.Result, Error: call.Error, DurationMS: call.DurationMS,
		})
	}
	return out
}

func messageReactionDTOs(reactions []domainchatreaction.AggregatedReaction) []MessageReactionDTO {
	result := make([]MessageReactionDTO, 0, len(reactions))
	for _, reaction := range reactions {
		recentUsers := reaction.RecentUsers
		if recentUsers == nil {
			recentUsers = []domainchatreaction.RecentUser{}
		}
		result = append(result, MessageReactionDTO{
			EmojiID: reaction.EmojiID, EmojiName: reaction.EmojiName, EmojiURL: reaction.EmojiURL,
			GifURL: reaction.GifURL, Count: reaction.Count, Self: reaction.Self,
			RecentUsers: recentUsers,
		})
	}
	return result
}

func (s *Service) mediaDTO(ctx context.Context, message *domainchat.Message, mediaID domainshared.ID) (*MediaDTO, error) {
	file, err := s.files.FindByID(ctx, mediaID)
	if err != nil {
		return nil, err
	}
	return localMediaDTO(message, file), nil
}

// localMediaDTO 组装本站附件；文件消息给出按会话成员身份鉴权的下载地址，不暴露存储路径。
func localMediaDTO(message *domainchat.Message, file *domainupload.File) *MediaDTO {
	dto := &MediaDTO{
		ID: file.ID().String(), URL: file.URL(), Thumbnail: file.Thumbnail(),
		MIMEType: file.MimeType(), Size: file.Size(), Width: file.Width(), Height: file.Height(),
	}
	if message.IsSticker() {
		dto.EmojiSize = "sticker"
	}
	if file.Purpose() == domainupload.PurposeChatFile {
		dto.Name = domainupload.CleanFileName(file.OriginalName())
		dto.URL = "/api/v1/chat/conversations/" + message.ConversationID().String() + "/messages/" + message.ID().String() + "/files/" + dto.ID
	}
	return dto
}

func (s *Service) sharedTweetDTO(ctx context.Context, tweetID domainshared.ID, views map[string]apptweet.TweetDTO) (*SharedTweetDTO, error) {
	if s.tweetReader != nil {
		view, ok := views[tweetID.String()]
		if !ok {
			return &SharedTweetDTO{ID: tweetID.String(), IsDeleted: true}, nil
		}
		return &SharedTweetDTO{ID: view.ID, Author: &UserDTO{ID: view.Author.ID, Username: view.Author.Username, AvatarURL: view.Author.AvatarURL}, Content: view.Content, Images: view.Images, CreatedAt: view.CreatedAt, QuoteOf: view.QuoteOf, ExternalTweet: view.ExternalTweet, QuotedTweet: view.QuotedTweet}, nil
	}
	t, err := s.tweets.FindByID(ctx, tweetID)
	if err != nil {
		if errors.Is(err, domaintweet.ErrNotFound) {
			return &SharedTweetDTO{ID: tweetID.String(), IsDeleted: true}, nil
		}
		return nil, err
	}
	author, err := s.users.FindByID(ctx, t.AuthorID())
	if err != nil {
		return nil, err
	}
	authorDTO := userToDTO(author)
	dto := &SharedTweetDTO{
		ID: t.ID().String(), Author: &authorDTO, Content: t.Content(), Images: apptweet.ImageRefsToDTOs(t.Images()),
		CreatedAt: t.CreatedAt().Format(time.RFC3339Nano),
	}
	if quote := t.QuoteOf(); quote != nil {
		id := quote.String()
		dto.QuoteOf = &id
	}
	return dto, nil
}

// stripChatImageTokens 剥离内联图片占位符并修剪空白，供预览等人类可读场景使用。
func stripChatImageTokens(content string) string {
	return strings.TrimSpace(appshared.WithoutInlineImagePlaceholders(content))
}

// stripChatEmojiTokens 剥离正文中的表情占位符（系统 [name] 或自定义 [name:uuid]）。
// 引用预览（MessageReferenceDTO）不携带 custom_emote 解析结果，无法把占位符还原成
// 表情图片；裸吐占位符文本（如 "[1:<uuid>]"）对用户不可读，剥离后只留环绕文字，
// 与图片占位符的预览处理方式一致。
func stripChatEmojiTokens(content string) string {
	return strings.TrimSpace(customEmojiBodyPattern.ReplaceAllString(content, ""))
}

func truncatePreview(content string, maxRunes int) string {
	runes := []rune(content)
	if len(runes) <= maxRunes {
		return content
	}
	return string(runes[:maxRunes]) + "…"
}

// chatImages 按入参顺序校验并加载全部图片媒体；空列表与零值 ID 同样拒绝。
func (s *Service) chatImages(ctx context.Context, mediaIDs []domainshared.ID, userID domainshared.ID) ([]*domainupload.File, error) {
	if len(mediaIDs) == 0 {
		return nil, domainshared.BadRequest("图片媒体不能为空")
	}
	files := make([]*domainupload.File, 0, len(mediaIDs))
	for _, mediaID := range mediaIDs {
		file, err := s.chatImage(ctx, mediaID, userID)
		if err != nil {
			return nil, err
		}
		files = append(files, file)
	}
	return files, nil
}

func (s *Service) chatImage(ctx context.Context, mediaID, userID domainshared.ID) (*domainupload.File, error) {
	if mediaID.IsZero() {
		return nil, domainshared.BadRequest("图片媒体不能为空")
	}
	file, err := s.files.FindByID(ctx, mediaID)
	if err != nil {
		return nil, err
	}
	if !file.OwnerID().Equal(userID) || file.Status() != domainupload.StatusReady || !strings.HasPrefix(file.MimeType(), "image/") || !isPublicPurpose(file.Purpose()) {
		return nil, domainshared.Forbidden("图片媒体不可用于聊天")
	}
	return file, nil
}

const maxChatVideoSize = 50 << 20 // 50 MiB

func (s *Service) chatVideos(ctx context.Context, mediaIDs []domainshared.ID, userID domainshared.ID) ([]*domainupload.File, error) {
	if len(mediaIDs) != 1 {
		return nil, domainshared.BadRequest("视频消息需携带单个视频")
	}
	file, err := s.chatVideo(ctx, mediaIDs[0], userID)
	if err != nil {
		return nil, err
	}
	return []*domainupload.File{file}, nil
}

func (s *Service) chatVideo(ctx context.Context, mediaID, userID domainshared.ID) (*domainupload.File, error) {
	if mediaID.IsZero() {
		return nil, domainshared.BadRequest("视频媒体不能为空")
	}
	file, err := s.files.FindByID(ctx, mediaID)
	if err != nil {
		return nil, err
	}
	if !file.OwnerID().Equal(userID) || file.Status() != domainupload.StatusReady || !isAllowedChatVideoMIME(file.MimeType()) || !isPublicPurpose(file.Purpose()) {
		return nil, domainshared.Forbidden("视频媒体不可用于聊天")
	}
	if file.Size() > maxChatVideoSize {
		return nil, domainshared.BadRequest("视频文件过大（上限 50MB）")
	}
	return file, nil
}

func (s *Service) chatVoice(ctx context.Context, mediaID, userID domainshared.ID) (*domainupload.File, error) {
	if mediaID.IsZero() {
		return nil, domainshared.BadRequest("语音媒体不能为空")
	}
	file, err := s.files.FindByID(ctx, mediaID)
	if err != nil {
		return nil, err
	}
	if !file.OwnerID().Equal(userID) || file.Status() != domainupload.StatusReady || !FederationAudioMIME(file.MimeType()) || !isPublicPurpose(file.Purpose()) {
		return nil, domainshared.Forbidden("语音媒体不可用于聊天")
	}
	if file.Size() > MaxFederationAudioSize {
		return nil, domainshared.BadRequest("语音文件过大（上限 10MB）")
	}
	return file, nil
}

func isAllowedChatVideoMIME(mimeType string) bool {
	switch NormalizeFederationMIME(mimeType) {
	case "video/mp4", "video/webm", "video/quicktime":
		return true
	default:
		return false
	}
}

func federatedMediaMessageType(media []MediaDTO) domainchat.MessageType {
	for _, item := range media {
		if item.Name != "" {
			return domainchat.MessageFile
		}
		if FederationVideoMIME(item.MIMEType) {
			return domainchat.MessageVideo
		}
		if FederationAudioMIME(item.MIMEType) {
			return domainchat.MessageVoice
		}
	}
	return domainchat.MessageImage
}

// isPublicPurpose 判断附件能否作为图片、视频或语音发送。
//
// 重复上传会沿用这个人以前的同一份文件，它的用途可能是头像、封面等任何一种，都要能发；
// 只有文件消息的附件没有公开地址。
func isPublicPurpose(purpose string) bool { return purpose != domainupload.PurposeChatFile }

// notifyEvents 实时推送事件，再给需要的事件发浏览器通知。
func (s *Service) notifyEvents(ctx context.Context, events []domainchat.Event) {
	s.pushBrowser(ctx, s.pushEvents(ctx, events))
}

// notifyCreatedMessage 复用已水合的新消息快照推送 SSE 与浏览器通知，避免按收件人重复查库与重复水合。
func (s *Service) notifyCreatedMessage(ctx context.Context, events []domainchat.Event, message *domainchat.Message, senderDTO MessageDTO) {
	if len(events) == 0 {
		return
	}
	cacheKey := message.ConversationID().String() + ":" + message.ID().String()
	msgCache := map[string]*domainchat.Message{cacheKey: message}
	baseCopy := senderDTO
	baseCopy.ClientMessageID = ""
	baseCopy.CustomEmote = nil
	baseCopy.ReadState = nil
	baseDTOCache := map[string]*MessageDTO{cacheKey: &baseCopy}
	s.pushBrowser(ctx, s.pushEventsWithCache(ctx, events, msgCache, baseDTOCache, senderDTO.ReadState))
}

// pushEvents 把事件推给在线用户，返回其中还应当发浏览器通知的。
func (s *Service) pushEvents(ctx context.Context, events []domainchat.Event) []domainchat.Event {
	if len(events) == 0 {
		return nil
	}
	return s.pushEventsWithCache(ctx, events, make(map[string]*domainchat.Message), make(map[string]*MessageDTO), nil)
}

func (s *Service) pushEventsWithCache(ctx context.Context, events []domainchat.Event, msgCache map[string]*domainchat.Message, baseDTOCache map[string]*MessageDTO, senderReadState *MessageReadStateDTO) []domainchat.Event {
	pushEvents := make([]domainchat.Event, 0, len(events))

	// 第一阶段：优先完成全部在线用户的 SSE 实时推送，不被外网 Web Push 端点或逐成员查库阻塞。
	for _, event := range events {
		if s.notifier != nil {
			dto, err := s.eventToDTOWithBaseCache(ctx, event, msgCache, baseDTOCache, senderReadState)
			if err != nil {
				log.Warn().Err(err).Str("event_type", string(event.Type)).Msg("聊天事件载荷组装失败")
				dto = eventEnvelope(event)
			}
			s.notifier.Push(event.UserID, dto)
		}
		if event.Type != domainchat.EventMessageCreated && event.Type != domainchat.EventRoomInvited {
			continue
		}
		if event.Type == domainchat.EventMessageCreated {
			if senderID, ok := event.Payload["sender_id"].(string); ok && senderID == event.UserID.String() {
				continue
			}
		}
		pushEvents = append(pushEvents, event)
	}
	return pushEvents
}

// pushBrowser 通过 Web Push 通知不在页面上的用户。
func (s *Service) pushBrowser(ctx context.Context, pushEvents []domainchat.Event) {
	if len(pushEvents) == 0 {
		return
	}
	if _, noop := s.push.(NoopPushSender); noop || s.push == nil {
		return
	}
	if s.asyncPush {
		s.enqueueAsyncPush(pushEvents)
		return
	}
	s.deliverPushNotifications(ctx, pushEvents)
}

// enqueueAsyncPush 将 Web Push 批次投递到有界队列与受限工作池（最多 16 协程、256 批次）。
// 外部推送端点持续阻塞时直接丢弃溢出批次，防止协程数与待推送事件切片无界膨胀。
func (s *Service) enqueueAsyncPush(items []domainchat.Event) {
	s.pushMu.Lock()
	if s.pushClosed {
		s.pushMu.Unlock()
		return
	}
	if s.pushQueue == nil {
		s.pushQueue = make(chan []domainchat.Event, maxAsyncPushQueue)
	}
	if s.pushCtx == nil {
		s.pushCtx, s.pushCancel = context.WithCancel(context.Background())
	}
	select {
	case s.pushQueue <- items:
	default:
		s.pushMu.Unlock()
		log.Warn().Int("dropped_events", len(items)).Msg("异步 Web Push 队列已满，丢弃积压批次以保护实时链路")
		return
	}
	if s.pushActiveWorkers < maxAsyncPushWorkers {
		s.pushActiveWorkers++
		s.pushWG.Add(1)
		baseCtx := s.pushCtx
		go s.runAsyncPushWorker(baseCtx)
	}
	s.pushMu.Unlock()
}

func (s *Service) runAsyncPushWorker(baseCtx context.Context) {
	defer s.pushWG.Done()
	for {
		s.pushMu.Lock()
		if s.pushClosed {
			s.pushActiveWorkers--
			s.pushMu.Unlock()
			return
		}
		select {
		case items := <-s.pushQueue:
			s.pushMu.Unlock()
			pushCtx, cancel := context.WithTimeout(baseCtx, 15*time.Second)
			s.deliverPushNotifications(pushCtx, items)
			cancel()
		default:
			s.pushActiveWorkers--
			s.pushMu.Unlock()
			return
		}
	}
}

func (s *Service) deliverPushNotifications(ctx context.Context, events []domainchat.Event) {
	for _, event := range events {
		conversationID, err := eventConversationID(event)
		if err != nil {
			continue
		}
		mentioned := event.Type == domainchat.EventMessageCreated && payloadHasID(event.Payload["mentions"], event.UserID)
		member, err := s.repo.FindMember(ctx, conversationID, event.UserID)
		// 被提及者绕过静音：静音是「别为日常消息吵我」，不是「别叫我」。
		if err != nil || !member.IsActive() || (member.IsMuted() && !mentioned) {
			continue
		}
		subs, err := s.repo.ListPushSubscriptions(ctx, event.UserID)
		if err != nil {
			log.Warn().Err(err).Str("user_id", event.UserID.String()).Msg("查询聊天推送订阅失败")
			continue
		}
		payload := PushPayload{Title: "Violet 聊天", Body: "收到一条新消息", URL: "/chat", Tag: "violet-chat"}
		switch {
		case event.Type == domainchat.EventRoomInvited:
			payload.Title = "新的聊天邀请"
			payload.Body = "你被邀请加入一个私有房间"
			payload.Tag = "violet-chat-invite"
		case mentioned:
			payload.Title = "有人提到了你"
			payload.Body = "在聊天中提到了你"
			payload.Tag = "violet-chat-mention"
		}
		for _, subscription := range subs {
			notification := payload
			if event.Type == domainchat.EventMessageCreated && subscription.ShowPreview {
				if preview, ok := event.Payload["preview"].(string); ok && preview != "" {
					notification.Body = preview
				}
			}
			if err := s.push.Send(ctx, subscription, notification); err != nil {
				if errors.Is(err, ErrPushSubscriptionExpired) {
					if err := s.repo.DeletePushSubscription(ctx, event.UserID, subscription.Endpoint); err != nil {
						log.Warn().Err(err).Str("user_id", event.UserID.String()).Msg("清理失效聊天推送订阅失败")
					}
				} else {
					log.Warn().Err(err).Int64("event_sequence", event.Sequence).Str("user_id", event.UserID.String()).Msg("聊天浏览器推送失败，保留订阅供后续消息使用")
				}
			}
		}
	}
}
func (s *Service) saveSystemMessage(ctx context.Context, conversationID, senderID domainshared.ID, content string) error {
	message, err := domainchat.NewSystemMessage(
		conversationID,
		senderID,
		content,
		"system:"+domainshared.NewID().String(),
		s.now(),
	)
	if err != nil {
		return err
	}
	members, err := s.repo.ListMembers(ctx, conversationID, false)
	if err != nil {
		return err
	}
	events, err := s.repo.SaveMessage(ctx, message, memberIDs(members), map[string]any{
		"preview": message.Content(),
	})
	if err != nil {
		return err
	}
	s.notifyEvents(ctx, events)
	return nil
}

func eventConversationID(event domainchat.Event) (domainshared.ID, error) {
	value, ok := event.Payload["conversation_id"].(string)
	if !ok {
		return domainshared.ID{}, domainshared.BadRequest("聊天事件缺少会话 ID")
	}
	return domainshared.ParseID(value)
}

// payloadHasID 判断事件 payload 中的 ID 字符串数组是否包含指定 ID。
//
// 兼容两种运行时形态：事件从 JSONB 反序列化回来是 []any（见 eventToDomain），
// 而同事务内直接透传内存 payload 时仍是 []string。
func payloadHasID(value any, id domainshared.ID) bool {
	target := id.String()
	switch items := value.(type) {
	case []any:
		for _, item := range items {
			if s, ok := item.(string); ok && s == target {
				return true
			}
		}
	case []string:
		for _, item := range items {
			if item == target {
				return true
			}
		}
	}
	return false
}

func (s *Service) eventToDTO(ctx context.Context, event domainchat.Event) (EventDTO, error) {
	return s.eventToDTOCached(ctx, event, nil)
}

func (s *Service) eventToDTOCached(ctx context.Context, event domainchat.Event, msgCache map[string]*domainchat.Message) (EventDTO, error) {
	return s.eventToDTOWithBaseCache(ctx, event, msgCache, nil)
}

func (s *Service) eventToDTOWithBaseCache(ctx context.Context, event domainchat.Event, msgCache map[string]*domainchat.Message, baseDTOCache map[string]*MessageDTO, senderReadState ...*MessageReadStateDTO) (EventDTO, error) {
	dto := eventEnvelope(event)
	if event.Type != domainchat.EventMessageCreated {
		return dto, nil
	}
	conversationID, err := eventConversationID(event)
	if err != nil {
		return dto, nil
	}
	messageIDValue, ok := event.Payload["message_id"].(string)
	if !ok {
		return dto, nil
	}
	messageID, err := domainshared.ParseID(messageIDValue)
	if err != nil {
		return dto, nil
	}
	var message *domainchat.Message
	cacheKey := conversationID.String() + ":" + messageID.String()
	if msgCache != nil {
		if cached, found := msgCache[cacheKey]; found {
			message = cached
		}
	}
	if message == nil {
		message, err = s.repo.FindMessage(ctx, conversationID, messageID)
		if err != nil {
			if errors.Is(err, domainchat.ErrMessageNotFound) {
				return dto, nil
			}
			return EventDTO{}, err
		}
		if msgCache != nil {
			msgCache[cacheKey] = message
		}
	}
	if message == nil {
		return dto, nil
	}

	// 按事件接收者解析自定义表情关系（owned/favorited/none）。
	if s.customEmojis != nil && message.HasTextContent() && strings.Contains(message.Content(), "[") {
		dto.CustomEmote, err = s.resolveCustomEmote(ctx, message.Content(), event.UserID)
		if err != nil {
			return EventDTO{}, err
		}
	}

	// 为 message.created 附带完整消息快照，让在线客户端零延迟直插缓存。
	// 同条消息在群内多收件人之间复用基础水合结果，仅按查看者差异填充 client_message_id 与 custom_emote。
	if s.users != nil {
		var base *MessageDTO
		if baseDTOCache != nil {
			base = baseDTOCache[cacheKey]
		}
		if base == nil {
			cache, preloadErr := s.preloadMessageBatch(ctx, []*domainchat.Message{message}, domainshared.ID{}, &conversationID, nil)
			if preloadErr != nil {
				log.Warn().Err(preloadErr).Str("message_id", message.ID().String()).Msg("聊天实时事件消息预加载失败，降级为轻量信封")
			} else {
				hydrated, hydrateErr := s.hydrateMessageDTO(ctx, cache, message, nil, domainshared.ID{})
				if hydrateErr != nil {
					log.Warn().Err(hydrateErr).Str("message_id", message.ID().String()).Msg("聊天实时事件消息水合失败，降级为轻量信封")
				} else {
					base = &hydrated
					if baseDTOCache != nil {
						baseDTOCache[cacheKey] = base
					}
				}
			}
		}
		if base != nil {
			viewerCopy := *base
			if message.SenderID().Equal(event.UserID) {
				viewerCopy.ClientMessageID = message.IdempotencyKey()
				if len(senderReadState) > 0 && senderReadState[0] != nil {
					rs := *senderReadState[0]
					viewerCopy.ReadState = &rs
				} else if err := s.attachReadState(ctx, &viewerCopy, message, event.UserID); err != nil {
					log.Warn().Err(err).Str("message_id", message.ID().String()).Msg("聊天实时事件挂载发送者已读回执失败")
				}
			} else {
				viewerCopy.ClientMessageID = ""
				viewerCopy.ReadState = nil
			}
			if dto.CustomEmote != nil {
				viewerCopy.CustomEmote = dto.CustomEmote
			}
			dto.Message = &viewerCopy
		}
	}

	return dto, nil
}

func eventEnvelope(event domainchat.Event) EventDTO {
	data := make(map[string]any, len(event.Payload))
	for key, value := range event.Payload {
		data[key] = value
	}
	return EventDTO{
		ID:         fmt.Sprint(event.Sequence),
		Type:       string(event.Type),
		Version:    1,
		OccurredAt: event.CreatedAt.Format(time.RFC3339Nano),
		Data:       data,
	}
}

func userToDTO(user *domainuser.User) UserDTO {
	username := user.Username().String()
	displayName := user.DisplayName().String()
	if displayName == "" {
		displayName = username
	}
	return UserDTO{
		ID:           user.GetID().String(),
		Username:     username,
		DisplayName:  displayName,
		AvatarURL:    user.AvatarURL(),
		IsBot:        user.IsBot(),
		IsSiteOwner:  user.IsRoot(),
		FederationID: user.FederationID(),
		SiteBadges:   user.SiteBadges(),
	}
}

func memberIDs(members []*domainchat.Member) []domainshared.ID {
	ids := make([]domainshared.ID, 0, len(members))
	for _, member := range members {
		if member.IsActive() {
			ids = append(ids, member.UserID())
		}
	}
	return ids
}

func generatedRoomTitle(names []string) string {
	title := strings.Join(names, "、")
	runes := []rune(title)
	if len(runes) <= domainchat.MaxRoomTitleLength {
		return title
	}
	return string(runes[:domainchat.MaxRoomTitleLength-1]) + "…"
}
func uniqueIDs(ids []domainshared.ID) []domainshared.ID {
	seen := make(map[string]struct{}, len(ids))
	out := make([]domainshared.ID, 0, len(ids))
	for _, id := range ids {
		if id.IsZero() {
			continue
		}
		if _, ok := seen[id.String()]; ok {
			continue
		}
		seen[id.String()] = struct{}{}
		out = append(out, id)
	}
	return out
}

func withoutID(ids []domainshared.ID, excluded domainshared.ID) []domainshared.ID {
	out := ids[:0]
	for _, id := range ids {
		if !id.Equal(excluded) {
			out = append(out, id)
		}
	}
	return out
}

func mustMember(conversationID, userID domainshared.ID, role domainchat.MemberRole, now time.Time) *domainchat.Member {
	member, _ := domainchat.NewMember(conversationID, userID, role, now)
	return member
}

func clampLimit(limit int) int {
	if limit <= 0 {
		return defaultLimit
	}
	if limit > maxLimit {
		return maxLimit
	}
	return limit
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func encodeConversationCursor(cursor domainchat.ConversationCursor) string {
	raw := cursor.UpdatedAt.UTC().Format(time.RFC3339Nano) + cursorSep + cursor.ID.String() + cursorSep + strconv.FormatBool(cursor.Pinned)
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

func decodeConversationCursor(value string) (*domainchat.ConversationCursor, error) {
	if value == "" {
		return nil, nil
	}
	raw, err := base64.RawURLEncoding.DecodeString(value)
	if err != nil {
		return nil, domainshared.BadRequest("非法的分页游标")
	}
	parts := strings.Split(string(raw), cursorSep)
	if len(parts) != 3 {
		return nil, domainshared.BadRequest("非法的分页游标")
	}
	updatedAt, err := time.Parse(time.RFC3339Nano, parts[0])
	if err != nil {
		return nil, domainshared.BadRequest("非法的分页游标")
	}
	id, err := domainshared.ParseID(parts[1])
	if err != nil {
		return nil, domainshared.BadRequest("非法的分页游标")
	}
	pinned, err := strconv.ParseBool(parts[2])
	if err != nil {
		return nil, domainshared.BadRequest("非法的分页游标")
	}
	return &domainchat.ConversationCursor{Pinned: pinned, UpdatedAt: updatedAt, ID: id}, nil
}

type contactCursor struct {
	Username string
	ID       domainshared.ID
}

func encodeContactCursor(username string, id domainshared.ID) string {
	raw := username + cursorSep + id.String()
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

func decodeContactCursor(value string) (*contactCursor, error) {
	if value == "" {
		return nil, nil
	}
	raw, err := base64.RawURLEncoding.DecodeString(value)
	if err != nil {
		return nil, domainshared.BadRequest("非法的分页游标")
	}
	parts := strings.Split(string(raw), cursorSep)
	if len(parts) != 2 || parts[0] == "" {
		return nil, domainshared.BadRequest("非法的分页游标")
	}
	id, err := domainshared.ParseID(parts[1])
	if err != nil {
		return nil, domainshared.BadRequest("非法的分页游标")
	}
	return &contactCursor{Username: parts[0], ID: id}, nil
}

func encodeMessageCursor(cursor domainchat.MessageCursor) string {
	raw := cursor.CreatedAt.UTC().Format(time.RFC3339Nano) + cursorSep + cursor.ID.String()
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

func decodeMessageCursor(value string) (*domainchat.MessageCursor, error) {
	if value == "" {
		return nil, nil
	}
	raw, err := base64.RawURLEncoding.DecodeString(value)
	if err != nil {
		return nil, domainshared.BadRequest("非法的分页游标")
	}
	parts := strings.Split(string(raw), cursorSep)
	if len(parts) != 2 {
		return nil, domainshared.BadRequest("非法的分页游标")
	}
	createdAt, err := time.Parse(time.RFC3339Nano, parts[0])
	if err != nil {
		return nil, domainshared.BadRequest("非法的分页游标")
	}
	id, err := domainshared.ParseID(parts[1])
	if err != nil {
		return nil, domainshared.BadRequest("非法的分页游标")
	}
	return &domainchat.MessageCursor{CreatedAt: createdAt, ID: id}, nil
}
