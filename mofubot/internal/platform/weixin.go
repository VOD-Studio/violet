package platform

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/md5" // #nosec G501 -- 接口要求的校验值，不用于安全
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

// 微信官方提供给智能助手的接口，扫码授权后用长轮询收发私聊消息。
const (
	wxBase = "https://ilinkai.weixin.qq.com"
	wxCDN  = "https://novac2c.cdn.weixin.qq.com/c2c"
	// wxProtocol 是实现时依据的协议版本，按 主<<16|次<<8|修订 编码。
	wxProtocol = 2<<16 | 4<<8 | 10
	// wxStale 表示授权已经失效，需要重新扫码。
	wxStale = -14
)

type weixin struct {
	base, cdn, token, version string

	mu sync.Mutex
	// contexts 是每个人最近一条消息带来的凭据，回复时要原样带上。
	contexts map[string]string
	// tickets 是显示“正在输入”用的凭据。
	tickets map[string]string
}

func newWeixin(config map[string]string, version string) *weixin {
	w := &weixin{base: config["base_url"], cdn: config["cdn_url"], token: config["token"], version: version, contexts: map[string]string{}, tickets: map[string]string{}}
	if w.base == "" {
		w.base = wxBase
	}
	if w.cdn == "" {
		w.cdn = wxCDN
	}
	w.base, w.cdn = strings.TrimRight(w.base, "/"), strings.TrimRight(w.cdn, "/")
	return w
}

func (w *weixin) abilities() abilities { return abilities{Pictures: true} }

func (w *weixin) reachable(room string) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.contexts[room] != ""
}

// wxID 兼容写成数字或字符串的编号，数字可能超过 JSON 能精确表示的范围。
type wxID string

func (v *wxID) UnmarshalJSON(raw []byte) error {
	*v = wxID(strings.Trim(string(raw), `"`))
	if *v == "null" || *v == "0" {
		*v = ""
	}
	return nil
}

type wxMedia struct {
	Param   string `json:"encrypt_query_param,omitempty"`
	Key     string `json:"aes_key,omitempty"`
	Encrypt int    `json:"encrypt_type,omitempty"`
	URL     string `json:"full_url,omitempty"`
}

type wxItem struct {
	Type int `json:"type"`
	Text *struct {
		Text string `json:"text"`
	} `json:"text_item,omitempty"`
	Image *struct {
		Media wxMedia `json:"media"`
		// Key 是十六进制的密钥，优先于 Media 里的。
		Key  string `json:"aeskey,omitempty"`
		Size int    `json:"mid_size,omitempty"`
	} `json:"image_item,omitempty"`
	Voice *struct {
		Text string `json:"text"`
	} `json:"voice_item,omitempty"`
	Quote *struct {
		ID   wxID    `json:"svr_id"`
		Item *wxItem `json:"message_item"`
	} `json:"ref_msg,omitempty"`
	ID wxID `json:"msg_id,omitempty"`
}

// 消息内容的种类。
const (
	wxText  = 1
	wxImage = 2
	wxVoice = 3
	wxFile  = 4
	wxVideo = 5
)

type wxMessage struct {
	ID      wxID     `json:"message_id"`
	From    string   `json:"from_user_id"`
	Group   string   `json:"group_id"`
	Created int64    `json:"create_time_ms"`
	Type    int      `json:"message_type"`
	Items   []wxItem `json:"item_list"`
	Context string   `json:"context_token"`
}

type wxStatus struct {
	Ret     int    `json:"ret"`
	Code    int    `json:"errcode"`
	Message string `json:"errmsg"`
}

func (s wxStatus) err() error {
	switch {
	case s.Ret == wxStale || s.Code == wxStale:
		return permanent("微信授权已经失效，请重新扫码")
	case s.Ret != 0 || s.Code != 0:
		return fmt.Errorf("微信返回错误 %d：%s", max(s.Ret, s.Code, -max(-s.Ret, -s.Code)), s.Message)
	}
	return nil
}

// wxHeaders 是每个请求都要带的请求头。
func wxHeaders(token string) http.Header {
	h := http.Header{"Ilink-App-Id": {"bot"}, "Ilink-App-Clientversion": {strconv.Itoa(wxProtocol)}}
	if token != "" {
		var n [4]byte
		_, _ = rand.Read(n[:])
		h.Set("AuthorizationType", "ilink_bot_token")
		h.Set("X-Wechat-Uin", base64.StdEncoding.EncodeToString([]byte(strconv.FormatUint(uint64(binary.BigEndian.Uint32(n[:])), 10))))
		h.Set("Authorization", "Bearer "+token)
	}
	return h
}

// call 提交一个请求，in 会带上来源信息。
func (w *weixin) call(ctx context.Context, path string, in map[string]any, out any) error {
	in["base_info"] = map[string]string{"channel_version": "2.4.10", "bot_agent": wxAgent(w.version)}
	_, err := request(ctx, http.MethodPost, w.base+"/ilink/bot/"+path, wxHeaders(w.token), in, out)
	return err
}

// wxAgent 只允许 名称/版本 的写法。
func wxAgent(version string) string {
	version = strings.Map(func(r rune) rune {
		if strings.ContainsRune("0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ._-", r) {
			return r
		}
		return -1
	}, version)
	if version == "" {
		version = "dev"
	}
	return "MofuBot/" + version[:min(len(version), 32)]
}

type wxState struct {
	Cursor   string            `json:"cursor"`
	Contexts map[string]string `json:"contexts"`
}

func (w *weixin) run(ctx context.Context, h host) error {
	if w.token == "" {
		return permanent("还没有扫码授权")
	}
	var state wxState
	if len(h.state) > 0 {
		_ = json.Unmarshal(h.state, &state)
	}
	w.mu.Lock()
	for k, v := range state.Contexts {
		w.contexts[k] = v
	}
	w.mu.Unlock()
	connected := false
	for {
		var out struct {
			wxStatus
			Messages []wxMessage `json:"msgs"`
			Cursor   string      `json:"get_updates_buf"`
		}
		// 没有消息时对方也会在一分钟内返回。
		limited, cancel := context.WithTimeout(ctx, time.Minute)
		err := w.call(limited, "getupdates", map[string]any{"get_updates_buf": state.Cursor}, &out)
		timeout := limited.Err() != nil && ctx.Err() == nil
		cancel()
		if err != nil && !timeout {
			return err
		}
		if err := out.err(); err != nil {
			return err
		}
		if !connected {
			connected = true
			h.ready("微信", "微信只支持私聊，由扫码的人和其他添加了它的人使用。")
		}
		for _, m := range out.Messages {
			if err := w.take(ctx, h, m); err != nil {
				return err
			}
		}
		if out.Cursor != "" && out.Cursor != state.Cursor {
			state.Cursor = out.Cursor
			w.mu.Lock()
			state.Contexts = make(map[string]string, len(w.contexts))
			for k, v := range w.contexts {
				state.Contexts[k] = v
			}
			w.mu.Unlock()
			h.save(state)
		}
	}
}

func (w *weixin) take(ctx context.Context, h host, m wxMessage) error {
	if m.Type != 1 || m.From == "" || m.Group != "" {
		return nil
	}
	in := protocol.ChatIncoming{Room: protocol.ChatRoom{ID: m.From, Direct: true, Name: "微信用户 " + wxTail(m.From)}}
	in.Message = protocol.ChatMessage{ID: string(m.ID), Sender: protocol.ChatSender{ID: m.From, Name: in.Room.Name}, SentAt: time.UnixMilli(m.Created)}
	for _, v := range m.Items {
		if in.Message.ID == "" {
			in.Message.ID = string(v.ID)
		}
		if v.Quote != nil && v.Quote.ID != "" {
			in.Message.ReplyTo = string(v.Quote.ID)
		}
		switch {
		case v.Type == wxText && v.Text != nil:
			in.Message.Text += v.Text.Text
		case v.Type == wxImage && v.Image != nil:
			key := v.Image.Media.Key
			if v.Image.Key != "" {
				if raw, err := hex.DecodeString(v.Image.Key); err == nil {
					key = base64.StdEncoding.EncodeToString(raw)
				}
			}
			data, err := w.fetch(ctx, v.Image.Media, key)
			if err != nil {
				slog.Warn("取回微信图片失败", "error", err)
			}
			if image := picture(data); image != "" {
				in.Message.Images = append(in.Message.Images, image)
			} else {
				in.Message.Text += "［图片］"
			}
		case v.Type == wxVoice && v.Voice != nil && v.Voice.Text != "":
			in.Message.Text += "［语音内容：" + v.Voice.Text + "］"
		case v.Type == wxVoice:
			in.Message.Text += "［语音］"
		case v.Type == wxFile:
			in.Message.Text += "［文件］"
		case v.Type == wxVideo:
			in.Message.Text += "［视频］"
		}
	}
	if m.Context != "" {
		w.mu.Lock()
		w.contexts[m.From] = m.Context
		w.mu.Unlock()
	}
	if in.Message.ID == "" || (strings.TrimSpace(in.Message.Text) == "" && len(in.Message.Images) == 0) {
		return nil
	}
	return h.receive(ctx, in)
}

// wxTail 取编号中 @ 之前的末尾几位。
func wxTail(id string) string {
	id, _, _ = strings.Cut(id, "@")
	return tail(id)
}

// fetch 取回并解密一个文件。
func (w *weixin) fetch(ctx context.Context, m wxMedia, key string) ([]byte, error) {
	address := m.URL
	if address == "" {
		address = w.cdn + "/download?encrypted_query_param=" + url.QueryEscape(m.Param)
	}
	data, err := download(ctx, address)
	if err != nil || key == "" {
		return data, err
	}
	raw, err := base64.StdEncoding.DecodeString(key)
	if err != nil {
		return nil, err
	}
	if len(raw) == 32 {
		// 有时是十六进制文字再做一次 base64。
		if raw, err = hex.DecodeString(string(raw)); err != nil {
			return nil, err
		}
	}
	return openECB(raw, data)
}

func (w *weixin) send(ctx context.Context, out outgoing) (string, error) {
	w.mu.Lock()
	token := w.contexts[out.RoomID]
	w.mu.Unlock()
	if out.Typing {
		return "", w.typing(ctx, out.RoomID, token)
	}
	var item map[string]any
	if image := out.Sticker + out.Image; image != "" {
		var err error
		if item, err = w.upload(ctx, out.RoomID, image); err != nil {
			return "", err
		}
	} else {
		item = map[string]any{"type": wxText, "text_item": map[string]string{"text": out.plain()}}
	}
	var sent struct {
		wxStatus
		ID wxID `json:"message_id"`
	}
	err := w.call(ctx, "sendmessage", map[string]any{"msg": map[string]any{
		"from_user_id": "", "to_user_id": out.RoomID, "client_id": store.NewID("mofubot"), "message_type": 2, "message_state": 2,
		"item_list": []any{item}, "context_token": token,
	}}, &sent)
	return string(sent.ID), errors.Join(err, sent.err())
}

func (w *weixin) typing(ctx context.Context, person, token string) error {
	w.mu.Lock()
	ticket := w.tickets[person]
	w.mu.Unlock()
	if ticket == "" {
		var config struct {
			wxStatus
			Ticket string `json:"typing_ticket"`
		}
		if err := w.call(ctx, "getconfig", map[string]any{"ilink_user_id": person, "context_token": token}, &config); err != nil || config.Ticket == "" {
			return errors.Join(err, config.err())
		}
		ticket = config.Ticket
		w.mu.Lock()
		w.tickets[person] = ticket
		w.mu.Unlock()
	}
	var status wxStatus
	err := w.call(ctx, "sendtyping", map[string]any{"ilink_user_id": person, "typing_ticket": ticket, "status": 1}, &status)
	if err != nil || status.err() != nil {
		w.mu.Lock()
		delete(w.tickets, person)
		w.mu.Unlock()
	}
	return errors.Join(err, status.err())
}

// upload 加密上传一张图片，返回消息里的写法。
func (w *weixin) upload(ctx context.Context, person, address string) (map[string]any, error) {
	_, data, err := decode(address)
	if err != nil {
		return nil, err
	}
	var key, name [16]byte
	_, _ = rand.Read(key[:])
	_, _ = rand.Read(name[:])
	sealed := sealECB(key[:], data)
	sum := md5.Sum(data) // #nosec G401 -- 接口要求的校验值
	file := hex.EncodeToString(name[:])
	var to struct {
		wxStatus
		Param string `json:"upload_param"`
		URL   string `json:"upload_full_url"`
	}
	if err := w.call(ctx, "getuploadurl", map[string]any{
		"filekey": file, "media_type": 1, "to_user_id": person, "rawsize": len(data), "rawfilemd5": hex.EncodeToString(sum[:]),
		"filesize": len(sealed), "no_need_thumb": true, "aeskey": hex.EncodeToString(key[:]),
	}, &to); err != nil {
		return nil, err
	}
	if err := to.err(); err != nil {
		return nil, err
	}
	if to.URL == "" {
		to.URL = w.cdn + "/upload?encrypted_query_param=" + url.QueryEscape(to.Param) + "&filekey=" + file
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, to.URL, bytes.NewReader(sealed))
	if err != nil {
		return nil, errors.New("上传地址无效")
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	header, err := do(req, nil)
	if err != nil {
		return nil, err
	}
	param := header.Get("X-Encrypted-Param")
	if param == "" {
		return nil, errors.New("上传图片后没有得到地址")
	}
	return map[string]any{"type": wxImage, "image_item": map[string]any{
		"media":    wxMedia{Param: param, Key: base64.StdEncoding.EncodeToString([]byte(hex.EncodeToString(key[:]))), Encrypt: 1},
		"mid_size": len(sealed),
	}}, nil
}

// sealECB 与 openECB 是接口规定的 AES-128-ECB 加 PKCS#7 填充，标准库不直接提供。
func sealECB(key, data []byte) []byte {
	pad := aes.BlockSize - len(data)%aes.BlockSize
	out := append(bytes.Clone(data), bytes.Repeat([]byte{byte(pad)}, pad)...)
	block, err := aes.NewCipher(key)
	if err != nil {
		panic(err) // 密钥由上面生成，长度固定
	}
	for i := 0; i < len(out); i += aes.BlockSize {
		block.Encrypt(out[i:], out[i:])
	}
	return out
}

func openECB(key, data []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	if len(data) == 0 || len(data)%aes.BlockSize != 0 {
		return nil, errors.New("密文长度不正确")
	}
	out := bytes.Clone(data)
	for i := 0; i < len(out); i += aes.BlockSize {
		block.Decrypt(out[i:], out[i:])
	}
	pad := int(out[len(out)-1])
	if pad == 0 || pad > aes.BlockSize {
		return nil, errors.New("密钥不正确")
	}
	return out[:len(out)-pad], nil
}

// weixinLogin 是一次扫码授权。
type weixinLogin struct {
	base, qr string
	// Image 是要显示成二维码的内容。
	Image string
}

func startWeixin(ctx context.Context, base string) (*weixinLogin, error) {
	if base == "" {
		base = wxBase
	}
	var out struct {
		wxStatus
		QR    string `json:"qrcode"`
		Image string `json:"qrcode_img_content"`
	}
	if _, err := request(ctx, http.MethodPost, base+"/ilink/bot/get_bot_qrcode?bot_type=3", wxHeaders(""), map[string]any{"local_token_list": []string{}}, &out); err != nil {
		return nil, err
	}
	if err := out.err(); err != nil {
		return nil, err
	}
	if out.QR == "" || out.Image == "" {
		return nil, errors.New("微信没有返回二维码")
	}
	return &weixinLogin{base: base, qr: out.QR, Image: out.Image}, nil
}

// 扫码的进展。
const (
	loginWaiting = "waiting"
	loginScanned = "scanned"
	// loginCode 表示要输入手机上显示的数字。
	loginCode    = "code"
	loginDone    = "done"
	loginExpired = "expired"
)

// poll 查询一次扫码的进展，完成时返回要保存的设置。没有进展时对方会等一会儿才返回。
func (l *weixinLogin) poll(ctx context.Context, code string) (state string, config map[string]string, err error) {
	query := url.Values{"qrcode": {l.qr}}
	if code != "" {
		query.Set("verify_code", code)
	}
	var out struct {
		Status string `json:"status"`
		Token  string `json:"bot_token"`
		ID     string `json:"ilink_bot_id"`
		Base   string `json:"baseurl"`
		Host   string `json:"redirect_host"`
	}
	ctx, cancel := context.WithTimeout(ctx, 40*time.Second)
	defer cancel()
	if _, err := request(ctx, http.MethodGet, l.base+"/ilink/bot/get_qrcode_status?"+query.Encode(), wxHeaders(""), nil, &out); err != nil {
		if ctx.Err() != nil || errors.Is(err, io.ErrUnexpectedEOF) {
			return loginWaiting, nil, nil
		}
		return "", nil, err
	}
	switch out.Status {
	case "scaned":
		return loginScanned, nil, nil
	case "scaned_but_redirect":
		// 账号在另一个机房，之后向那边查询。只接受微信自己的域名。
		if out.Host != "" && !strings.ContainsAny(out.Host, "/@:?#") && strings.HasSuffix(out.Host, ".qq.com") {
			l.base = "https://" + out.Host
		}
		return loginScanned, nil, nil
	case "need_verifycode":
		return loginCode, nil, nil
	case "expired", "verify_code_blocked", "binded_redirect":
		return loginExpired, nil, nil
	case "confirmed":
		if out.Token == "" {
			return "", nil, errors.New("微信没有返回授权")
		}
		return loginDone, map[string]string{"token": out.Token, "base_url": out.Base, "account": out.ID}, nil
	}
	return loginWaiting, nil, nil
}
