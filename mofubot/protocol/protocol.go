// Package protocol 定义网站接入 MofuBot 的协议类型。
//
// 连接方向固定：网站主动请求 MofuBot。MofuBot 不访问网站，只把调用请求放进
// 网站的事件队列，由网站轮询取走、校验权限、执行并回传结果。
// 本包只依赖标准库，SDK 与服务端共用。协议正文见同目录 README.md。
package protocol

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

// Version 是协议主版本。主版本不同的双方不能通信。
const Version = 1

// 单次请求的数量与大小上限，双方都按此校验。
const (
	MaxDocumentsPerPush = 100
	MaxDocumentBody     = 512 << 10
	MaxManifestEntries  = 100_000
	MaxFunctions        = 2000
	MaxPollWait         = 30 * time.Second
	MaxResultContent    = 256 << 10
	// MaxSongAudio 是网站提供的原曲大小上限，约合 8 分钟的 320 kbps MP3。
	MaxSongAudio = 20 << 20
	// MaxIdentityTTL 限制用户身份令牌的有效期，过长的令牌会被拒绝。
	MaxIdentityTTL = 15 * time.Minute
)

// Hello 是网站启动时的登记信息，重复提交会覆盖旧值。
type Hello struct {
	ProtocolVersion int    `json:"protocol_version"`
	Name            string `json:"name"`
	URL             string `json:"url"`
	Description     string `json:"description,omitempty"`
	Locale          string `json:"locale,omitempty"`
	// Origins 是允许嵌入聊天窗口的页面来源，例如 https://example.com。
	Origins []string `json:"origins"`
	// IdentityKeys 用于校验网站签发的用户身份。私钥只留在网站。
	IdentityKeys []IdentityKey `json:"identity_keys,omitempty"`
	// Cards 是聊天室里能以卡片显示的内容种类，例如歌曲、帖子。
	Cards []CardKind `json:"cards,omitempty"`
	// Voice 表示网站的聊天室可以播放语音消息。
	Voice bool `json:"voice,omitempty"`
	// ChatActions 表示聊天室里的人可以让 MofuBot 代办事情，由网站在聊天室里请本人确认。
	ChatActions bool `json:"chat_actions,omitempty"`
	// ChatProcess 表示网站的聊天室能显示回答过程，并按编号更新已经发出的发言，见 ChatOutgoing.Process。
	ChatProcess bool `json:"chat_process,omitempty"`
	// Songs 表示有人点歌时，网站能提供原曲供 MofuBot 翻唱，见 SongRequest。
	Songs bool `json:"songs,omitempty"`
	// Emojis 是能直接写进聊天文字、由网站显示成图片的表情，例如 [doge]。常用的排在前面。
	// 只登记所有人都能使用的，不要包含用户私有的表情。
	Emojis []string `json:"emojis,omitempty"`
}

// 表情登记的上限。
const (
	MaxEmojis     = 1000
	MaxEmojiBytes = 100
)

// CardKind 是一类可以用卡片分享的内容。
type CardKind struct {
	// Type 由网站自行定义，例如 song。
	Type  string `json:"type"`
	Title string `json:"title"`
	// Description 告诉模型编号从哪里来，例如“id 是搜索歌曲返回的 id”。
	Description string `json:"description"`
}

// HelloResponse 告诉网站当前登记状态，供其判断是否需要重新推送。
type HelloResponse struct {
	SiteID          string `json:"site_id"`
	ProtocolVersion int    `json:"protocol_version"`
	Documents       int    `json:"documents"`
	Functions       int    `json:"functions"`
}

// 登记版本更新的上限。
const (
	MaxReleases       = 50
	MaxReleaseChanges = 200
)

// Release 是网站已经上线的一个版本。它会原样发到群里，只写所有人都能看的内容。
type Release struct {
	// Version 例如 2.34.27。
	Version string `json:"version"`
	// PublishedAt 用来判断哪些版本还没有告诉过大家。
	PublishedAt time.Time `json:"published_at"`
	// URL 是完整说明所在的页面，可以是以 / 开头的站内路径。
	URL      string           `json:"url,omitempty"`
	Sections []ReleaseSection `json:"sections"`
}

// ReleaseSection 是一类变化，例如“新增”。
type ReleaseSection struct {
	Title string `json:"title"`
	// Changes 每条一句纯文字。
	Changes []string `json:"changes"`
}

// Validate 检查版本更新是否完整。
func (r Release) Validate() error {
	if r.Version == "" || len(r.Version) > 50 || r.PublishedAt.IsZero() || len(r.URL) > 2000 {
		return errors.New("版本更新需要 version（最多 50 字节）和 published_at，url 最多 2000 字节")
	}
	n := 0
	for _, s := range r.Sections {
		n += len(s.Changes)
		if utf8.RuneCountInString(s.Title) > 50 {
			return errors.New("版本更新的分类名称最多 50 字")
		}
		for _, c := range s.Changes {
			if strings.TrimSpace(c) == "" || utf8.RuneCountInString(c) > 500 {
				return errors.New("版本更新的每条变化需要 1-500 字")
			}
		}
	}
	if n == 0 || n > MaxReleaseChanges {
		return fmt.Errorf("每个版本需要 1-%d 条变化", MaxReleaseChanges)
	}
	return nil
}

// SetReleases 提交网站的版本更新，整体替换旧的，顺序不限。
type SetReleases struct {
	Releases []Release `json:"releases"`
}

// Document 是网站允许 MofuBot 知道的一份公开内容。
//
// 推送即视为对所有人公开。只对部分用户可见的内容不能推送，应登记为查询功能，
// 由网站在调用时按用户身份返回。
type Document struct {
	// ID 在站内稳定且唯一，例如 "article:42"。
	ID string `json:"id"`
	// Type 由网站自行定义，例如 article、product。
	Type      string `json:"type"`
	TypeLabel string `json:"type_label,omitempty"`
	Title     string `json:"title"`
	Summary   string `json:"summary,omitempty"`
	// Body 为纯文本或 Markdown。
	Body string `json:"body"`
	// URL 为完整地址，或以 / 开头的站内路径。
	URL       string            `json:"url"`
	Author    string            `json:"author,omitempty"`
	Tags      []string          `json:"tags,omitempty"`
	Metadata  map[string]string `json:"metadata,omitempty"`
	UpdatedAt time.Time         `json:"updated_at"`
	// Revision 在内容变化时必须变化，清单核对据此判断是否过期。
	Revision string `json:"revision"`
}

// Validate 检查文档是否满足协议约束。
func (d Document) Validate() error {
	switch {
	case d.ID == "" || len(d.ID) > 200:
		return errors.New("document id 必须为 1-200 字节")
	case d.Type == "":
		return fmt.Errorf("document %q 缺少 type", d.ID)
	case strings.TrimSpace(d.Title) == "" && strings.TrimSpace(d.Body) == "":
		return fmt.Errorf("document %q 的 title 与 body 不能同时为空", d.ID)
	case d.Revision == "":
		return fmt.Errorf("document %q 缺少 revision", d.ID)
	case len(d.Body) > MaxDocumentBody:
		return fmt.Errorf("document %q 的 body 超过 %d 字节", d.ID, MaxDocumentBody)
	case !utf8.ValidString(d.Title) || !utf8.ValidString(d.Body):
		return fmt.Errorf("document %q 不是合法 UTF-8", d.ID)
	}
	return nil
}

// PushDocuments 新增或覆盖一批内容。
type PushDocuments struct {
	Documents []Document `json:"documents"`
}

// DeleteDocuments 移除一批内容，不存在的 ID 会被忽略。
type DeleteDocuments struct {
	IDs []string `json:"ids"`
}

// RevokeIdentities 让已签发的身份令牌立即失效，用于用户退出登录、修改密码或被停用。
type RevokeIdentities struct {
	// TokenIDs 是令牌中的 jti，每次最多 MaxRevocations 个。
	TokenIDs []string `json:"token_ids"`
}

// MaxRevocations 是一次可以撤销的令牌数量。
const MaxRevocations = 1000

// Manifest 是网站当前全部公开内容的清单。
// 不在清单里的内容会被删除，因此空清单必须显式设置 AllowEmpty。
type Manifest struct {
	Entries    []ManifestEntry `json:"entries"`
	AllowEmpty bool            `json:"allow_empty,omitempty"`
}

// ManifestEntry 标识一份内容及其版本。
type ManifestEntry struct {
	ID       string `json:"id"`
	Revision string `json:"revision"`
}

// ManifestResponse 列出网站需要重新推送的内容。
type ManifestResponse struct {
	Missing []string `json:"missing"`
	Removed int      `json:"removed"`
}

// Risk 决定一次调用需要多少人工参与。
type Risk string

const (
	// RiskRead 只读取数据，直接执行。
	RiskRead Risk = "read"
	// RiskWrite 会修改数据但影响有限且可撤销，执行后告知用户。
	RiskWrite Risk = "write"
	// RiskConfirm 必须由网站取得用户本人确认后才能执行。
	RiskConfirm Risk = "confirm"
)

// Target 决定功能在哪里执行。
type Target string

const (
	// TargetServer 由网站服务端通过事件队列执行，是默认值。
	TargetServer Target = "server"
	// TargetPage 由嵌入聊天窗口的页面执行，例如跳转、播放音乐。
	TargetPage Target = "page"
)

// Function 是网站愿意开放的一项功能。未登记的功能无法被调用。
type Function struct {
	// Name 稳定且唯一，只含小写字母、数字和下划线。
	Name        string `json:"name"`
	Title       string `json:"title"`
	Description string `json:"description"`
	Group       string `json:"group,omitempty"`
	// Parameters 是描述参数对象的 JSON Schema，留空表示没有参数。
	Parameters json.RawMessage `json:"parameters,omitempty"`
	Risk       Risk            `json:"risk"`
	Target     Target          `json:"target,omitempty"`
	// Public 为真时未登录访客也能使用，仅允许用于 RiskRead 或页面功能。
	Public bool `json:"public,omitempty"`
	// Admin 为真时只提供给身份标记为管理员的用户。它只影响可见范围，不代替权限校验。
	Admin bool `json:"admin,omitempty"`
	// Own 为真时以 MofuBot 自己的账号执行，不代表任何用户，例如发布自己的动态。只能用于 RiskWrite。
	// 它只在 MofuBot 写日记、发动态，或者管理员要求时使用，调用不附带身份。
	Own bool `json:"own,omitempty"`
	// Permission 仅用于展示，真正的权限校验由网站在执行时完成。
	Permission string   `json:"permission,omitempty"`
	Keywords   []string `json:"keywords,omitempty"`
}

var functionName = regexp.MustCompile(`^[a-z][a-z0-9_]{1,63}$`)

// Validate 检查功能描述是否满足协议约束。
func (f Function) Validate() error {
	if !functionName.MatchString(f.Name) {
		return fmt.Errorf("function name %q 只能包含小写字母、数字和下划线，长度 2-64", f.Name)
	}
	if strings.TrimSpace(f.Description) == "" {
		return fmt.Errorf("function %q 缺少 description", f.Name)
	}
	switch f.Risk {
	case RiskRead, RiskWrite, RiskConfirm:
	default:
		return fmt.Errorf("function %q 的 risk %q 无效", f.Name, f.Risk)
	}
	switch f.Target {
	case "", TargetServer, TargetPage:
	default:
		return fmt.Errorf("function %q 的 target %q 无效", f.Name, f.Target)
	}
	if f.Public && f.Risk != RiskRead && f.Target != TargetPage {
		return fmt.Errorf("function %q 会修改数据，不能对访客开放", f.Name)
	}
	if f.Public && f.Admin {
		return fmt.Errorf("function %q 不能同时标记为 public 与 admin", f.Name)
	}
	if f.Own && (f.Risk != RiskWrite || f.Target == TargetPage || f.Public || f.Admin) {
		return fmt.Errorf("function %q 以 MofuBot 的账号执行，risk 必须为 write，且不能标记为 public、admin 或由页面执行", f.Name)
	}
	if len(f.Parameters) > 0 {
		var schema struct {
			Type string `json:"type"`
		}
		if err := json.Unmarshal(f.Parameters, &schema); err != nil || schema.Type != "object" {
			return fmt.Errorf("function %q 的 parameters 必须是 type 为 object 的 JSON Schema", f.Name)
		}
	}
	return nil
}

// RegisterFunctions 用给定清单整体替换已登记的功能。
type RegisterFunctions struct {
	Functions []Function `json:"functions"`
}

// EventType 标识事件队列中的事件种类。网站应忽略不认识的种类。
type EventType string

const (
	// EventCall 请求网站执行一项功能。
	EventCall EventType = "call"
	// EventChat 请求网站在聊天中发出一条消息。
	EventChat EventType = "chat"
	// EventProfile 请求网站更换 MofuBot 聊天账号的名字和头像。
	EventProfile EventType = "profile"
	// EventSong 请求网站提供一首歌的原曲，只发给 Hello.Songs 为真的网站。
	EventSong EventType = "song"
)

// PollRequest 领取事件。没有事件时最多等待 WaitSeconds 秒。
type PollRequest struct {
	WaitSeconds int `json:"wait_seconds"`
	Max         int `json:"max,omitempty"`
}

// PollResponse 携带领取到的事件。每个事件只投递一次，不会重发，避免重复写入。
type PollResponse struct {
	Events []Event `json:"events"`
}

// Event 是投递给网站的一项工作。
type Event struct {
	Type EventType     `json:"type"`
	Call *Call         `json:"call,omitempty"`
	Chat *ChatOutgoing `json:"chat,omitempty"`
	// Profile 是 MofuBot 现在的样子。
	Profile *Profile     `json:"profile,omitempty"`
	Song    *SongRequest `json:"song,omitempty"`
}

// SongRequest 是有人在聊天室里点的一首歌，MofuBot 想要它的原曲来翻唱。
type SongRequest struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	// Artist 和 Version 在对方说了的时候才有，例如“抖音版”。
	Artist    string    `json:"artist,omitempty"`
	Version   string    `json:"version,omitempty"`
	ExpiresAt time.Time `json:"expires_at"`
}

// SongResult 是网站找到的原曲。只提供有权使用的歌，没有时返回 Error。
type SongResult struct {
	Title   string `json:"title,omitempty"`
	Version string `json:"version,omitempty"`
	// Audio 是完整的歌，使用 data URL，支持 mp3、wav、flac 和 ogg，最大 MaxSongAudio。
	Audio string `json:"audio,omitempty"`
	Error *Error `json:"error,omitempty"`
}

// Sound 返回原曲的内容，网站没有这首歌时返回它给出的错误。
func (r SongResult) Sound() ([]byte, error) {
	if r.Error != nil {
		return nil, r.Error
	}
	head, encoded, ok := strings.Cut(r.Audio, ";base64,")
	if !ok || !strings.HasPrefix(head, "data:") || strings.TrimSpace(r.Title) == "" {
		return nil, errors.New("需要 title，以及 data URL 形式的 audio；没有这首歌时返回 error")
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return nil, fmt.Errorf("audio 不是有效的 base64: %w", err)
	}
	if len(data) == 0 || len(data) > MaxSongAudio {
		return nil, fmt.Errorf("audio 不能是空的，也不能超过 %d 字节", MaxSongAudio)
	}
	return data, nil
}

// Profile 是 MofuBot 现在使用的人设的名字和头像。
type Profile struct {
	Name string `json:"name"`
	// Avatar 是 data URL 或 https 地址，人设没有头像时为空，网站可以保留原来的。
	Avatar string `json:"avatar,omitempty"`
}

// Call 是一次功能调用请求。
type Call struct {
	ID        string          `json:"id"`
	Function  string          `json:"function"`
	Arguments json.RawMessage `json:"arguments"`
	// Identity 是网站此前签发的用户身份令牌，访客调用时为空。
	// 网站必须自行校验，不能相信 MofuBot 对用户的描述。
	Identity string `json:"identity,omitempty"`
	// Own 为真表示以 MofuBot 自己的账号执行，此时没有 Identity。
	Own bool `json:"own,omitempty"`
	// Asker 不为空表示有人在聊天室里提出这件事，此时没有 Identity。
	// 网站必须自行查出这条消息是谁发的，请本人确认后才能执行，不论功能的风险等级。
	Asker *ChatAsker `json:"asker,omitempty"`
	// Images 是 MofuBot 为这次发布画的图，使用 data URL，仅在 Own 为真时出现。
	Images    []string  `json:"images,omitempty"`
	ExpiresAt time.Time `json:"expires_at"`
}

// ChatAsker 指向聊天室里提出要求的那条消息。
type ChatAsker struct {
	RoomID    string `json:"room_id"`
	MessageID string `json:"message_id"`
}

// ResultStatus 是一次调用的结果状态。
type ResultStatus string

const (
	ResultOK    ResultStatus = "ok"
	ResultError ResultStatus = "error"
	// ResultConfirmation 表示操作尚未执行，正在等待用户确认。
	// 用户作出决定后还需回传最终结果。由 Asker 提出的调用也一样，Content 会在聊天室里说出来，只能放所有人都能看的内容。
	ResultConfirmation ResultStatus = "confirmation_required"
	// ResultRejected 表示用户拒绝了操作或确认已过期。
	ResultRejected ResultStatus = "rejected"
)

// CallResult 是网站回传的调用结果。
type CallResult struct {
	Status ResultStatus `json:"status"`
	// Content 是给模型阅读的结果，任意 JSON 值。
	Content      json.RawMessage `json:"content,omitempty"`
	Error        *Error          `json:"error,omitempty"`
	Confirmation *Confirmation   `json:"confirmation,omitempty"`
}

// Validate 检查结果是否自洽。
func (r CallResult) Validate() error {
	switch r.Status {
	case ResultOK, ResultRejected:
	case ResultError:
		if r.Error == nil || r.Error.Message == "" {
			return errors.New("error 状态必须附带 error.message")
		}
	case ResultConfirmation:
		if r.Confirmation == nil || r.Confirmation.ID == "" || r.Confirmation.Title == "" {
			return errors.New("confirmation_required 状态必须附带 confirmation.id 与 title")
		}
	default:
		return fmt.Errorf("未知结果状态 %q", r.Status)
	}
	if len(r.Content) > MaxResultContent {
		return fmt.Errorf("content 超过 %d 字节", MaxResultContent)
	}
	return nil
}

// Confirmation 描述等待用户确认的操作。
//
// 用户的同意由页面直接提交给网站，不经过 MofuBot，因此 MofuBot 无法代替用户确认。
type Confirmation struct {
	ID        string               `json:"id"`
	Title     string               `json:"title"`
	Summary   string               `json:"summary,omitempty"`
	Details   []ConfirmationDetail `json:"details,omitempty"`
	Danger    bool                 `json:"danger,omitempty"`
	ExpiresAt time.Time            `json:"expires_at"`
}

// ConfirmationDetail 是确认卡片上的一行说明。
type ConfirmationDetail struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

// ChatIncoming 是网站转交的一条站内聊天消息。再次提交相同的消息 ID 会覆盖原来的内容。
type ChatIncoming struct {
	Room    ChatRoom    `json:"room"`
	Message ChatMessage `json:"message"`
}

// ChatCommandsRequest 询问一个聊天室里能用哪些命令。
type ChatCommandsRequest struct {
	Room ChatRoom `json:"room"`
	// Admin 表示询问的人是网站管理员，为真时也列出只给管理员的命令。
	Admin bool `json:"admin,omitempty"`
}

// ChatCommands 是聊天室里现在能用的命令。
type ChatCommands struct {
	Commands []ChatCommand `json:"commands"`
}

// ChatCommand 是一个以 / 开头的命令。
type ChatCommand struct {
	// Name 不含开头的斜杠。
	Name string `json:"name"`
	// Aliases 是同样能用的其他写法，例如中文名。
	Aliases     []string `json:"aliases,omitempty"`
	Description string   `json:"description"`
	// Source 是提供它的插件的名称，MofuBot 自己的命令为空。
	Source string `json:"source,omitempty"`
	// Admin 表示只有网站管理员能用。
	Admin bool `json:"admin,omitempty"`
	// RequiresMention 表示要同时 @ MofuBot 才执行。
	RequiresMention bool `json:"requires_mention,omitempty"`
}

// ChatRoom 描述消息所在的会话。
type ChatRoom struct {
	ID   string `json:"id"`
	Name string `json:"name,omitempty"`
	// Direct 为真表示只有对方与 MofuBot 的私聊。
	Direct bool `json:"direct,omitempty"`
	// Comments 为真表示一篇内容下的评论区，正文作为第一条消息转交。
	Comments bool `json:"comments,omitempty"`
}

// ChatMessage 是一条聊天消息。
type ChatMessage struct {
	ID     string     `json:"id"`
	Sender ChatSender `json:"sender"`
	Text   string     `json:"text"`
	// Images 是 MofuBot 可以直接读取的图片，使用 data URL。
	Images []string `json:"images,omitempty"`
	// Voice 是一段语音，使用 data URL。支持 wav、mp3、ogg、m4a 和 webm。
	Voice string `json:"voice,omitempty"`
	// Forward 是转发来的消息，按时间排列。合并转发的聊天记录有多条。
	Forward []ForwardedMessage `json:"forward,omitempty"`
	ReplyTo string             `json:"reply_to,omitempty"`
	// Quote 是被回复的消息，MofuBot 没有收到过那条消息时用它理解对方指着什么说话。
	Quote *ChatQuote `json:"quote,omitempty"`
	// Mentioned 为真表示消息明确 @ 了 MofuBot。
	Mentioned bool `json:"mentioned,omitempty"`
	// Deleted 为真表示消息已删除，只需要提供 ID。
	Deleted bool      `json:"deleted,omitempty"`
	SentAt  time.Time `json:"sent_at"`
}

// ChatQuote 是被回复的一条消息。
type ChatQuote struct {
	Name string `json:"name"`
	Text string `json:"text"`
	// Self 标记那是 MofuBot 自己的发言。
	Self bool `json:"self,omitempty"`
}

// ForwardedMessage 是转发来的一条消息。
type ForwardedMessage struct {
	// Name 是原来的发言者，不知道时为空。
	Name string `json:"name,omitempty"`
	Text string `json:"text,omitempty"`
	// Images 使用 data URL。
	Images []string `json:"images,omitempty"`
	// Forward 是这条消息里又转发的聊天记录。
	Forward []ForwardedMessage `json:"forward,omitempty"`
}

// ChatSender 描述发言者。
type ChatSender struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Automated 标记自动账号。MofuBot 不回应自动账号，避免互相触发。
	Automated bool `json:"automated,omitempty"`
	// Admin 标记网站管理员，他们可以让 MofuBot 用自己的账号发布内容。
	Admin bool `json:"admin,omitempty"`
	// Self 标记 MofuBot 自己的发言，仅用于补全上下文。
	Self bool `json:"self,omitempty"`
}

// ChatOutgoing 是 MofuBot 要在聊天中发出的消息。
type ChatOutgoing struct {
	ID     string `json:"id"`
	RoomID string `json:"room_id"`
	// Text 中的 <@用户 ID> 表示 @ 对方，由网站换成自己的写法。
	Text    string `json:"text,omitempty"`
	ReplyTo string `json:"reply_to,omitempty"`
	// Typing 为真表示正在输入，此时没有其他内容。
	Typing bool `json:"typing,omitempty"`
	// Sticker 是要发送的表情图片，使用 data URL。
	Sticker string `json:"sticker,omitempty"`
	// Image 是 MofuBot 生成的图片，使用 data URL。
	Image string `json:"image,omitempty"`
	// Voice 是 MofuBot 说的一段语音，使用 data URL，此时 Text 是说的内容。只发给 Hello.Voice 为真的网站。
	Voice string `json:"voice,omitempty"`
	// Card 是要分享的内容，单独成一条消息。
	Card *ChatCard `json:"card,omitempty"`
	// Process 是这条发言的生成过程，只发给 Hello.ChatProcess 为真的网站。
	// 有它时，同一个 ID 会发来多次，每次都是完整的内容，后面的替换前面的，直到 State 为 done 或 stopped。
	Process *ChatProcess `json:"process,omitempty"`
}

// ChatProcess 是一条发言从思考到说完的过程。
type ChatProcess struct {
	State ProcessState `json:"state"`
	// Steps 按先后排列。
	Steps []Step `json:"steps,omitempty"`
}

// ProcessState 是发言所处的阶段。
type ProcessState string

// 发言所处的阶段。
const (
	// ProcessWorking 表示在思考或使用工具，此时 Text 为空。
	ProcessWorking ProcessState = "working"
	// ProcessWriting 表示正在写，Text 是已经写出的部分。
	ProcessWriting ProcessState = "writing"
	// ProcessDone 表示说完了。只发图片、语音等附件时 Text 为空，附件随后单独发出。
	ProcessDone ProcessState = "done"
	// ProcessStopped 表示没有说完就停下了。
	ProcessStopped ProcessState = "stopped"
)

// Step 是过程中的一步：想了一会儿，或用了一个工具。
type Step struct {
	ID string `json:"id"`
	// Kind 是 think 或 tool。
	Kind string `json:"kind"`
	// Title 是工具的名称，思考时为空。
	Title string `json:"title,omitempty"`
	// Icon 是适合这一步的图标，不认识的按 IconTool 显示。
	Icon string `json:"icon,omitempty"`
	// Detail 是这一步的对象，例如检索词。
	Detail string `json:"detail,omitempty"`
	// Text 是思考的内容，管理员选择不展示时为空。
	Text string `json:"text,omitempty"`
	// Status 是 running、ok，其他值都表示没有成功。
	Status string `json:"status"`
	// Sources 是找到或读过的内容。
	Sources []Source `json:"sources,omitempty"`
	// Tasks 是这一步分给几个助手同时去做的事，其他步骤没有。
	Tasks []StepTask `json:"tasks,omitempty"`
	// MS 是用时的毫秒数，进行中时为 0。
	MS int64 `json:"ms,omitempty"`
}

// StepTask 是分头去做的一件事。
type StepTask struct {
	// Title 是交代的事情。
	Title string `json:"title"`
	// Status 的取值与 Step 相同。
	Status string `json:"status"`
	// Note 是正在用的功能和对象，在思考或已经结束时为空。
	Note string `json:"note,omitempty"`
	// MS 是用时的毫秒数，进行中时为 0。
	MS int64 `json:"ms,omitempty"`
}

// 步骤的种类。
const (
	StepThink = "think"
	StepTool  = "tool"
)

// 步骤的图标。
const (
	IconSearch = "search"
	IconWeb    = "web"
	IconRead   = "read"
	IconMemory = "memory"
	IconChat   = "chat"
	IconFile   = "file"
	IconList   = "list"
	IconTime   = "time"
	IconUsage  = "usage"
	IconImage  = "image"
	IconMusic  = "music"
	IconVoice  = "voice"
	IconWrite  = "write"
	IconAgent  = "agent"
	IconTool   = "tool"
)

// Source 是一份可以打开的内容。
type Source struct {
	Title string `json:"title"`
	URL   string `json:"url"`
}

// ChatCard 指向一份可以用卡片显示的内容，Type 来自 Hello.Cards。
type ChatCard struct {
	Type string `json:"type"`
	ID   string `json:"id"`
}

// Error 是协议统一的错误结构。
type Error struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func (e *Error) Error() string { return e.Code + ": " + e.Message }

// ErrorResponse 是非 2xx 响应的正文。
type ErrorResponse struct {
	Error Error `json:"error"`
}
