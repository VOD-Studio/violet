// Package mofubot 编排本站与 MofuBot 的往来：推送公开内容、签发用户身份、
// 代表用户执行功能，以及处理需要本人确认的操作。
package mofubot

import (
	"context"
	"encoding/json"
	"time"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	domain "violet-api/internal/domain/mofubot"
	domainmusic "violet-api/internal/domain/music"
)

// Request 发给本站自身接口的一次请求。
type Request struct {
	Method string
	// Path 已填好参数的路径，不含 /api/v1 前缀。
	Path  string
	Query map[string][]string
	Body  json.RawMessage
	// SessionID 留空表示以访客身份请求。
	SessionID string
	ClientIP  string
	UserAgent string
}

// Response 接口的响应。
type Response struct {
	Status int
	Body   []byte
}

// Dispatcher 把请求交给本站自己的路由处理。
// 登录、权限、限流和审计因此与用户在页面上操作时完全一致。
type Dispatcher interface {
	Do(ctx context.Context, req Request) (*Response, error)
}

// Store 保存授权与待确认的操作。
type Store interface {
	SaveGrant(ctx context.Context, grant domain.Grant, ttl time.Duration) error
	// Grant 不存在时返回 nil。
	Grant(ctx context.Context, id string) (*domain.Grant, error)
	// UserGrants 返回该用户尚未过期的全部授权。
	UserGrants(ctx context.Context, userID string) ([]domain.Grant, error)
	DeleteGrants(ctx context.Context, userID string, ids []string) error
	SaveConfirmation(ctx context.Context, c domain.Confirmation, ttl time.Duration) error
	// Confirmation 不存在时返回 nil。
	Confirmation(ctx context.Context, id string) (*domain.Confirmation, error)
	// ClaimConfirmation 取走一次确认，只有一个调用方能得到 true。
	ClaimConfirmation(ctx context.Context, id string) (bool, error)
}

// ActionCardStore 保存并并发防重提交私聊交互卡片。
type ActionCardStore interface {
	SaveActionCard(ctx context.Context, card domain.ActionCard, ttl time.Duration) error
	ActionCard(ctx context.Context, id string) (*domain.ActionCard, error)
	ClaimActionCard(ctx context.Context, id string, ttl time.Duration) (bool, error)
	ReleaseActionCard(ctx context.Context, id string) error
}

// SiteCommand 是向 MofuBot 声明的网站斜杠命令，命中后不经对话模型直接派发给网站。
type SiteCommand struct {
	Name            string            `json:"name"`
	Aliases         []string          `json:"aliases,omitempty"`
	Description     string            `json:"description"`
	Locales         map[string]string `json:"locales,omitempty"`
	DirectOnly      bool              `json:"direct_only,omitempty"`
	Admin           bool              `json:"admin,omitempty"`
	RequiresMention bool              `json:"requires_mention,omitempty"`
}

// ChatEvent 是上报给 MofuBot 的群成员治理事件（禁言或踢出），用于触发匹配的自动守护任务。
type ChatEvent struct {
	EventID      string    `json:"event_id"`
	Type         string    `json:"type"`
	RoomID       string    `json:"room_id"`
	RoomName     string    `json:"room_name,omitempty"`
	TargetUserID string    `json:"target_user_id"`
	TargetName   string    `json:"target_name,omitempty"`
	ActorUserID  string    `json:"actor_user_id,omitempty"`
	Muted        bool      `json:"muted,omitempty"`
	Reason       string    `json:"reason,omitempty"`
	OccurredAt   time.Time `json:"occurred_at,omitempty"`
}

// GuardTaskClient 是 Client 的可选扩展接口，负责上报成员治理事件与管理 MofuBot 中的自动守护任务。
type GuardTaskClient interface {
	ReportChatEvent(ctx context.Context, ev ChatEvent) error
	ListGuardTasks(ctx context.Context, userID string) ([]GuardTaskDTO, error)
	CreateGuardTask(ctx context.Context, in CreateGuardTaskInput) (GuardTaskDTO, error)
	ToggleGuardTask(ctx context.Context, userID, taskID string) (GuardTaskDTO, error)
	DeleteGuardTask(ctx context.Context, userID, taskID string) error
}

// ChatReactionEvent 是上报给 MofuBot 的消息表情回应变化事件。
type ChatReactionEvent struct {
	EventID     string    `json:"event_id,omitempty"`
	RoomID      string    `json:"room_id"`
	RoomName    string    `json:"room_name,omitempty"`
	MessageID   string    `json:"message_id"`
	MessageText string    `json:"message_text,omitempty"`
	Emoji       string    `json:"emoji"`
	ActorUserID string    `json:"actor_user_id"`
	ActorName   string    `json:"actor_name,omitempty"`
	Removed     bool      `json:"removed,omitempty"`
	OccurredAt  time.Time `json:"occurred_at,omitempty"`
}

// ReactionClient 是 Client 的可选扩展接口，用于向 MofuBot 上报群友给机器人消息点下的表情回应。
type ReactionClient interface {
	ReportChatReaction(ctx context.Context, ev ChatReactionEvent) error
}

// Client MofuBot 服务的接入接口。
type Client interface {
	Connect(ctx context.Context, site Site, functions []domain.Function) (siteID string, err error)
	// Reconcile 提交全部公开内容的清单，返回需要推送的编号。
	Reconcile(ctx context.Context, revisions map[string]string) (missing []string, err error)
	Push(ctx context.Context, docs []Document) error
	// SetReleases 替换已经上线的版本，有人问网站更新了什么时 MofuBot 照着回答。
	SetReleases(ctx context.Context, list []Release) error
	// LinkChannels 列出用户能在哪些平台绑定账号，以及他已经绑定的。
	LinkChannels(ctx context.Context, userID string) ([]LinkChannel, error)
	// StartLink 开始一次绑定，对方在平台上确认以后才算绑好。
	StartLink(ctx context.Context, user User, channel string) (*LinkStarted, error)
	// RemoveLink 解除用户自己的一个绑定。
	RemoveLink(ctx context.Context, userID, channel, person string) error
	// RevokeIdentities 让已签发的身份在 MofuBot 立即失效。
	RevokeIdentities(ctx context.Context, grantIDs []string) error
	// Poll 领取需要执行的调用与要发出的消息。
	Poll(ctx context.Context) ([]Event, error)
	// Chat 转交一条站内消息。
	Chat(ctx context.Context, in Incoming) error
	// ChatPolicy 读取此刻是否允许继续办理群里的请求，不沿用发卡时的设置。
	ChatPolicy(ctx context.Context) (ChatPolicy, error)
	// ChatCommands 列出一个聊天室里现在能用的命令。
	ChatCommands(ctx context.Context, in CommandsRequest) ([]appchat.BotCommand, error)
	// StopChat 让它停下正在写的发言，已经不在写时返回 appchat.ErrBotReplyGone。
	StopChat(ctx context.Context, roomID, chatID string) error
	// NextChat 让它停下正在写的，先回应排队的 messageID，不再排队时返回 appchat.ErrBotReplyGone。
	NextChat(ctx context.Context, roomID, messageID string) error
	// DecideChat 转达对一件等人同意的事的决定，已经过期时返回 appchat.ErrBotReplyGone。
	DecideChat(ctx context.Context, approvalID string, in ChatDecision) error
	Finish(ctx context.Context, callID string, result Result) error
	// FinishSong 提供有人点的歌的原曲，没有时说明原因。
	FinishSong(ctx context.Context, id string, result SongResult) error
	// FinishGrants 答复管理员在 MofuBot 后台查看或申请其他站点的权限。
	FinishGrants(ctx context.Context, id string, result GrantsResult) error
	// FinishRoom 答复一个用户能否查看或管理指定聊天室，用于聊天室插件应用鉴权。
	FinishRoom(ctx context.Context, id string, result RoomResult) error
}

// SongLibrary 查找本站可以提供的歌。
type SongLibrary interface {
	// FindFeatured 只在站点展示的歌单里找，artist 和 version 可以为空。
	FindFeatured(ctx context.Context, title, artist, version string) (domainmusic.Song, error)
	SongURL(ctx context.Context, id, level string) (domainmusic.SongURL, error)
}

// AudioFetcher 下载外部的音频，超过 limit 字节时返回错误。
type AudioFetcher interface {
	FetchAudio(ctx context.Context, address string, limit int64) ([]byte, error)
}

// Site 登记到 MofuBot 的站点信息。
type Site struct {
	Name        string
	URL         string
	Description string
	Origins     []string
	KeyID       string
	PublicKey   []byte
	// Emojis 是可以写进聊天正文的公开表情，形如 [name]。
	Emojis []string
	// Reactions 是可用于对聊天消息贴表情回应的公开表情标签或符号。
	Reactions []string
	// Songs 有人点歌时能提供原曲。
	Songs bool
	// Grants 能替自动账号向其他站点申请权限。
	Grants bool
	// Rooms 能核对用户是否属于聊天室及能否管理，用于开放群聊插件应用。
	Rooms bool
	// ChatCommands 网站自行处理的斜杠命令（不经模型直接调用）。
	ChatCommands []SiteCommand
}

// Document 一份公开内容。
type Document struct {
	ID        string            `json:"id"`
	Type      string            `json:"type"`
	TypeLabel string            `json:"type_label"`
	Title     string            `json:"title"`
	Summary   string            `json:"summary,omitempty"`
	Body      string            `json:"body"`
	URL       string            `json:"url"`
	Author    string            `json:"author,omitempty"`
	Tags      []string          `json:"tags,omitempty"`
	Metadata  map[string]string `json:"metadata,omitempty"`
	UpdatedAt time.Time         `json:"updated_at"`
	Revision  string            `json:"revision"`
}

// Release 本站已经上线的一个版本，文字会原样发到群里。
type Release struct {
	Version     string           `json:"version"`
	PublishedAt time.Time        `json:"published_at"`
	URL         string           `json:"url,omitempty"`
	Sections    []ReleaseSection `json:"sections"`
}

type ReleaseSection struct {
	Title   string   `json:"title"`
	Changes []string `json:"changes"`
}

// Event MofuBot 投递的一项工作，恰有一个不为空。
type Event struct {
	Call *Call     `json:"call"`
	Chat *Outgoing `json:"chat"`
	// Profile 换了人设，要更换自动账号的名字和头像。
	Profile *Profile `json:"profile"`
	// Song 有人在聊天室里点的歌，MofuBot 想要原曲来翻唱。
	Song *SongRequest `json:"song"`
	// Grants 管理员在 MofuBot 后台查看或申请其他站点的权限。
	Grants *GrantsRequest `json:"grants"`
	// Room 核对一个用户现在能否看或管理指定聊天室。
	Room *RoomRequest `json:"room"`
}

// RoomRequest 询问某用户现在能否查看与管理指定聊天室。
type RoomRequest struct {
	ID        string    `json:"id"`
	RoomID    string    `json:"room_id"`
	UserID    string    `json:"user_id"`
	ExpiresAt time.Time `json:"expires_at"`
}

// RoomResult 对 RoomRequest 的答复。
type RoomResult struct {
	Access bool         `json:"access"`
	Manage bool         `json:"manage,omitempty"`
	Name   string       `json:"name,omitempty"`
	Error  *ResultError `json:"error,omitempty"`
}

// SongRequest 是有人点的一首歌。
type SongRequest struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	// Artist 和 Version 在对方说了的时候才有。
	Artist    string    `json:"artist"`
	Version   string    `json:"version"`
	ExpiresAt time.Time `json:"expires_at"`
}

// SongResult 是找到的原曲，字段与接入协议一致。
type SongResult struct {
	Title   string `json:"title,omitempty"`
	Version string `json:"version,omitempty"`
	// Audio 完整的歌，data URL。
	Audio string       `json:"audio,omitempty"`
	Error *ResultError `json:"error,omitempty"`
}

// Profile 是 MofuBot 现在使用的人设的名字和头像。
type Profile struct {
	Name string `json:"name"`
	// Avatar data URL 或 https 地址，人设没有头像时为空。
	Avatar string `json:"avatar"`
}

// Incoming 转交给 MofuBot 的一条站内消息，字段与接入协议一致。
type Incoming struct {
	Room    Room    `json:"room"`
	Message Message `json:"message"`
	Peer    string  `json:"peer,omitempty"`
	// Functions 只在回应这条消息时能用，来自本站的聊天室，或持有这个聊天室的其他站点。
	Functions     []ChatFunction `json:"functions,omitempty"`
	FunctionNotes string         `json:"function_notes,omitempty"`
}

// ChatPolicy 仅限制谁能指挥机器人，不替代群归属站的执行权限检查。
type ChatPolicy struct {
	Enabled        bool            `json:"enabled"`
	AdminsOnly     bool            `json:"admins_only"`
	PeerAdminsOnly map[string]bool `json:"peer_admins_only,omitempty"`
}

func (p ChatPolicy) adminsOnly(peer string) bool {
	if only, ok := p.PeerAdminsOnly[peer]; peer != "" && ok {
		return only
	}
	return p.AdminsOnly
}

// CommandsRequest 询问一个聊天室里能用哪些命令。
type CommandsRequest struct {
	Room Room `json:"room"`
	// Admin 询问的人是网站管理员，为真时也列出只给管理员的命令。
	Admin bool `json:"admin,omitempty"`
}

// Room 消息所在的聊天室或推文评论区。
type Room struct {
	ID       string `json:"id"`
	Name     string `json:"name,omitempty"`
	Direct   bool   `json:"direct,omitempty"`
	Comments bool   `json:"comments,omitempty"`
}

// File 随聊天消息附带的一个文件，字段与接入协议一致。
type File struct {
	// Name 是文件名（包含扩展名）。
	Name string `json:"name"`
	// Data 是 base64 编码的 data URL。
	Data string `json:"data"`
}

type Message struct {
	ID     string   `json:"id"`
	Sender Sender   `json:"sender"`
	Text   string   `json:"text"`
	Images []string `json:"images,omitempty"`
	// Voice 一段语音，data URL。
	Voice string `json:"voice,omitempty"`
	// Files 随消息附带的文件，最多 4 个。
	Files   []File `json:"files,omitempty"`
	ReplyTo string `json:"reply_to,omitempty"`
	// Quote 被回复的消息，MofuBot 加入之前的消息它自己查不到。
	Quote     *Quote    `json:"quote,omitempty"`
	Mentioned bool      `json:"mentioned,omitempty"`
	Deleted   bool      `json:"deleted,omitempty"`
	SentAt    time.Time `json:"sent_at"`
}

// Quote 被回复的一条消息，Text 是预览。
type Quote struct {
	Name string `json:"name"`
	Text string `json:"text"`
	// Self 标记那是 MofuBot 自己的发言。
	Self bool `json:"self,omitempty"`
}

type Sender struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Automated bool   `json:"automated,omitempty"`
	Self      bool   `json:"self,omitempty"`
	// Admin 能进入本站后台的用户，可以让 MofuBot 用自己的账号发布内容。
	Admin bool `json:"admin,omitempty"`
}

// Outgoing MofuBot 要发出的一条消息。
type Outgoing struct {
	ID      string `json:"id"`
	RoomID  string `json:"room_id"`
	Text    string `json:"text"`
	ReplyTo string `json:"reply_to"`
	Typing  bool   `json:"typing"`
	// Sticker data URL 形式的表情图片。
	Sticker string `json:"sticker"`
	// Image data URL 形式的图片，由 MofuBot 生成。
	Image string `json:"image"`
	// Voice data URL 形式的语音，此时 Text 是说的内容。
	Voice string `json:"voice"`
	// File 要发送的文件附件，原始大小不超过 10 MB。
	File *File `json:"file"`
	// Card 要用本站卡片分享的内容，种类见 Cards。
	Card *Card `json:"card"`
	// Reaction 对某条消息添加或取消的表情回应。
	Reaction *Reaction `json:"reaction"`
	// Process 不为空时这条发言还在写，同一个 ID 会多次送达，每次都是完整内容。
	Process *Process `json:"process"`
	// Queue 现在排队等回应的消息，单独成一条，每次都是完整的。
	Queue *Queue `json:"queue"`
}

// Reaction 表示 MofuBot 对聊天室中某条消息添加或取消的表情回应。
type Reaction struct {
	MessageID string `json:"message_id"`
	Emoji     string `json:"emoji"`
	Remove    bool   `json:"remove,omitempty"`
}

// Queue 是排队等回应的消息，先回应的在前。
type Queue struct {
	MessageIDs []string `json:"message_ids"`
}

// ChatDecision 是提出要求的人对一件事的决定。
type ChatDecision struct {
	RoomID   string              `json:"room_id"`
	UserID   string              `json:"user_id"`
	Decision appchat.BotDecision `json:"decision"`
}

// Process 是一条发言写到哪一步了。
type Process struct {
	// State 是 working、writing、done 或 stopped，后两种之后不再更新。
	State string `json:"state"`
	Steps []Step `json:"steps"`
	// Model 与 Tokens 是用的模型和用量，结束时才有。
	Model  string `json:"model"`
	Tokens int64  `json:"tokens"`
	// MS 一共用了多少毫秒。
	MS int64 `json:"ms"`
	// StoppedByUser 与 Problem 说明为什么是 stopped。
	StoppedByUser bool   `json:"stopped_by_user"`
	Problem       string `json:"problem"`
	// Reason 是 Problem 的类别，ResetsAt 是额度恢复的时间。
	Reason   domainchat.BotReplyReason `json:"reason"`
	ResetsAt *time.Time                `json:"resets_at"`
	// Choices 是反问时给出的现成答案，对方选中时作为普通消息发出。
	Choices []domainchat.BotChoice `json:"choices"`
	// Approval 是正在等提出要求的人同意的一件事。
	Approval *domainchat.BotApproval `json:"approval"`
	Picks    *domainchat.BotPicks    `json:"picks"`
}

// Step 是写发言时的一段思考，或使用的一项功能。
type Step struct {
	ID      string                 `json:"id"`
	Kind    string                 `json:"kind"`
	Title   string                 `json:"title"`
	Icon    string                 `json:"icon"`
	Detail  string                 `json:"detail"`
	Text    string                 `json:"text"`
	Status  string                 `json:"status"`
	Sources []domainchat.BotSource `json:"sources"`
	Tasks   []StepTask             `json:"tasks"`
	MS      int64                  `json:"ms"`
	Plan    []PlanItem             `json:"plan"`
	// Output 是命令输出的末尾，Omitted 是前面省略的行数。
	Output  string                     `json:"output"`
	Omitted int                        `json:"omitted"`
	Files   []domainchat.BotFileChange `json:"files"`
	// Attachments 是这一步看的图片或文件。
	Attachments []domainchat.BotStepAttachment `json:"attachments"`
}

// PlanItem 是计划里的一项，Status 为空表示还没开始，其余取值与 Step 相同。
type PlanItem struct {
	Title  string `json:"title"`
	Status string `json:"status"`
}

// StepTask 是一步里分头去做的一件事。
type StepTask struct {
	Title  string `json:"title"`
	Status string `json:"status"`
	Note   string `json:"note"`
	MS     int64  `json:"ms"`
}

// Card 指向一项可以用卡片显示的站内内容。
type Card struct {
	Type string `json:"type"`
	ID   string `json:"id"`
}

// Call MofuBot 请求执行的一项功能。
type Call struct {
	ID        string          `json:"id"`
	Function  string          `json:"function"`
	Arguments json.RawMessage `json:"arguments"`
	Identity  string          `json:"identity"`
	// Own 为真时以 MofuBot 自己的账号执行，不附带用户身份。
	Own bool `json:"own"`
	// Asker 不为空时，有人在聊天室里让 MofuBot 代办这件事，不附带用户身份。
	Asker *Asker `json:"asker"`
	// Images 随发布一起使用的图片，data URL。
	Images    []string  `json:"images"`
	ExpiresAt time.Time `json:"expires_at"`
}

// Asker 指向聊天室里提出要求的那条消息。
type Asker struct {
	RoomID    string `json:"room_id"`
	MessageID string `json:"message_id"`
}

// Result 一次调用的结果，字段与接入协议一致。
type Result struct {
	Status       string              `json:"status"`
	Content      json.RawMessage     `json:"content,omitempty"`
	Error        *ResultError        `json:"error,omitempty"`
	Confirmation *ResultConfirmation `json:"confirmation,omitempty"`
}

type ResultError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

type ResultConfirmation struct {
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	Summary   string    `json:"summary,omitempty"`
	Details   []Detail  `json:"details,omitempty"`
	Danger    bool      `json:"danger,omitempty"`
	ExpiresAt time.Time `json:"expires_at"`
	// Approver 说明由谁决定，只告诉 MofuBot；为空时是提出要求的人本人。
	Approver string `json:"approver,omitempty"`
}

type Detail = domain.Detail

func failure(code, message string) Result {
	return Result{Status: "error", Error: &ResultError{Code: code, Message: message}}
}
