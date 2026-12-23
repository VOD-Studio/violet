package platform

import (
	"context"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/protocol"
)

func TestWeixin(t *testing.T) {
	image, _ := base64.StdEncoding.DecodeString(pixel)
	key := []byte("0123456789abcdef")
	var uploaded []byte
	updates, sent := make(chan string, 10), make(chan map[string]any, 10)
	mux := http.NewServeMux()
	reply := func(path string, h func(map[string]any) string) {
		mux.HandleFunc("POST /ilink/bot/"+path, func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("Authorization") != "Bearer tok" || r.Header.Get("X-WECHAT-UIN") == "" || r.Header.Get("iLink-App-Id") != "bot" {
				t.Errorf("%s 的请求头不完整：%v", path, r.Header)
			}
			var in map[string]any
			_ = json.NewDecoder(r.Body).Decode(&in)
			_, _ = io.WriteString(w, h(in))
		})
	}
	reply("getupdates", func(in map[string]any) string {
		select {
		case v := <-updates:
			return fmt.Sprintf(v, in["get_updates_buf"])
		case <-t.Context().Done():
			return `{}`
		}
	})
	reply("sendmessage", func(in map[string]any) string { sent <- in["msg"].(map[string]any); return `{"message_id":99}` })
	reply("getuploadurl", func(map[string]any) string { return `{"upload_param":"up"}` })
	mux.HandleFunc("POST /upload", func(w http.ResponseWriter, r *http.Request) {
		uploaded, _ = io.ReadAll(r.Body)
		w.Header().Set("x-encrypted-param", "down")
	})
	mux.HandleFunc("GET /download", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(sealECB(key, image)) })
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)

	w := newWeixin(map[string]string{"token": "tok", "base_url": server.URL}, "1.0 (test)")
	w.cdn = server.URL
	box := newInbox()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	stopped := make(chan error, 1)
	go func() { stopped <- w.run(ctx, box.host()) }()
	// 编号超过了浮点数能精确表示的范围。
	updates <- `{"get_updates_buf":"c1%.0s","msgs":[{"message_id":9007199254740993,"from_user_id":"abcd1234@im.wechat","message_type":1,"context_token":"ctx","create_time_ms":1767225600000,
		"item_list":[{"type":1,"text_item":{"text":"你好"}},{"type":2,"image_item":{"aeskey":"` + hex.EncodeToString(key) + `","media":{"encrypt_query_param":"p"}}},{"type":3,"voice_item":{"text":"晚上吃什么"}}]},
		{"message_id":2,"from_user_id":"bot","message_type":2,"item_list":[{"type":1,"text_item":{"text":"自己的话"}}]}]}`
	next(t, box.ready)
	in := next(t, box.messages)
	if in.Message.ID != "9007199254740993" || !in.Room.Direct || in.Message.Text != "你好［语音内容：晚上吃什么］" || len(in.Message.Images) != 1 || !strings.HasSuffix(in.Message.Images[0], pixel) {
		t.Fatalf("转换不正确：%+v", in)
	}
	room := in.Room.ID
	if !w.reachable(room) || w.reachable("stranger") {
		t.Error("只能回复说过话的人")
	}
	if id, err := w.send(ctx, outgoing{ChatOutgoing: protocol.ChatOutgoing{RoomID: room, Text: "吃面"}}); err != nil || id != "99" {
		t.Fatal(id, err)
	}
	if m := next(t, sent); m["context_token"] != "ctx" || m["to_user_id"] != room {
		t.Errorf("回复要带上凭据：%+v", m)
	}
	if _, err := w.send(ctx, outgoing{ChatOutgoing: protocol.ChatOutgoing{RoomID: room, Sticker: "data:image/gif;base64," + pixel}}); err != nil {
		t.Fatal(err)
	}
	media := next(t, sent)["item_list"].([]any)[0].(map[string]any)["image_item"].(map[string]any)["media"].(map[string]any)
	encoded, _ := base64.StdEncoding.DecodeString(media["aes_key"].(string))
	raw, _ := hex.DecodeString(string(encoded))
	if plain, err := openECB(raw, uploaded); err != nil || string(plain) != string(image) || media["encrypt_query_param"] != "down" {
		t.Error("对方无法解开图片", err)
	}

	// 重启后从保存的位置继续，仍能回复之前的人。
	updates <- `{"get_updates_buf":"c2%.0s","errcode":-14}`
	if _, ok := errors.AsType[permanentError](next(t, stopped)); !ok {
		t.Error("授权失效时应提示重新扫码")
	}
	w = newWeixin(map[string]string{"token": "tok", "base_url": server.URL}, "")
	go func() { stopped <- w.run(ctx, box.host()) }()
	updates <- `{"get_updates_buf":"c3","msgs":[{"message_id":3,"from_user_id":"x@im.wechat","message_type":1,"item_list":[{"type":1,"text_item":{"text":"%s"}}]}]}`
	if in := next(t, box.messages); in.Message.Text != "c1" {
		t.Errorf("应从 c1 继续，实际 %q", in.Message.Text)
	}
	if !w.reachable(room) {
		t.Error("重启后忘了怎样回复")
	}
}

func TestWeixinLogin(t *testing.T) {
	states := []string{`{"status":"wait"}`, `{"status":"scaned"}`, `{"status":"need_verifycode"}`, `{"status":"confirmed","bot_token":"tok","ilink_bot_id":"bot1","baseurl":"https://a.weixin.qq.com"}`}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /ilink/bot/get_bot_qrcode", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"qrcode":"q1","qrcode_img_content":"https://weixin.qq.com/x"}`)
	})
	codes := []string{}
	mux.HandleFunc("GET /ilink/bot/get_qrcode_status", func(w http.ResponseWriter, r *http.Request) {
		codes = append(codes, r.URL.Query().Get("verify_code"))
		_, _ = io.WriteString(w, states[0])
		states = states[1:]
	})
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	l, err := startWeixin(t.Context(), server.URL)
	if err != nil || l.Image != "https://weixin.qq.com/x" {
		t.Fatal(l, err)
	}
	for _, want := range []string{loginWaiting, loginScanned, loginCode, loginDone} {
		state, config, err := l.poll(t.Context(), map[string]string{loginDone: "42"}[want])
		if err != nil || state != want || (want == loginDone) != (config["token"] == "tok") {
			t.Fatalf("应为 %s：%s %v %v", want, state, config, err)
		}
	}
	if codes[3] != "42" {
		t.Errorf("没有提交数字：%v", codes)
	}
}
