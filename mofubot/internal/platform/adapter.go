package platform

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/protocol"
)

// adapter 是一个平台账号的收发实现。新增平台时实现它，并登记到 kinds。
//
// 编号都用平台自己的写法，前缀由 Service 处理。send 与 reachable 会与 run 同时调用。
type adapter interface {
	// run 连接平台并转交消息，直到 ctx 取消或连接中断。中断后 Service 会再次调用。
	run(ctx context.Context, h host) error
	// send 发出一条消息，返回平台给它的编号。平台不支持的内容改用文字，正在输入等可以忽略。
	send(ctx context.Context, out outgoing) (string, error)
	// reachable 表示现在能不能向聊天室发言。
	reachable(room string) bool
	abilities() abilities
}

// abilities 是平台支持的内容。
type abilities struct {
	Pictures bool `json:"pictures"`
	Voice    bool `json:"voice"`
	// Groups 表示可以在群里使用。
	Groups bool `json:"groups"`
}

// host 是 run 能使用的外部能力。
type host struct {
	// ready 在连上之后调用。name 是平台上的账号，hint 提醒管理员还需要处理的事。
	ready func(name, hint string)
	// receive 转交一条消息。返回错误时消息没有保存，应稍后重新领取。
	receive func(ctx context.Context, in protocol.ChatIncoming) error
	// state 是上次用 save 保存的内容，第一次为空。
	state json.RawMessage
	save  func(state any)
}

// outgoing 是要发出的消息。
type outgoing struct {
	protocol.ChatOutgoing
	// names 是文字里被 @ 的人的名字。
	names map[string]string
}

var mentioned = regexp.MustCompile(`<@([^<>\s]+)>`)

// plain 把 @ 写成名字，用于不能真正 @ 人的平台。
func (o outgoing) plain() string {
	return mentioned.ReplaceAllStringFunc(o.Text, func(v string) string {
		if name := o.names[v[2:len(v)-1]]; name != "" {
			return "@" + name
		}
		return ""
	})
}

// permanentError 表示需要管理员处理的问题，不必频繁重试。
type permanentError struct{ message string }

func (e permanentError) Error() string { return e.message }

func permanent(format string, args ...any) error { return permanentError{fmt.Sprintf(format, args...)} }

const maxMedia = 10 << 20

var client = &http.Client{Timeout: 100 * time.Second}

// statusError 是平台返回的非 2xx 响应。
type statusError struct {
	status int
	body   []byte
}

func (e *statusError) Error() string {
	return fmt.Sprintf("平台返回 %d：%s", e.status, clip(string(e.body), 200))
}

// request 发出 JSON 请求并解析结果，in 与 out 可以为 nil。
func request(ctx context.Context, method, address string, header http.Header, in, out any) (http.Header, error) {
	var body io.Reader
	if in != nil {
		raw, err := json.Marshal(in)
		if err != nil {
			return nil, err
		}
		body = strings.NewReader(string(raw))
	}
	req, err := http.NewRequestWithContext(ctx, method, address, body)
	if err != nil {
		return nil, err
	}
	for k, v := range header {
		req.Header[k] = v
	}
	if in != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	return do(req, out)
}

func do(req *http.Request, out any) (http.Header, error) {
	resp, err := client.Do(req)
	if err != nil {
		return nil, withoutAddress(err)
	}
	defer func() { _ = resp.Body.Close() }()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, withoutAddress(err)
	}
	if resp.StatusCode/100 != 2 {
		return nil, &statusError{resp.StatusCode, raw}
	}
	if out == nil {
		return resp.Header, nil
	}
	return resp.Header, json.Unmarshal(raw, out)
}

// withoutAddress 去掉错误里的地址，有的平台把密钥放在地址里。
func withoutAddress(err error) error {
	if v, ok := errors.AsType[*url.Error](err); ok {
		return v.Err
	}
	return err
}

// download 取回平台上的文件。
func download(ctx context.Context, address string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, errors.New("文件地址无效")
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, withoutAddress(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, &statusError{status: resp.StatusCode}
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxMedia+1))
	if err == nil && len(data) > maxMedia {
		err = errors.New("文件太大")
	}
	return data, err
}

// picture 把图片写成 data URL，内容不是图片时返回空。
func picture(data []byte) string {
	if mime := http.DetectContentType(data); strings.HasPrefix(mime, "image/") {
		return dataURL(mime, data)
	}
	return ""
}

func dataURL(mime string, data []byte) string {
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)
}

func decode(address string) (mime string, data []byte, err error) {
	head, encoded, ok := strings.Cut(address, ";base64,")
	if !ok {
		return "", nil, errors.New("附件格式不正确")
	}
	data, err = base64.StdEncoding.DecodeString(encoded)
	mime, _, _ = strings.Cut(strings.TrimPrefix(head, "data:"), ";")
	return mime, data, err
}

func clip(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n]) + "…"
}

// wait 等待一段时间，ctx 取消时立即返回 false。
func wait(ctx context.Context, d time.Duration) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}

// tail 取编号的末尾几位，用来区分没有名字的人。
func tail(id string) string { return id[max(len(id)-4, 0):] }
