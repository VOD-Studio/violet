package platform

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"github.com/VOD-Studio/mofubot/protocol"
)

// pixel 是一张 1×1 的 GIF。
const pixel = "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"

// inbox 收集 adapter 转交的消息。
type inbox struct {
	ready    chan string
	messages chan protocol.ChatIncoming
	mu       sync.Mutex
	state    json.RawMessage
}

func newInbox() *inbox {
	return &inbox{ready: make(chan string, 10), messages: make(chan protocol.ChatIncoming, 10)}
}

func (b *inbox) host() host {
	b.mu.Lock()
	defer b.mu.Unlock()
	return host{
		state:   b.state,
		ready:   func(name, _ string) { b.ready <- name },
		receive: func(_ context.Context, in protocol.ChatIncoming) error { b.messages <- in; return nil },
		save: func(v any) {
			raw, _ := json.Marshal(v)
			b.mu.Lock()
			b.state = raw
			b.mu.Unlock()
		},
	}
}

func next[T any](t *testing.T, c chan T) T {
	t.Helper()
	select {
	case v := <-c:
		return v
	case <-time.After(5 * time.Second):
		t.Fatal("等待超时")
		panic("不会执行")
	}
}

func TestQQ(t *testing.T) {
	type sent struct {
		path string
		body map[string]any
	}
	out, frames, conns := make(chan sent, 10), make(chan qqFrame, 10), make(chan *websocket.Conn, 2)
	mux := http.NewServeMux()
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	mux.HandleFunc("POST /app/getAppAccessToken", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"access_token":"tok","expires_in":"7200"}`)
	})
	mux.HandleFunc("GET /gateway", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "QQBot tok" {
			t.Error("没有带上访问令牌")
		}
		_, _ = io.WriteString(w, `{"url":"ws`+strings.TrimPrefix(server.URL, "http")+`/ws"}`)
	})
	mux.HandleFunc("GET /ws", func(w http.ResponseWriter, r *http.Request) {
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		_ = wsjson.Write(r.Context(), conn, map[string]any{"op": qqHello, "d": map[string]int{"heartbeat_interval": 50}})
		conns <- conn
		for {
			var f qqFrame
			if wsjson.Read(r.Context(), conn, &f) != nil {
				return
			}
			if f.Op == qqHeartbeat {
				_ = wsjson.Write(r.Context(), conn, map[string]any{"op": 11})
				continue
			}
			frames <- f
		}
	})
	mux.HandleFunc("GET /image", func(w http.ResponseWriter, _ *http.Request) {
		data, _ := base64.StdEncoding.DecodeString(pixel)
		_, _ = w.Write(data)
	})
	mux.HandleFunc("POST /v2/", func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		if text, _ := body["content"].(string); strings.Contains(text, "https://") {
			http.Error(w, `{"message":"请求参数不允许包含url"}`, http.StatusBadRequest)
			return
		}
		out <- sent{r.URL.Path, body}
		_, _ = io.WriteString(w, `{"id":"s1","file_info":"FILE"}`)
	})

	q := newQQ(map[string]string{"app_id": "1", "app_secret": "2"})
	q.tokens, q.api = server.URL, server.URL
	box := newInbox()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	stopped := make(chan error, 1)
	run := func() { stopped <- q.run(ctx, box.host()) }
	go run()

	conn := next(t, conns)
	if f := next(t, frames); f.Op != qqIdentify || !strings.Contains(string(f.Data), "QQBot tok") {
		t.Fatalf("应先登录：%+v", f)
	}
	push := func(seq int, kind string, data any) {
		t.Helper()
		if err := wsjson.Write(ctx, conn, map[string]any{"op": 0, "s": seq, "t": kind, "d": data}); err != nil {
			t.Fatal(err)
		}
	}
	push(1, "READY", map[string]any{"session_id": "ses", "user": map[string]string{"username": "毛毛"}})
	if name := next(t, box.ready); name != "毛毛" {
		t.Errorf("账号名称不符：%q", name)
	}
	if q.reachable("group/G") {
		t.Error("没有人说话时不能主动发言")
	}
	push(2, "GROUP_AT_MESSAGE_CREATE", map[string]any{"id": "m1", "content": " 看看这个 ", "group_openid": "G", "timestamp": "2026-01-01T00:00:00+08:00",
		"author": map[string]string{"member_openid": "ABCD1234"}, "attachments": []map[string]string{{"content_type": "image/gif", "url": server.URL + "/image"}}})
	in := next(t, box.messages)
	if in.Room.ID != "group/G" || in.Message.Text != "看看这个" || !in.Message.Mentioned || in.Message.Sender.Name != "QQ 用户 1234" || len(in.Message.Images) != 1 {
		t.Fatalf("转换不正确：%+v", in)
	}

	send := func(o protocol.ChatOutgoing) error {
		o.RoomID = "group/G"
		_, err := q.send(ctx, outgoing{o, map[string]string{"ABCD1234": "小明"}})
		return err
	}
	if err := send(protocol.ChatOutgoing{Text: "<@ABCD1234> 见 https://example.com/a 吧"}); err != nil {
		t.Fatal(err)
	}
	if v := next(t, out); v.path != "/v2/groups/G/messages" || v.body["msg_id"] != "m1" || strings.Contains(v.body["content"].(string), "http") || !strings.HasPrefix(v.body["content"].(string), "@小明") {
		t.Errorf("网址被拒绝后应去掉再发：%+v", v)
	}
	if err := send(protocol.ChatOutgoing{Sticker: "data:image/gif;base64," + pixel}); err != nil {
		t.Fatal(err)
	}
	upload, message := next(t, out), next(t, out)
	if raw, _ := base64.StdEncoding.DecodeString(upload.body["file_data"].(string)); http.DetectContentType(raw) != "image/png" {
		t.Error("QQ 只收 PNG 和 JPEG")
	}
	if message.body["msg_type"] != 7.0 || message.body["msg_seq"] != 3.0 {
		t.Errorf("图片消息不正确：%+v", message.body)
	}
	for range 2 {
		if err := send(protocol.ChatOutgoing{Text: "嗯"}); err != nil {
			t.Fatal(err)
		}
	}
	if q.reachable("group/G") || send(protocol.ChatOutgoing{Text: "再说一句"}) == nil {
		t.Error("一条消息最多回复 5 次")
	}

	// 断线后接着原来的会话收，不重新登录。
	_ = conn.Close(4009, "")
	if next(t, stopped) == nil {
		t.Error("断开时应返回错误")
	}
	go run()
	conn = next(t, conns)
	if f := next(t, frames); f.Op != qqResume || !strings.Contains(string(f.Data), `"seq":2`) || !strings.Contains(string(f.Data), "ses") {
		t.Errorf("应恢复会话：%+v", f)
	}
	push(3, "RESUMED", "")
	if name := next(t, box.ready); name != "毛毛" {
		t.Errorf("恢复后应显示原来的账号：%q", name)
	}
	_ = conn.Close(4009, "")
	_ = next(t, stopped)

	// 重启后也能接着收。
	q = newQQ(map[string]string{"app_id": "1", "app_secret": "2"})
	q.tokens, q.api = server.URL, server.URL
	go run()
	conn = next(t, conns)
	if f := next(t, frames); f.Op != qqResume || !strings.Contains(string(f.Data), "ses") {
		t.Errorf("重启后应恢复会话：%+v", f)
	}
	_ = conn.Close(4914, "")
	if _, ok := errors.AsType[permanentError](next(t, stopped)); !ok {
		t.Error("被封禁时应提示管理员")
	}
}
