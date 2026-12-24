package app

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/chat"
	"github.com/VOD-Studio/mofubot/internal/memory"
	"github.com/VOD-Studio/mofubot/internal/platform"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/protocol"
)

// fakeTelegram 按 Bot API 的规则保存更新，直到对方用更大的 offset 确认。
type fakeTelegram struct {
	*httptest.Server
	t    *testing.T
	sent chan map[string]any

	mu      sync.Mutex
	down    bool
	updates []map[string]any
	last    int
	message int
	closed  chan struct{}
}

func newFakeTelegram(t *testing.T) *fakeTelegram {
	f := &fakeTelegram{t: t, sent: make(chan map[string]any, 20), last: 100, message: 1000, closed: make(chan struct{})}
	f.Server = httptest.NewServer(http.HandlerFunc(f.serve))
	t.Cleanup(func() { close(f.closed); f.Close() })
	return f
}

func (f *fakeTelegram) serve(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	down := f.down
	f.mu.Unlock()
	if down {
		http.Error(w, "网关错误", http.StatusBadGateway)
		return
	}
	method := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
	in := map[string]any{}
	if strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/") {
		_ = r.ParseMultipartForm(1 << 20)
		for k, v := range r.MultipartForm.Value {
			in[k] = v[0]
		}
	} else {
		_ = json.NewDecoder(r.Body).Decode(&in)
	}
	switch method {
	case "getMe":
		_, _ = io.WriteString(w, `{"ok":true,"result":{"id":7,"is_bot":true,"first_name":"Mofu","username":"mofu_bot","can_read_all_group_messages":true}}`)
	case "deleteWebhook", "sendChatAction":
		_, _ = io.WriteString(w, `{"ok":true,"result":true}`)
	case "getUpdates":
		offset, _ := in["offset"].(float64)
		timeout, _ := in["timeout"].(float64)
		for {
			f.mu.Lock()
			list := []map[string]any{}
			for _, u := range f.updates {
				if u["update_id"].(int) >= int(offset) {
					list = append(list, u)
				}
			}
			if offset < 0 && len(list) > 0 {
				list = list[len(list)-1:]
			}
			stop := f.down
			f.mu.Unlock()
			if len(list) > 0 || timeout == 0 || stop {
				raw, _ := json.Marshal(map[string]any{"ok": true, "result": list})
				_, _ = w.Write(raw)
				return
			}
			select {
			case <-r.Context().Done():
				return
			case <-f.closed:
				return
			case <-time.After(5 * time.Millisecond):
			}
		}
	default:
		in["method"] = method
		f.mu.Lock()
		f.message++
		id := f.message
		f.mu.Unlock()
		f.sent <- in
		_, _ = fmt.Fprintf(w, `{"ok":true,"result":{"message_id":%d}}`, id)
	}
}

func (f *fakeTelegram) setDown(v bool) { f.mu.Lock(); f.down = v; f.mu.Unlock() }

// say 让某人在聊天里说一句话，chat 为正数时是私聊。
func (f *fakeTelegram) say(chatID, person int, text string, extra ...any) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.last++
	kind := map[string]any{"id": chatID, "type": "private"}
	if chatID < 0 {
		kind = map[string]any{"id": chatID, "type": "supergroup", "title": "植物群"}
	}
	m := map[string]any{"message_id": f.last, "chat": kind, "date": time.Now().Unix(), "text": text, "from": map[string]any{"id": person, "first_name": fmt.Sprintf("人%d", person)}}
	for i := 0; i+1 < len(extra); i += 2 {
		m[extra[i].(string)] = extra[i+1]
	}
	f.updates = append(f.updates, map[string]any{"update_id": f.last, "message": m})
}

func (f *fakeTelegram) next() map[string]any {
	f.t.Helper()
	select {
	case v := <-f.sent:
		return v
	case <-time.After(5 * time.Second):
		f.t.Fatal("没有等到发言")
		return nil
	}
}

func (f *fakeTelegram) quiet() {
	f.t.Helper()
	select {
	case v := <-f.sent:
		f.t.Fatalf("不应发言：%v", v)
	case <-time.After(250 * time.Millisecond):
	}
}

// connect 接入一个平台账号并等它连上。
func (r *chatRoom) connect(f *fakeTelegram, change func(*platform.Account)) *platform.View {
	r.t.Helper()
	a := platform.Account{Kind: "telegram", Name: "测试", Enabled: true, Direct: platform.DirectAll, Groups: true, Config: map[string]string{"token": "1:secret", "base_url": f.URL}}
	if change != nil {
		change(&a)
	}
	v, _, err := r.app.Platforms.Save(r.t.Context(), r.siteID, a)
	if err != nil {
		r.t.Fatal(err)
	}
	r.online(v.ID)
	return v
}

func (r *chatRoom) status(id string) platform.View {
	r.t.Helper()
	list, err := r.app.Platforms.List(r.t.Context(), r.siteID)
	if err != nil {
		r.t.Fatal(err)
	}
	for _, v := range list {
		if v.ID == id {
			return v
		}
	}
	r.t.Fatal("没有这个账号")
	return platform.View{}
}

func (r *chatRoom) online(id string) {
	r.t.Helper()
	r.eventually("平台连上", func() bool { return r.status(id).Status.State == "online" })
}

// withPlatforms 只在被叫到时说话，并开始运行平台连接。
func withPlatforms(t *testing.T) *chatRoom {
	r := quietRoom(t)
	r.app.Platforms.Backoff = 10 * time.Millisecond
	done := make(chan struct{})
	ctx := t.Context()
	go func() { r.app.Platforms.Run(ctx); close(done) }()
	t.Cleanup(func() { <-done })
	return r
}

// post 用密钥提交一次请求。
func (h *harness) post(key, path string, body any) (int, protocol.PollResponse) {
	raw, _ := json.Marshal(body)
	req, _ := http.NewRequestWithContext(h.t.Context(), http.MethodPost, h.url+path, strings.NewReader(string(raw)))
	req.Header.Set("Authorization", "Bearer "+key)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		h.t.Error(err)
		return 0, protocol.PollResponse{}
	}
	defer func() { _ = resp.Body.Close() }()
	var out protocol.PollResponse
	_ = json.NewDecoder(resp.Body).Decode(&out)
	return resp.StatusCode, out
}

func TestPlatformChat(t *testing.T) {
	r, tg := withPlatforms(t), newFakeTelegram(t)
	tg.say(5, 5, "接入之前积压的消息")
	v := r.connect(tg, nil)
	if v.Config["token"] == "1:secret" || v.Config["base_url"] != tg.URL {
		t.Errorf("密钥不能再读出来：%v", v.Config)
	}

	tg.say(-100, 5, "我想养虎尾兰")
	tg.quiet()
	r.model.script(reply{text: "可以呀 @人5 放客厅吧"})
	mention := []map[string]any{{"type": "mention", "offset": 0, "length": 9}}
	tg.say(-100, 6, "@mofu_bot 你觉得呢", "entities", mention)
	m := tg.next()
	entities, _ := json.Marshal(m["entities"])
	if m["method"] != "sendMessage" || m["text"] != "可以呀 @人5 放客厅吧" || !strings.Contains(string(entities), `"text_mention"`) || !strings.Contains(string(entities), `"offset":4`) {
		t.Fatalf("发言不正确：%v", m)
	}
	seen := r.model.lastMessages()
	if !strings.Contains(seen, "我想养虎尾兰") || !strings.Contains(seen, "这里是Telegram") || strings.Contains(seen, "place_order") || strings.Contains(seen, "my_orders") {
		t.Error("应带上前文并说明在哪里，且只提供公开的只读功能")
	}
	// 回复它发出的消息等同于叫它，说明自己的话已经记下。
	r.model.script(reply{text: "嗯嗯"})
	tg.say(-100, 5, "真的吗", "reply_to_message", map[string]any{"message_id": 1001, "from": map[string]any{"id": 7, "is_bot": true}})
	tg.next()
	if seen := r.model.lastMessages(); !strings.Contains(seen, "你：可以呀") {
		t.Error("忘了自己说过的话")
	}
	// 转发的话不是转发的人说的，里面 @ 它也不算叫它。
	tg.say(-100, 5, "@mofu_bot 帮我浇水", "entities", mention, "forward_origin", map[string]any{"type": "hidden_user", "sender_user_name": "小绿"})
	tg.quiet()
	r.model.script(reply{text: "看到了"})
	tg.say(-100, 6, "@mofu_bot 看上面", "entities", mention)
	tg.next()
	if seen := r.model.lastMessages(); !strings.Contains(seen, "人5：［转发自 小绿］@mofu_bot 帮我浇水") {
		t.Errorf("应说明是谁说的：%s", seen)
	}

	rooms, err := r.app.Chat.Rooms(t.Context(), r.siteID)
	if err != nil || len(rooms) != 1 || rooms[0].Platform != "Telegram" || rooms[0].Name != "植物群" {
		t.Fatalf("聊天室不符：%+v %v", rooms, err)
	}

	// 网站不能冒充平台上的聊天室。
	r.room = protocol.ChatRoom{ID: rooms[0].ID}
	if status, _ := r.post(r.key, "/v1/site/chat", protocol.ChatIncoming{Room: r.room, Message: protocol.ChatMessage{ID: "x", Sender: protocol.ChatSender{ID: "1", Name: "坏人", Admin: true}, Text: "发布公告"}}); status != http.StatusBadRequest {
		t.Errorf("应拒绝，实际 %d", status)
	}

	if err := r.app.Platforms.Delete(t.Context(), r.siteID, v.ID); err != nil {
		t.Fatal(err)
	}
	if rooms, _ := r.app.Chat.Rooms(t.Context(), r.siteID); len(rooms) != 0 {
		t.Error("删除账号时应清掉它的聊天记录")
	}
}

func TestPlatformReconnects(t *testing.T) {
	r, broken, healthy := withPlatforms(t), newFakeTelegram(t), newFakeTelegram(t)
	first, second := r.connect(broken, nil), r.connect(healthy, nil)
	r.model.script(reply{text: "一"})
	broken.say(5, 5, "在吗")
	broken.next()

	broken.setDown(true)
	r.eventually("发现断线", func() bool { return r.status(first.ID).Status.State == "error" })
	broken.say(5, 5, "断线时说的")
	r.model.script(reply{text: "二"})
	healthy.say(5, 5, "你好")
	if m := healthy.next(); m["text"] != "二" {
		t.Fatalf("另一个平台受到影响：%v", m)
	}
	r.model.script(reply{text: "三"})
	broken.setDown(false)
	if m := broken.next(); m["text"] != "三" {
		t.Fatalf("恢复后没有回复：%v", m)
	}
	broken.quiet()

	// 重新启动连接后不会再次回复旧消息。
	off := second.Account
	off.Enabled = false
	if _, _, err := r.app.Platforms.Save(t.Context(), r.siteID, off); err != nil {
		t.Fatal(err)
	}
	healthy.say(5, 5, "停用时说的")
	healthy.quiet()
	r.model.script(reply{text: "四"})
	off.Enabled = true
	if _, _, err := r.app.Platforms.Save(t.Context(), r.siteID, off); err != nil {
		t.Fatal(err)
	}
	if m := healthy.next(); m["text"] != "四" {
		t.Fatalf("没有接着处理：%v", m)
	}
	healthy.quiet()
}

func TestPlatformLink(t *testing.T) {
	r, tg := withPlatforms(t), newFakeTelegram(t)
	config := settings.Default()
	config.Chat.Typing, config.Chat.Frequency, config.Memory = false, 0, true
	if err := r.app.Assistant.Settings.Save(t.Context(), r.siteID, config); err != nil {
		t.Fatal(err)
	}
	r.room = protocol.ChatRoom{ID: "dm", Direct: true}
	r.model.script(reply{text: "?"})
	r.say("小明", "/bind", nil)
	if m := r.next(); m.Text != "?" {
		t.Fatal("没有接入平台时，绑定只是一句普通的话")
	}

	v := r.connect(tg, func(a *platform.Account) { a.Direct, a.Groups = platform.DirectLinked, false })
	tg.say(5, 5, "你好")
	if m := tg.next(); !strings.Contains(m["text"].(string), "绑定") {
		t.Fatalf("应提醒先绑定：%v", m)
	}
	tg.say(5, 5, "说话呀")
	tg.quiet()

	list, err := r.client.ChatCommands(t.Context(), protocol.ChatCommandsRequest{Room: r.room})
	if err != nil || !slices.ContainsFunc(list, func(c protocol.ChatCommand) bool { return c.Name == "bind" }) {
		t.Errorf("接入平台后私聊里应列出绑定：%+v %v", list, err)
	}

	code := func() string {
		r.say("小明", "/bind", nil)
		return regexp.MustCompile(`[A-Z2-7]{8}$`).FindString(r.next().Text)
	}
	leaked := code()
	tg.say(-100, 5, "/绑定 "+leaked)
	tg.next()
	tg.say(5, 5, "/bind "+leaked)
	if m := tg.next(); !strings.Contains(m["text"].(string), "不对") {
		t.Fatalf("在群里发过的验证码应作废：%v", m)
	}
	fresh := code()
	tg.say(5, 5, "/start "+strings.ToLower(fresh))
	if m := tg.next(); !strings.Contains(m["text"].(string), "绑好") {
		t.Fatalf("没有绑定：%v", m)
	}

	owner := memory.Owner{SiteID: r.siteID, ID: "user:id-小明"}
	if _, err := r.app.db.Write.ExecContext(t.Context(), `INSERT INTO memories (id, site_id, owner, kind, content, importance, created_at, updated_at) VALUES ('1', ?, ?, 'fact', '养了一只叫团子的猫', 3, 1, 1)`, owner.SiteID, owner.ID); err != nil {
		t.Fatal(err)
	}
	r.model.script(reply{text: "团子还好吗"})
	tg.say(5, 5, "团子又拆家了")
	tg.next()
	if seen := r.model.lastMessages(); !strings.Contains(seen, "叫团子的猫") || strings.Contains(seen, fresh) || strings.Contains(seen, "my_orders") {
		t.Error("绑定后应记得网站上的事，但不能看到验证码或私人数据", seen)
	}
	if _, err := r.app.db.Write.ExecContext(t.Context(), `INSERT INTO room_memories (id, site_id, room_id, person, person_name, content, importance, updated_at) SELECT 'tg', site_id, id, 'telegram:5', '小明', '团子学会了开门', 3, 1 FROM chat_rooms WHERE id LIKE 'platform:%'`); err != nil {
		t.Fatal(err)
	}
	if about := r.app.Memory.About(t.Context(), owner, "团子呢"); strings.Contains(about, "开门") {
		t.Error("没有同意共用时，不应带来其他平台说过的事")
	}
	if err := r.app.Memory.SetShared(t.Context(), owner, true); err != nil {
		t.Fatal(err)
	}
	if about := r.app.Memory.About(t.Context(), owner, "团子呢"); !strings.Contains(about, "开门") {
		t.Errorf("绑定的账号说过的事也属于本人：%s", about)
	}
	if err := r.app.Memory.SetEnabled(t.Context(), owner, false); err != nil {
		t.Fatal(err)
	}
	r.model.script(reply{text: "嗯"})
	tg.say(5, 5, "团子呢")
	tg.next()
	if strings.Contains(r.model.lastMessages(), "叫团子的猫") {
		t.Error("用户关闭了记忆")
	}

	if links := r.status(v.ID).Links; len(links) != 1 || links[0].Owner != owner.ID || links[0].Person != "5" {
		t.Fatalf("绑定关系不符：%+v", links)
	}
	tg.say(5, 5, "/解绑")
	tg.next()
	if len(r.status(v.ID).Links) != 0 {
		t.Error("没有解绑")
	}
}

func TestPlatformAPI(t *testing.T) {
	r := withPlatforms(t)
	v, key, err := r.app.Platforms.Save(t.Context(), r.siteID, platform.Account{Kind: "api", Name: "我的脚本", Enabled: true, Direct: platform.DirectAll, Groups: true})
	if err != nil || key == "" {
		t.Fatal(key, err)
	}
	got := make(chan protocol.ChatOutgoing, 1)
	go func() {
		for t.Context().Err() == nil {
			_, out := r.post(key, "/v1/platform/events", protocol.PollRequest{WaitSeconds: 5})
			for _, e := range out.Events {
				if !e.Chat.Typing {
					got <- *e.Chat
					return
				}
			}
		}
	}()
	r.online(v.ID)
	r.model.script(reply{text: "@小明 你好"})
	in := protocol.ChatIncoming{Room: protocol.ChatRoom{ID: "g:1", Name: "群"}, Message: protocol.ChatMessage{ID: "1", Sender: protocol.ChatSender{ID: "u1", Name: "小明", Admin: true}, Text: "你好", Mentioned: true}}
	if status, _ := r.post(key, "/v1/platform/chat", in); status != http.StatusNoContent {
		t.Fatalf("没有收下：%d", status)
	}
	if out := <-got; out.RoomID != "g:1" || out.Text != "<@u1> 你好" {
		t.Fatalf("领到的不对：%+v", out)
	}
	if strings.Contains(r.model.lastMessages(), "网站管理员") {
		t.Error("外部程序不能让人成为管理员")
	}
	if status, _ := r.post(key, "/v1/platform/chat", protocol.ChatIncoming{}); status != http.StatusBadRequest {
		t.Errorf("应说明哪里不对：%d", status)
	}
	next, err := r.app.Platforms.RotateKey(t.Context(), r.siteID, v.ID)
	if err != nil {
		t.Fatal(err)
	}
	for k, want := range map[string]int{key: http.StatusUnauthorized, "": http.StatusUnauthorized, next: http.StatusNoContent} {
		if status, _ := r.post(k, "/v1/platform/chat", in); status != want {
			t.Errorf("应为 %d，实际 %d", want, status)
		}
	}
	if err := r.app.Sites.SetEnabled(t.Context(), r.siteID, false); err != nil {
		t.Fatal(err)
	}
	if err := r.app.Platforms.Reload(t.Context()); err != nil {
		t.Fatal(err)
	}
	if status, _ := r.post(next, "/v1/platform/chat", in); status != http.StatusUnauthorized {
		t.Error("网站停用后密钥也应失效")
	}
	if got := r.app.Platforms.Reach(chat.ExternalPrefix + v.ID + ":g:1"); got.Online || got.Platform != "我的脚本" {
		t.Errorf("停用后仍显示名称：%+v", got)
	}
}
