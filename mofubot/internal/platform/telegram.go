package platform

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf16"

	"github.com/VOD-Studio/mofubot/protocol"

	"github.com/VOD-Studio/mofubot/internal/outbound"
)

// telegram 用 Bot API 的长轮询收消息，不需要公网地址。
type telegram struct {
	base, token string

	mu sync.Mutex
	me tgUser
}

func newTelegram(config map[string]string) *telegram {
	base := strings.TrimRight(config["base_url"], "/")
	if base == "" {
		base = "https://api.telegram.org"
	}
	return &telegram{base: base, token: config["token"]}
}

func (t *telegram) abilities() abilities  { return abilities{Pictures: true, Voice: true, Groups: true} }
func (t *telegram) reachable(string) bool { return true }

type tgUser struct {
	ID        int64  `json:"id"`
	IsBot     bool   `json:"is_bot"`
	FirstName string `json:"first_name"`
	LastName  string `json:"last_name"`
	Username  string `json:"username"`
	// ReadsAll 为假表示开着隐私模式，群里只能收到 @ 它和回复它的消息。
	ReadsAll bool `json:"can_read_all_group_messages"`
}

func (u tgUser) name() string { return strings.TrimSpace(u.FirstName + " " + u.LastName) }

type tgEntity struct {
	Type   string  `json:"type"`
	Offset int     `json:"offset"`
	Length int     `json:"length"`
	User   *tgUser `json:"user,omitempty"`
}

type tgFile struct {
	ID   string `json:"file_id"`
	Size int64  `json:"file_size"`
}

type tgMessage struct {
	ID       int64   `json:"message_id"`
	Thread   int64   `json:"message_thread_id"`
	InTopic  bool    `json:"is_topic_message"`
	From     *tgUser `json:"from"`
	Sender   *tgChat `json:"sender_chat"`
	Chat     tgChat  `json:"chat"`
	Date     int64   `json:"date"`
	Text     string  `json:"text"`
	Caption  string  `json:"caption"`
	Entities []tgEntity
	Reply    *struct {
		ID      int64   `json:"message_id"`
		From    *tgUser `json:"from"`
		Text    string  `json:"text"`
		Caption string  `json:"caption"`
	} `json:"reply_to_message"`
	// Forward 说明转发自谁，按来源只有其中一项。
	Forward *struct {
		User   *tgUser `json:"sender_user"`
		Hidden string  `json:"sender_user_name"`
		Sender *tgChat `json:"sender_chat"`
		Chat   *tgChat `json:"chat"`
	} `json:"forward_origin"`
	Photo   []tgFile `json:"photo"`
	Voice   *tgFile  `json:"voice"`
	Sticker *struct {
		tgFile
		Emoji    string  `json:"emoji"`
		Animated bool    `json:"is_animated"`
		Video    bool    `json:"is_video"`
		Thumb    *tgFile `json:"thumbnail"`
	} `json:"sticker"`
}

type tgChat struct {
	ID       int64  `json:"id"`
	Type     string `json:"type"`
	Title    string `json:"title"`
	Username string `json:"username"`
}

// UnmarshalJSON 把图片说明的格式标记并入 Entities，两者不会同时出现。
func (m *tgMessage) UnmarshalJSON(raw []byte) error {
	type plain tgMessage
	var v struct {
		plain
		Entities        []tgEntity `json:"entities"`
		CaptionEntities []tgEntity `json:"caption_entities"`
	}
	if err := json.Unmarshal(raw, &v); err != nil {
		return err
	}
	*m = tgMessage(v.plain)
	m.Entities = append(v.Entities, v.CaptionEntities...)
	return nil
}

type tgUpdate struct {
	ID      int64      `json:"update_id"`
	Message *tgMessage `json:"message"`
	Edited  *tgMessage `json:"edited_message"`
}

// tgState 是保存下来的位置，Next 是下一条没有处理的更新。
type tgState struct {
	Next int64 `json:"next"`
}

type tgResponse struct {
	OK          bool            `json:"ok"`
	Result      json.RawMessage `json:"result"`
	Description string          `json:"description"`
	Parameters  struct {
		RetryAfter int `json:"retry_after"`
	} `json:"parameters"`
}

// call 调用一个方法，被限流时等待后重试一次。
func (t *telegram) call(ctx context.Context, method string, in, out any) error {
	return t.retry(ctx, func() (*http.Request, error) {
		raw, err := json.Marshal(in)
		if err != nil {
			return nil, err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, t.base+"/bot"+t.token+"/"+method, bytes.NewReader(raw))
		if err == nil {
			req.Header.Set("Content-Type", "application/json")
		}
		return req, err
	}, out)
}

// upload 调用一个带附件的方法。
func (t *telegram) upload(ctx context.Context, method, field, name string, data []byte, values map[string]string) (id string, err error) {
	var sent tgMessage
	err = t.retry(ctx, func() (*http.Request, error) {
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		for k, v := range values {
			if err := form.WriteField(k, v); err != nil {
				return nil, err
			}
		}
		part, err := form.CreateFormFile(field, name)
		if err != nil {
			return nil, err
		}
		if _, err := part.Write(data); err != nil {
			return nil, err
		}
		if err := form.Close(); err != nil {
			return nil, err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, t.base+"/bot"+t.token+"/"+method, &body)
		if err == nil {
			req.Header.Set("Content-Type", form.FormDataContentType())
		}
		return req, err
	}, &sent)
	return strconv.FormatInt(sent.ID, 10), err
}

func (t *telegram) retry(ctx context.Context, build func() (*http.Request, error), out any) error {
	for attempt := 0; ; attempt++ {
		req, err := build()
		if err != nil {
			return errors.New("接口地址无效")
		}
		resp, err := outbound.Do(client, req)
		if err != nil {
			return err
		}
		raw, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
		_ = resp.Body.Close()
		if err != nil {
			return err
		}
		var v tgResponse
		if err := json.Unmarshal(raw, &v); err != nil {
			return &statusError{resp.StatusCode, raw}
		}
		switch {
		case v.OK:
			return json.Unmarshal(v.Result, out)
		case resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusNotFound:
			return permanent("Telegram 不认识这个令牌，请重新从 @BotFather 复制")
		case resp.StatusCode == http.StatusTooManyRequests && attempt == 0 && v.Parameters.RetryAfter <= 30:
			if !wait(ctx, time.Duration(v.Parameters.RetryAfter)*time.Second) {
				return ctx.Err()
			}
		default:
			return errors.New("Telegram：" + v.Description)
		}
	}
}

func (t *telegram) run(ctx context.Context, h host) error {
	var me tgUser
	if err := t.call(ctx, "getMe", struct{}{}, &me); err != nil {
		return err
	}
	t.mu.Lock()
	t.me = me
	t.mu.Unlock()
	// 设置过 webhook 的机器人不能长轮询。
	var done bool
	if err := t.call(ctx, "deleteWebhook", struct{}{}, &done); err != nil {
		return err
	}
	hint := ""
	if !me.ReadsAll {
		hint = "这个机器人开着隐私模式，在群里只能看到 @ 它和回复它的消息。想让它主动接话，向 @BotFather 发送 /setprivacy 选择 Disable，再把它移出群重新加入。"
	}
	h.ready("@"+me.Username, hint)

	var state tgState
	if len(h.state) > 0 {
		_ = json.Unmarshal(h.state, &state)
	} else {
		// 第一次接入时不处理之前积压的消息。
		var old []tgUpdate
		if err := t.call(ctx, "getUpdates", map[string]any{"offset": -1, "timeout": 0}, &old); err != nil {
			return err
		}
		if len(old) > 0 {
			state.Next = old[len(old)-1].ID + 1
		}
		h.save(state)
	}
	for ctx.Err() == nil {
		var updates []tgUpdate
		if err := t.call(ctx, "getUpdates", map[string]any{"offset": state.Next, "timeout": 50, "allowed_updates": []string{"message", "edited_message"}}, &updates); err != nil {
			return err
		}
		for _, u := range updates {
			if err := t.take(ctx, h, u); err != nil {
				return err
			}
			state.Next = u.ID + 1
			h.save(state)
		}
	}
	return ctx.Err()
}

func (t *telegram) take(ctx context.Context, h host, u tgUpdate) error {
	m := u.Message
	if m == nil {
		m = u.Edited
	}
	if m == nil || (m.Chat.Type != "private" && m.Chat.Type != "group" && m.Chat.Type != "supergroup") {
		return nil
	}
	in, ok := t.incoming(ctx, m, u.Edited == nil)
	if !ok {
		return nil
	}
	return h.receive(ctx, in)
}

// incoming 转换一条消息，没有可以理解的内容时 ok 为假。修改过的消息不再下载附件。
func (t *telegram) incoming(ctx context.Context, m *tgMessage, fresh bool) (in protocol.ChatIncoming, ok bool) {
	t.mu.Lock()
	me := t.me
	t.mu.Unlock()
	in.Room = protocol.ChatRoom{ID: strconv.FormatInt(m.Chat.ID, 10), Name: m.Chat.Title, Direct: m.Chat.Type == "private"}
	if m.InTopic {
		in.Room.ID += "/" + strconv.FormatInt(m.Thread, 10)
	}
	in.Message = protocol.ChatMessage{ID: strconv.FormatInt(m.ID, 10), Text: m.Text + m.Caption, SentAt: time.Unix(m.Date, 0)}
	switch {
	case m.Sender != nil && m.Sender.ID != 0:
		// 以频道或群的身份匿名发言，此时 from 是一个占位账号。
		in.Message.Sender = protocol.ChatSender{ID: strconv.FormatInt(m.Sender.ID, 10), Name: m.Sender.Title}
	case m.From != nil:
		in.Message.Sender = protocol.ChatSender{ID: strconv.FormatInt(m.From.ID, 10), Name: m.From.name(), Automated: m.From.IsBot}
	default:
		return in, false
	}
	if in.Room.Direct {
		in.Room.Name = in.Message.Sender.Name
	}
	if m.Reply != nil && m.Reply.ID != m.Thread {
		in.Message.ReplyTo = strconv.FormatInt(m.Reply.ID, 10)
		in.Message.Mentioned = m.Reply.From != nil && m.Reply.From.ID == me.ID
		if m.Reply.From != nil {
			in.Message.Quote = &protocol.ChatQuote{Name: m.Reply.From.name(), Text: m.Reply.Text + m.Reply.Caption, Self: in.Message.Mentioned}
		}
	}
	units := utf16.Encode([]rune(in.Message.Text))
	for _, e := range m.Entities {
		if e.Offset < 0 || e.Length < 0 || e.Offset+e.Length > len(units) {
			continue
		}
		text := string(utf16.Decode(units[e.Offset : e.Offset+e.Length]))
		switch e.Type {
		case "mention":
			in.Message.Mentioned = in.Message.Mentioned || strings.EqualFold(text, "@"+me.Username)
		case "text_mention":
			in.Message.Mentioned = in.Message.Mentioned || (e.User != nil && e.User.ID == me.ID)
		case "bot_command":
			_, to, named := strings.Cut(text, "@")
			in.Message.Mentioned = in.Message.Mentioned || (named && strings.EqualFold(to, me.Username))
		}
	}
	if fresh {
		t.attach(ctx, m, &in.Message)
	}
	if f := m.Forward; f != nil {
		name := f.Hidden
		switch {
		case f.User != nil:
			name = f.User.name()
		case f.Sender != nil:
			name = f.Sender.Title
		case f.Chat != nil:
			name = f.Chat.Title
		}
		// 转发的话不是这个人说的，里面 @ 了谁也不算。
		in.Message.Forward = []protocol.ForwardedMessage{{Name: name, Text: in.Message.Text, Images: in.Message.Images}}
		in.Message.Text, in.Message.Images, in.Message.Mentioned = "", nil, false
	}
	return in, len(in.Message.Forward) > 0 || strings.TrimSpace(in.Message.Text) != "" || len(in.Message.Images) > 0 || in.Message.Voice != ""
}

// attach 取回图片、表情和语音。取不到时写成文字，不丢掉整条消息。
func (t *telegram) attach(ctx context.Context, m *tgMessage, out *protocol.ChatMessage) {
	get := func(f tgFile, label string) []byte {
		data, err := t.file(ctx, f)
		if err != nil {
			slog.Warn("取回 Telegram 附件失败", "error", err)
			out.Text += label
		}
		return data
	}
	if n := len(m.Photo); n > 0 {
		// 由小到大排列，取长边在 1280 左右的一张就够看清。
		if image := picture(get(m.Photo[min(n-1, 2)], "［图片］")); image != "" {
			out.Images = append(out.Images, image)
		}
	}
	if s := m.Sticker; s != nil {
		file := s.tgFile
		if s.Animated || s.Video {
			if s.Thumb == nil {
				out.Text += "［表情：" + s.Emoji + "］"
				return
			}
			file = *s.Thumb // 动态表情看缩略图
		}
		if image := picture(get(file, "［表情："+s.Emoji+"］")); image != "" {
			out.Images = append(out.Images, image)
		}
	}
	if m.Voice != nil {
		if data := get(*m.Voice, "［语音］"); len(data) > 0 {
			out.Voice = dataURL("audio/ogg", data)
		}
	}
}

func (t *telegram) file(ctx context.Context, f tgFile) ([]byte, error) {
	if f.Size > maxMedia {
		return nil, errors.New("文件太大")
	}
	var info struct {
		Path string `json:"file_path"`
	}
	if err := t.call(ctx, "getFile", map[string]string{"file_id": f.ID}, &info); err != nil {
		return nil, err
	}
	return download(ctx, t.base+"/file/bot"+t.token+"/"+info.Path)
}

func (t *telegram) send(ctx context.Context, out outgoing) (string, error) {
	chat, thread, _ := strings.Cut(out.RoomID, "/")
	values := map[string]string{"chat_id": chat}
	if thread != "" {
		values["message_thread_id"] = thread
	}
	if out.Typing {
		var done bool
		return "", t.call(ctx, "sendChatAction", merge(values, "action", "typing"), &done)
	}
	if out.Voice != "" {
		mime, data, err := decode(out.Voice)
		if err != nil {
			return "", err
		}
		// 语音消息只接受 ogg、mp3 和 m4a，其他格式作为文件发出。
		if name, ok := map[string]string{"audio/ogg": "voice.ogg", "audio/mpeg": "voice.mp3", "audio/mp3": "voice.mp3", "audio/mp4": "voice.m4a"}[mime]; ok {
			return t.upload(ctx, "sendVoice", "voice", name, data, values)
		}
		return t.upload(ctx, "sendDocument", "document", "voice.wav", data, values)
	}
	if image := out.Sticker + out.Image; image != "" {
		mime, data, err := decode(image)
		if err != nil {
			return "", err
		}
		switch {
		case mime == "image/gif":
			return t.upload(ctx, "sendAnimation", "animation", "sticker.gif", data, values)
		case mime == "image/webp" && out.Sticker != "":
			if id, err := t.upload(ctx, "sendSticker", "sticker", "sticker.webp", data, values); err == nil {
				return id, nil
			}
		}
		return t.upload(ctx, "sendPhoto", "photo", "picture."+strings.TrimPrefix(mime, "image/"), data, values)
	}
	text, entities := out.entities()
	message := map[string]any{"text": text, "entities": entities}
	for k, v := range values {
		message[k] = v
	}
	if id, err := strconv.ParseInt(out.ReplyTo, 10, 64); err == nil {
		message["reply_parameters"] = map[string]any{"message_id": id, "allow_sending_without_reply": true}
	}
	var sent tgMessage
	err := t.call(ctx, "sendMessage", message, &sent)
	return strconv.FormatInt(sent.ID, 10), err
}

func merge(m map[string]string, key, value string) map[string]string {
	out := map[string]string{key: value}
	for k, v := range m {
		out[k] = v
	}
	return out
}

// entities 把 @ 写成名字并标出位置，没有用户名的人也能收到提醒。位置按 UTF-16 计算。
func (o outgoing) entities() (string, []tgEntity) {
	var b strings.Builder
	list, at := []tgEntity{}, 0
	for _, m := range mentioned.FindAllStringSubmatchIndex(o.Text, -1) {
		b.WriteString(o.Text[at:m[0]])
		at = m[1]
		person := o.Text[m[2]:m[3]]
		name := o.names[person]
		if name == "" {
			continue
		}
		if id, err := strconv.ParseInt(person, 10, 64); err == nil && id > 0 {
			list = append(list, tgEntity{Type: "text_mention", Offset: units(b.String()), Length: units("@" + name), User: &tgUser{ID: id, FirstName: name}})
		}
		b.WriteString("@" + name)
	}
	b.WriteString(o.Text[at:])
	return b.String(), list
}

func units(s string) int { return len(utf16.Encode([]rune(s))) }
