package platform

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	_ "image/gif" // 表情可能是 GIF
	_ "image/jpeg"
	"image/png"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	_ "golang.org/x/image/webp" // QQ 不接受 WebP，发送前转成 PNG

	"github.com/VOD-Studio/mofubot/protocol"

	"github.com/VOD-Studio/mofubot/internal/outbound"
)

// qq 是 QQ 开放平台的官方机器人，用 WebSocket 收消息。
//
// 它不能主动说话：每条收到的消息只能在一段时间内回复几次，因此按聊天室记住最近的一条。
type qq struct {
	tokens, api, appID, secret string

	mu      sync.Mutex
	token   string
	expires time.Time
	windows map[string]*qqWindow
	last    qqState
	// restored 表示已经读过上次保存的会话，之后以内存里的为准。
	restored bool
}

// qqState 用于断线或重启后接着收，不漏也不重复。
type qqState struct {
	Session string `json:"session"`
	Seq     int64  `json:"seq"`
	Name    string `json:"name"`
}

const qqHint = "QQ 不允许机器人主动说话：群里要 @ 它才能收到消息，每条消息 5 分钟内最多回复 5 次。"

// qqWindow 是一个聊天室里最近一条可以回复的消息。
type qqWindow struct {
	message string
	until   time.Time
	used    int
}

const (
	qqReplies = 5
	// 群消息 5 分钟内、私聊 60 分钟内可以回复，留出发送的时间。
	qqGroupWindow  = 5*time.Minute - 10*time.Second
	qqDirectWindow = time.Hour - time.Minute
	// qqMessages 订阅群聊与私聊消息。
	qqMessages = 1 << 25
)

func newQQ(config map[string]string) *qq {
	q := &qq{tokens: "https://bots.qq.com", api: "https://api.sgroup.qq.com", appID: config["app_id"], secret: config["app_secret"], windows: map[string]*qqWindow{}}
	if base := strings.TrimRight(config["base_url"], "/"); base != "" {
		q.tokens, q.api = base, base
	}
	return q
}

func (q *qq) abilities() abilities { return abilities{Pictures: true, Groups: true} }

func (q *qq) reachable(room string) bool {
	q.mu.Lock()
	defer q.mu.Unlock()
	w := q.windows[room]
	return w != nil && w.used < qqReplies && time.Now().Before(w.until)
}

// access 返回有效的访问令牌。
func (q *qq) access(ctx context.Context) (string, error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	if time.Now().Before(q.expires) {
		return q.token, nil
	}
	var out struct {
		Message string      `json:"message"`
		Token   string      `json:"access_token"`
		Expires json.Number `json:"expires_in"`
	}
	if _, err := request(ctx, http.MethodPost, q.tokens+"/app/getAppAccessToken", nil, map[string]string{"appId": q.appID, "clientSecret": q.secret}, &out); err != nil {
		return "", err
	}
	if out.Token == "" {
		return "", permanent("QQ 不接受这组 AppID 和 AppSecret：%s", out.Message)
	}
	seconds, _ := out.Expires.Int64()
	// 平台在过期前 60 秒内会给出新的令牌。
	q.token, q.expires = out.Token, time.Now().Add(time.Duration(max(seconds-50, 10))*time.Second)
	return q.token, nil
}

func (q *qq) call(ctx context.Context, method, path string, in, out any) error {
	token, err := q.access(ctx)
	if err != nil {
		return err
	}
	_, err = request(ctx, method, q.api+path, http.Header{"Authorization": {"QQBot " + token}}, in, out)
	if v, ok := errors.AsType[*statusError](err); ok && v.status == http.StatusUnauthorized {
		q.mu.Lock()
		q.expires = time.Time{}
		q.mu.Unlock()
	}
	return err
}

type qqFrame struct {
	Op   int             `json:"op"`
	Seq  int64           `json:"s,omitempty"`
	Type string          `json:"t,omitempty"`
	Data json.RawMessage `json:"d,omitempty"`
}

// 网关的操作码。
const (
	qqDispatch       = 0
	qqHeartbeat      = 1
	qqIdentify       = 2
	qqResume         = 6
	qqReconnect      = 7
	qqInvalidSession = 9
	qqHello          = 10
)

func (q *qq) run(ctx context.Context, h host) error {
	q.mu.Lock()
	if !q.restored && len(h.state) > 0 {
		_ = json.Unmarshal(h.state, &q.last)
	}
	q.restored = true
	q.mu.Unlock()
	var gateway struct {
		URL string `json:"url"`
	}
	if err := q.call(ctx, http.MethodGet, "/gateway", nil, &gateway); err != nil {
		return err
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	conn, resp, err := websocket.Dial(ctx, gateway.URL, nil)
	if resp != nil && resp.Body != nil {
		_ = resp.Body.Close()
	}
	if err != nil {
		return outbound.Plain(err)
	}
	defer func() { _ = conn.CloseNow() }()
	conn.SetReadLimit(4 << 20)

	var hello qqFrame
	var beat struct {
		Interval int `json:"heartbeat_interval"`
	}
	if err := q.read(ctx, conn, 30*time.Second, &hello); err != nil {
		return err
	}
	if err := json.Unmarshal(hello.Data, &beat); err != nil || hello.Op != qqHello || beat.Interval <= 0 {
		return errors.New("QQ 网关没有按约定打招呼")
	}
	if err := q.enter(ctx, conn); err != nil {
		return err
	}
	interval := time.Duration(beat.Interval) * time.Millisecond
	go q.beat(ctx, conn, interval)
	for {
		var f qqFrame
		// 每次心跳都有回应，太久没有动静说明连接已经断了。
		if err := q.read(ctx, conn, 3*interval, &f); err != nil {
			return err
		}
		switch f.Op {
		case qqReconnect:
			return errors.New("QQ 要求重新连接")
		case qqInvalidSession:
			q.forget()
			return errors.New("QQ 会话已经失效")
		case qqDispatch:
			if err := q.dispatch(ctx, h, f); err != nil {
				return err
			}
			// 处理完才算收到，失败时恢复会话会再发一次。
			q.mu.Lock()
			q.last.Seq = max(q.last.Seq, f.Seq)
			last := q.last
			q.mu.Unlock()
			h.save(last)
		}
	}
}

func (q *qq) forget() {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.last = qqState{}
}

// enter 恢复上次的会话，没有时重新登录。
func (q *qq) enter(ctx context.Context, conn *websocket.Conn) error {
	token, err := q.access(ctx)
	if err != nil {
		return err
	}
	q.mu.Lock()
	last := q.last
	q.mu.Unlock()
	if last.Session != "" {
		return wsjson.Write(ctx, conn, map[string]any{"op": qqResume, "d": map[string]any{"token": "QQBot " + token, "session_id": last.Session, "seq": last.Seq}})
	}
	return wsjson.Write(ctx, conn, map[string]any{"op": qqIdentify, "d": map[string]any{"token": "QQBot " + token, "intents": qqMessages, "shard": []int{0, 1}}})
}

func (q *qq) beat(ctx context.Context, conn *websocket.Conn, interval time.Duration) {
	for wait(ctx, interval) {
		q.mu.Lock()
		var seq any
		if q.last.Seq > 0 {
			seq = q.last.Seq
		}
		q.mu.Unlock()
		if err := wsjson.Write(ctx, conn, map[string]any{"op": qqHeartbeat, "d": seq}); err != nil {
			return // 读取的一侧会发现连接断开
		}
	}
}

func (q *qq) read(ctx context.Context, conn *websocket.Conn, limit time.Duration, f *qqFrame) error {
	ctx, cancel := context.WithTimeout(ctx, limit)
	defer cancel()
	err := wsjson.Read(ctx, conn, f)
	if err == nil {
		return nil
	}
	switch code := int(websocket.CloseStatus(err)); code {
	case 4004:
		q.mu.Lock()
		q.expires = time.Time{}
		q.mu.Unlock()
	case 4006, 4007:
		q.forget()
	case 4013, 4014:
		return permanent("这个机器人还没有群聊和私聊消息的权限，请在 QQ 开放平台申请")
	case 4914, 4915:
		return permanent("这个机器人已经下线或被封禁，请到 QQ 开放平台查看")
	default:
		if code >= 4900 && code < 4914 {
			q.forget() // 平台内部错误，要求重新登录
		}
	}
	return err
}

type qqMessage struct {
	ID        string    `json:"id"`
	Content   string    `json:"content"`
	Timestamp time.Time `json:"timestamp"`
	Group     string    `json:"group_openid"`
	Author    struct {
		User     string `json:"user_openid"`
		Member   string `json:"member_openid"`
		Username string `json:"username"`
		Bot      bool   `json:"bot"`
	} `json:"author"`
	Mentions []struct {
		You bool `json:"is_you"`
	} `json:"mentions"`
	Attachments []struct {
		Type string `json:"content_type"`
		URL  string `json:"url"`
		// Text 是平台识别出来的语音内容。
		Text string `json:"asr_refer_text"`
		Wav  string `json:"voice_wav_url"`
	} `json:"attachments"`
}

var qqTag = regexp.MustCompile(`<@!?[^<>\s]+>|<faceType=[^<>]*>`)

func (q *qq) dispatch(ctx context.Context, h host, f qqFrame) error {
	switch f.Type {
	case "READY":
		var ready struct {
			Session string `json:"session_id"`
			User    struct {
				Username string `json:"username"`
			} `json:"user"`
		}
		if err := json.Unmarshal(f.Data, &ready); err != nil {
			return err
		}
		q.mu.Lock()
		q.last.Session, q.last.Name = ready.Session, ready.User.Username
		q.mu.Unlock()
		h.ready(ready.User.Username, qqHint)
		return nil
	case "RESUMED":
		q.mu.Lock()
		name := q.last.Name
		q.mu.Unlock()
		h.ready(name, qqHint)
		return nil
	case "GROUP_AT_MESSAGE_CREATE", "GROUP_MESSAGE_CREATE", "C2C_MESSAGE_CREATE":
	default:
		return nil
	}
	var m qqMessage
	if err := json.Unmarshal(f.Data, &m); err != nil {
		slog.Warn("无法理解的 QQ 消息", "error", err)
		return nil
	}
	in := protocol.ChatIncoming{Message: protocol.ChatMessage{ID: m.ID, Text: strings.TrimSpace(qqTag.ReplaceAllString(m.Content, "")), SentAt: m.Timestamp, Mentioned: f.Type == "GROUP_AT_MESSAGE_CREATE"}}
	for _, v := range m.Mentions {
		in.Message.Mentioned = in.Message.Mentioned || v.You
	}
	window := qqDirectWindow
	if f.Type == "C2C_MESSAGE_CREATE" {
		in.Room = protocol.ChatRoom{ID: "user/" + m.Author.User, Direct: true}
		in.Message.Sender.ID = m.Author.User
	} else {
		window = qqGroupWindow
		in.Room = protocol.ChatRoom{ID: "group/" + m.Group, Name: "QQ 群 " + tail(m.Group)}
		in.Message.Sender.ID = m.Author.Member
	}
	in.Message.Sender.Automated = m.Author.Bot
	in.Message.Sender.Name = m.Author.Username
	if in.Message.Sender.Name == "" {
		// 平台不提供昵称，用编号的末尾区分不同的人。
		in.Message.Sender.Name = "QQ 用户 " + tail(in.Message.Sender.ID)
	}
	if in.Room.Direct {
		in.Room.Name = in.Message.Sender.Name
	}
	for _, a := range m.Attachments {
		q.attach(ctx, a.Type, a.URL, a.Wav, a.Text, &in.Message)
	}
	if in.Message.Text == "" && len(in.Message.Images) == 0 && in.Message.Voice == "" {
		if !in.Message.Mentioned && !in.Room.Direct {
			return nil
		}
		in.Message.Text = "（叫了你一声）"
	}
	if !m.Author.Bot {
		q.mu.Lock()
		for room, w := range q.windows {
			if time.Now().After(w.until) {
				delete(q.windows, room)
			}
		}
		q.windows[in.Room.ID] = &qqWindow{message: m.ID, until: time.Now().Add(window)}
		q.mu.Unlock()
	}
	return h.receive(ctx, in)
}

func (q *qq) attach(ctx context.Context, kind, address, wav, heard string, out *protocol.ChatMessage) {
	if strings.HasPrefix(address, "//") {
		address = "https:" + address
	}
	switch {
	case strings.HasPrefix(kind, "image/") && len(out.Images) < 4:
		data, err := download(ctx, address)
		if image := picture(data); err == nil && image != "" {
			out.Images = append(out.Images, image)
			return
		}
		out.Text += "［图片］"
	case kind == "voice" || strings.HasPrefix(kind, "audio/"):
		if heard != "" {
			out.Text += "［语音内容：" + heard + "］"
			return
		}
		// 原始文件是 silk，只有平台给出 wav 时才能识别。
		if data, err := download(ctx, wav); wav != "" && err == nil {
			out.Voice = dataURL("audio/wav", data)
			return
		}
		out.Text += "［语音］"
	default:
		out.Text += "［文件］"
	}
}

func (q *qq) send(ctx context.Context, out outgoing) (string, error) {
	if out.Typing {
		return "", nil
	}
	path, err := qqPath(out.RoomID)
	if err != nil {
		return "", err
	}
	if image := out.Sticker + out.Image; image != "" {
		return q.sendPicture(ctx, out.RoomID, path, image)
	}
	// 平台只收 silk 语音，改发文字。
	text := strings.TrimSpace(out.plain())
	id, err := q.reply(ctx, out.RoomID, path, map[string]any{"msg_type": 0, "content": text})
	if v, ok := errors.AsType[*statusError](err); ok && v.status/100 == 4 && link.MatchString(text) {
		// 没有报备过的网址会被拒绝，去掉之后再发一次。
		return q.reply(ctx, out.RoomID, path, map[string]any{"msg_type": 0, "content": link.ReplaceAllString(text, "（这里不能发链接，去网站上看吧）")})
	}
	return id, err
}

var link = regexp.MustCompile(`https?://[^\s，。！？、（）]+`)

func qqPath(room string) (string, error) {
	kind, id, _ := strings.Cut(room, "/")
	switch {
	case id == "" || strings.ContainsAny(id, "/?#"):
	case kind == "group":
		return "/v2/groups/" + id, nil
	case kind == "user":
		return "/v2/users/" + id, nil
	}
	return "", fmt.Errorf("聊天室编号 %q 不正确", room)
}

// reply 作为对最近一条消息的回复发出。
func (q *qq) reply(ctx context.Context, room, path string, message map[string]any) (string, error) {
	q.mu.Lock()
	w := q.windows[room]
	if w == nil || w.used >= qqReplies || time.Now().After(w.until) {
		q.mu.Unlock()
		return "", errors.New("QQ 只允许在对方说话后的一段时间内回复")
	}
	w.used++
	message["msg_id"], message["msg_seq"] = w.message, w.used
	q.mu.Unlock()
	var sent struct {
		ID string `json:"id"`
	}
	err := q.call(ctx, http.MethodPost, path+"/messages", message, &sent)
	return sent.ID, err
}

func (q *qq) sendPicture(ctx context.Context, room, path, address string) (string, error) {
	mime, data, err := decode(address)
	if err != nil {
		return "", err
	}
	if mime != "image/png" && mime != "image/jpeg" {
		img, _, err := image.Decode(bytes.NewReader(data))
		if err != nil {
			return "", fmt.Errorf("转换图片: %w", err)
		}
		var b bytes.Buffer
		if err := png.Encode(&b, img); err != nil {
			return "", err
		}
		data = b.Bytes()
	}
	var file struct {
		Info string `json:"file_info"`
	}
	if err := q.call(ctx, http.MethodPost, path+"/files", map[string]any{"file_type": 1, "file_data": base64.StdEncoding.EncodeToString(data), "srv_send_msg": false}, &file); err != nil {
		return "", err
	}
	return q.reply(ctx, room, path, map[string]any{"msg_type": 7, "media": map[string]string{"file_info": file.Info}})
}
