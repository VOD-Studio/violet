package app

import (
	"bufio"
	"bytes"
	"cmp"
	"context"
	"crypto/ed25519"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/examples/plant-shop/shop"
	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/config"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/protocol"
	mofubot "github.com/VOD-Studio/mofubot/sdk/go"
)

const adminToken = "test-admin-token-0123456789"

// fakeModel 按 OpenAI 协议返回预先编排的回答，并记录收到的请求。
type fakeModel struct {
	mu       sync.Mutex
	replies  []reply
	requests []map[string]any
	// background 按系统提示中的关键词回答整理记忆等后台调用，不占用 replies。
	background map[string]string
	seen       map[string]string
	// during 在后台调用得到回答之前执行一次。
	during func()
}

func (m *fakeModel) answerInBackground(body map[string]any) (string, bool) {
	messages, _ := body["messages"].([]any)
	first, _ := messages[0].(map[string]any)
	system, _ := first["content"].(string)
	for _, marker := range []string{"长期记忆", "概括成给助手", "识别一张图片", "描述这些图片", "没有人点名叫你", "学习这个聊天室的说话习惯", "编写人设卡", "整理你对这个聊天室的记忆", "帮管理员改正", "替助手查资料", "有没有真的做到", "此刻的心情"} {
		if first["role"] == "system" && strings.Contains(system, marker) {
			raw, _ := json.Marshal(messages[1:])
			if m.seen == nil {
				m.seen = map[string]string{}
			}
			m.seen[marker] = string(raw)
			return cmp.Or(m.background[marker], "{}"), true
		}
	}
	return "", false
}

type reply struct {
	text   string
	think  string
	tools  []toolUse
	status int
	hold   chan struct{}
	// ponder 是开口前安静地想多久，reasoning 是只计入用量的思考。
	ponder    time.Duration
	reasoning int
}

type toolUse struct{ name, args string }

func (m *fakeModel) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.NotFound(w, r)
		return
	}
	var body map[string]any
	_ = json.NewDecoder(r.Body).Decode(&body)
	if r.URL.Path == "/embeddings" {
		embed(w, body)
		return
	}
	m.mu.Lock()
	next := reply{text: "没有更多编排"}
	var during func()
	if text, ok := m.answerInBackground(body); ok {
		next = reply{text: text}
		during, m.during = m.during, nil
	} else {
		m.requests = append(m.requests, body)
		if len(m.replies) > 0 {
			next, m.replies = m.replies[0], m.replies[1:]
		}
	}
	m.mu.Unlock()
	if during != nil {
		during()
	}
	if next.status != 0 {
		http.Error(w, `{"error":{"message":"上游内部细节"}}`, next.status)
		return
	}
	send := func(v string) { _, _ = fmt.Fprintf(w, "data: %s\n\n", v); w.(http.Flusher).Flush() }
	w.Header().Set("Content-Type", "text/event-stream")
	time.Sleep(next.ponder)
	if next.think != "" {
		thought, _ := json.Marshal(next.think)
		send(`{"choices":[{"delta":{"reasoning_content":` + string(thought) + `}}]}`)
	}
	text, _ := json.Marshal(next.text)
	send(`{"choices":[{"delta":{"content":` + string(text) + `}}]}`)
	if next.hold != nil {
		<-next.hold
	}
	finish := "stop"
	for i, t := range next.tools {
		args, _ := json.Marshal(t.args)
		send(fmt.Sprintf(`{"choices":[{"delta":{"tool_calls":[{"index":%d,"id":"c%d","function":{"name":%q,"arguments":%s}}]}}]}`, i, i, t.name, args))
		finish = "tool_calls"
	}
	send(`{"choices":[{"delta":{},"finish_reason":"` + finish + `"}],"usage":{"prompt_tokens":100,"completion_tokens":10,"completion_tokens_details":{"reasoning_tokens":` + strconv.Itoa(next.reasoning) + `}}}`)
	send("[DONE]")
}

// embed 把文字算成向量：提到猫狗的方向相同，其余与之垂直。
func embed(w http.ResponseWriter, body map[string]any) {
	inputs, _ := body["input"].([]any)
	list := make([]string, len(inputs))
	for i, v := range inputs {
		text, _ := v.(string)
		vector := "[0,1]"
		if strings.ContainsAny(text, "猫狗喵汪") {
			vector = "[1,0]"
		}
		list[i] = fmt.Sprintf(`{"index":%d,"embedding":%s}`, i, vector)
	}
	_, _ = fmt.Fprintf(w, `{"data":[%s]}`, strings.Join(list, ","))
}

func (m *fakeModel) script(replies ...reply) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.replies, m.requests = replies, nil
}

// lastMessages 返回最近一次请求的消息，便于断言模型看到了什么。
func (m *fakeModel) lastMessages() string {
	m.mu.Lock()
	defer m.mu.Unlock()
	raw, _ := json.Marshal(m.requests[len(m.requests)-1])
	return string(raw)
}

func (m *fakeModel) count() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.requests)
}

type harness struct {
	t        *testing.T
	chat     chan protocol.ChatOutgoing
	profiles chan protocol.Profile
	app      *App
	url      string
	siteID   string
	key      string
	shop     *shop.Shop
	client   *mofubot.Client
	model    *fakeModel
	modelID  string
	dataDir  string
}

func newHarness(t *testing.T, change ...func(*shop.Shop)) *harness {
	t.Helper()
	dataDir := t.TempDir()
	a, err := New(t.Context(), &config.Config{DataDir: dataDir, AdminToken: adminToken, SecretKey: make([]byte, 32)})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = a.Close(context.Background()) })
	server := httptest.NewServer(a.Handler)
	t.Cleanup(server.Close)
	created, key, err := a.Sites.Create(t.Context(), "plants")
	if err != nil {
		t.Fatal(err)
	}
	h := &harness{t: t, app: a, url: server.URL, siteID: created.ID, key: key, shop: shop.New("https://plants.example"), model: &fakeModel{}, dataDir: dataDir, chat: make(chan protocol.ChatOutgoing, 50)}
	h.profiles = make(chan protocol.Profile, 10)
	h.shop.OnProfile = func(_ context.Context, p protocol.Profile) error { h.profiles <- p; return nil }
	h.shop.OnChat = func(_ context.Context, m protocol.ChatOutgoing) error {
		if !m.Typing {
			h.chat <- m
		}
		return nil
	}
	for _, fn := range change {
		fn(h.shop)
	}
	_, private, _ := ed25519.GenerateKey(nil)
	if h.client, err = h.shop.Connect(server.URL, key, private); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { h.client.Run(ctx); close(done) }()
	t.Cleanup(func() { cancel(); <-done })
	h.eventually("网站上线并同步内容", func() bool {
		counts, _ := a.Sites.Counts(t.Context(), h.siteID)
		return a.Broker.Online(h.siteID) && counts.Documents == 3
	})
	config := settings.Default()
	config.Widget.Enabled = true
	if err := a.Assistant.Settings.Save(t.Context(), h.siteID, config); err != nil {
		t.Fatal(err)
	}
	h.modelID = h.addModel("主模型", h.model)
	if err := a.Assistant.Models.SetRoute(t.Context(), models.TaskChat, []string{h.modelID}); err != nil {
		t.Fatal(err)
	}
	return h
}

func (h *harness) addModel(name string, handler http.Handler) string {
	h.t.Helper()
	server := httptest.NewServer(handler)
	h.t.Cleanup(server.Close)
	p, err := h.app.Assistant.Models.SaveProvider(h.t.Context(), models.Provider{Kind: "openai", Name: name, BaseURL: server.URL, APIKey: "sk-test-secret", Enabled: true})
	if err != nil {
		h.t.Fatal(err)
	}
	m, err := h.app.Assistant.Models.SaveModel(h.t.Context(), models.Model{ProviderID: p.ID, Name: name, Model: "any"})
	if err != nil {
		h.t.Fatal(err)
	}
	return m.ID
}

func (h *harness) eventually(what string, ok func() bool) {
	h.t.Helper()
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(5 * time.Millisecond) {
		if ok() {
			return
		}
	}
	h.t.Fatalf("等待超时：%s", what)
}

// as 是以某个身份使用聊天窗口的人。
type as struct {
	*harness
	token string
	guest string
}

func (h *harness) user(name string) as {
	h.t.Helper()
	token, err := h.client.SignIdentity(protocol.Identity{Subject: name, Name: name}, time.Minute)
	if err != nil {
		h.t.Fatal(err)
	}
	return as{harness: h, token: token}
}

func (h *harness) guest(id string) as { return as{harness: h, guest: strings.Repeat(id, 32)[:32]} }

func (u as) request(method, path string, body any) *http.Response {
	u.t.Helper()
	raw, _ := json.Marshal(body)
	req, _ := http.NewRequestWithContext(u.t.Context(), method, u.url+"/v1/widget/"+u.siteID+path, bytes.NewReader(raw))
	req.Header.Set("Origin", "https://plants.example")
	if u.token != "" {
		req.Header.Set("Authorization", "Bearer "+u.token)
	} else {
		req.Header.Set("X-Mofubot-Guest", u.guest)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		u.t.Fatal(err)
	}
	u.t.Cleanup(func() { _ = resp.Body.Close() })
	return resp
}

// events 逐条读取 SSE，on 返回 false 时提前停止。
func events(t *testing.T, resp *http.Response, on func(assistant.Event) bool) []assistant.Event {
	t.Helper()
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(resp.Body)
		t.Fatalf("状态 %d：%s", resp.StatusCode, raw)
	}
	var out []assistant.Event
	scanner := bufio.NewScanner(resp.Body)
	for scanner.Scan() {
		data, ok := strings.CutPrefix(scanner.Text(), "data: ")
		if !ok {
			continue
		}
		var e assistant.Event
		if err := json.Unmarshal([]byte(data), &e); err != nil {
			t.Fatal(err)
		}
		out = append(out, e)
		if on != nil && !on(e) {
			break
		}
	}
	return out
}

func (u as) say(conversation, text string, on func(assistant.Event) bool) []assistant.Event {
	u.t.Helper()
	return events(u.t, u.request("POST", "/messages", map[string]string{"conversation_id": conversation, "text": text, "page_url": "https://plants.example/plants/snake?ref=1"}), on)
}

func last(t *testing.T, list []assistant.Event, kind string) assistant.Event {
	t.Helper()
	for i := len(list) - 1; i >= 0; i-- {
		if list[i].Type == kind {
			return list[i]
		}
	}
	t.Fatalf("没有收到 %s 事件：%+v", kind, list)
	return assistant.Event{}
}

func TestAnswersFromSiteContentWithSources(t *testing.T) {
	h := newHarness(t)
	h.model.script(
		reply{tools: []toolUse{{"mofu_search", `{"query":"耐旱的植物"}`}}},
		reply{text: "可以看看[虎尾兰](https://plants.example/plants/snake)，两到三周浇一次水。"},
	)
	list := h.guest("a").say("", "有什么耐旱的植物？", nil)
	done := last(t, list, assistant.EventDone)
	if len(done.Data.Sources) != 1 || done.Data.Sources[0].Title != "虎尾兰" {
		t.Fatalf("引用来源不正确：%+v", done.Data)
	}
	if seen := h.model.lastMessages(); !strings.Contains(seen, "耐阴耐旱") || !strings.Contains(seen, "正在看《虎尾兰》") {
		t.Fatalf("模型没有看到检索结果或当前页面：%s", seen)
	}
}

func TestFunctionsFollowTheCallersIdentity(t *testing.T) {
	h := newHarness(t)
	h.model.script(reply{tools: []toolUse{{"add_to_cart", `{"sku":"snake","quantity":2}`}}}, reply{text: "加好了"})
	list := h.user("alice").say("", "加两盆虎尾兰", nil)
	if got := last(t, list, assistant.EventStep).Step.Status; got != "ok" {
		t.Fatalf("登录用户应能加购，得到 %s", got)
	}

	// 访客看不到需要登录的功能，即使模型硬要调用也不会执行。
	h.model.script(reply{tools: []toolUse{{"add_to_cart", `{"sku":"snake","quantity":2}`}}}, reply{text: "需要登录"})
	h.guest("b").say("", "加两盆虎尾兰", nil)
	if seen := h.model.lastMessages(); !strings.Contains(seen, "工具 add_to_cart 不存在") || strings.Contains(seen, `"name":"my_orders"`) {
		t.Fatalf("访客不应接触需要登录的功能：%s", seen)
	}
}

func TestRevokedIdentityCannotReadConversations(t *testing.T) {
	h := newHarness(t)
	sign := func(tokenID string) as {
		token, err := h.client.SignIdentity(protocol.Identity{Subject: "alice", Name: "alice", TokenID: tokenID}, time.Minute)
		if err != nil {
			t.Fatal(err)
		}
		return as{harness: h, token: token}
	}
	phone, laptop := sign("phone"), sign("laptop")
	for range 2 {
		if err := h.client.RevokeIdentities(t.Context(), "phone", "unknown"); err != nil {
			t.Fatal(err)
		}
	}
	if got := phone.request("GET", "/conversations", nil).StatusCode; got != http.StatusUnauthorized {
		t.Fatalf("撤销后仍能读取对话：%d", got)
	}
	if got := laptop.request("GET", "/conversations", nil).StatusCode; got != http.StatusOK {
		t.Fatalf("其他设备不应受影响：%d", got)
	}
}

func TestConfirmationIsDecidedByTheUserOnTheSite(t *testing.T) {
	h := newHarness(t)
	order := reply{tools: []toolUse{{"place_order", `{"sku":"snake","quantity":1}`}}}
	alice := h.user("alice")

	decide := func(approve bool) string {
		h.model.script(order, reply{text: "好的"})
		conversation := ""
		alice.say("", "买一盆虎尾兰", func(e assistant.Event) bool {
			if e.Type == assistant.EventStart {
				conversation = e.ConversationID
			}
			if e.Type == assistant.EventConfirm {
				if len(h.shop.Orders("alice")) != 0 {
					t.Fatal("确认前不能下单")
				}
				if err := h.shop.Decide(t.Context(), "mallory", e.Confirmation.ID, true); err == nil {
					t.Fatal("其他人不能代为确认")
				}
				if err := h.shop.Decide(t.Context(), "alice", e.Confirmation.ID, approve); err != nil {
					t.Fatal(err)
				}
			}
			return true
		})
		return conversation
	}
	decide(false)
	if len(h.shop.Orders("alice")) != 0 || !strings.Contains(h.model.lastMessages(), "用户没有同意") {
		t.Fatal("拒绝后不能下单，且模型要知道用户拒绝了")
	}
	conversation := decide(true)
	if len(h.shop.Orders("alice")) != 1 {
		t.Fatal("同意后应下单一次")
	}
	h.model.script(reply{text: "买过了"})
	alice.say(conversation, "刚才买了吗？", nil)
	if !strings.Contains(h.model.lastMessages(), "下单：成功") {
		t.Fatal("后续对话应记得已经执行的操作")
	}
}

func TestPageFunctionRunsInTheWidget(t *testing.T) {
	h := newHarness(t)
	h.model.script(reply{tools: []toolUse{{"open_page", `{"path":"/plants/snake"}`}}}, reply{text: "打开了"})
	guest := h.guest("c")
	guest.say("", "打开虎尾兰页面", func(e assistant.Event) bool {
		if e.Type != assistant.EventPageCall {
			return true
		}
		result := protocol.CallResult{Status: protocol.ResultOK, Content: json.RawMessage(`"已打开"`)}
		if got := h.guest("d").request("POST", "/calls/"+e.Call.ID+"/result", result).StatusCode; got != http.StatusNotFound {
			t.Fatalf("其他访客不能回传结果，得到 %d", got)
		}
		if got := guest.request("POST", "/calls/"+e.Call.ID+"/result", result).StatusCode; got != http.StatusNoContent {
			t.Fatalf("回传结果失败：%d", got)
		}
		return true
	})
	if !strings.Contains(h.model.lastMessages(), "已打开") {
		t.Fatal("模型没有收到页面结果")
	}
}

func TestReconnectContinuesTheSameTurn(t *testing.T) {
	h := newHarness(t)
	hold := make(chan struct{})
	h.model.script(reply{text: "前半句", hold: hold, tools: []toolUse{{"list_stock", `{}`}}}, reply{text: "后半句"})
	guest := h.guest("e")
	first := guest.say("", "库存怎么样", func(e assistant.Event) bool { return e.Type != assistant.EventDelta })
	conversation := first[0].ConversationID
	if got := guest.request("POST", "/messages", map[string]string{"conversation_id": conversation, "text": "再问"}).StatusCode; got != http.StatusConflict {
		t.Fatalf("上一轮未结束时应拒绝，得到 %d", got)
	}
	if got := h.guest("f").request("GET", "/conversations/"+conversation+"/stream", nil).StatusCode; got != http.StatusNotFound {
		t.Fatalf("其他访客不能查看对话，得到 %d", got)
	}
	resumed := guest.request("GET", fmt.Sprintf("/conversations/%s/stream?from=%d", conversation, len(first)), nil)
	close(hold)
	if got := last(t, events(t, resumed, nil), assistant.EventDone).Text; got != "前半句\n\n后半句" {
		t.Fatalf("续传后的回答不完整：%q", got)
	}
}

func TestFallsBackAndHidesProviderErrors(t *testing.T) {
	h := newHarness(t)
	backup := &fakeModel{}
	if err := h.app.Assistant.Models.SetRoute(t.Context(), models.TaskChat, []string{h.modelID, h.addModel("备用", backup)}); err != nil {
		t.Fatal(err)
	}
	h.model.script(reply{status: 401}, reply{status: 401})
	backup.script(reply{text: "备用回答"}, reply{status: 400})
	guest := h.guest("a")
	if got := last(t, guest.say("", "在吗", nil), assistant.EventDone).Text; got != "备用回答" {
		t.Fatalf("应使用备用模型，得到 %q", got)
	}
	if got := last(t, guest.say("", "在吗", nil), assistant.EventError).Text; strings.Contains(got, "内部细节") {
		t.Fatalf("不能把供应商错误展示给访客：%q", got)
	}
	usage, failures, err := h.app.Assistant.Models.Usage(t.Context(), 1, 0)
	if err != nil || len(usage) != 2 {
		t.Fatalf("应按模型记录用量：%+v %v", usage, err)
	}
	if len(failures) != 2 || failures[0].Count+failures[1].Count != 3 || failures[0].Recovered || failures[1].Recovered {
		t.Fatalf("应列出失败原因：%+v", failures)
	}
}

func TestOnlyRegisteredOriginsAndSecretsStayHidden(t *testing.T) {
	h := newHarness(t)
	req, _ := http.NewRequestWithContext(t.Context(), "GET", h.url+"/v1/widget/"+h.siteID+"/config", nil)
	req.Header.Set("Origin", "https://evil.example")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusForbidden || resp.Header.Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("未登记的来源应被拒绝，得到 %d", resp.StatusCode)
	}
	providers, err := h.app.Assistant.Models.Providers(t.Context())
	raw, _ := json.Marshal(providers)
	if err != nil || strings.Contains(string(raw), "sk-test-secret") || !providers[0].HasKey {
		t.Fatalf("后台接口不能返回密钥：%s", raw)
	}
}

func TestGuestQuota(t *testing.T) {
	h := newHarness(t)
	v, _ := h.app.Assistant.Settings.Get(t.Context(), h.siteID)
	v.Limits.GuestMessages = 1
	if err := h.app.Assistant.Settings.Save(t.Context(), h.siteID, v); err != nil {
		t.Fatal(err)
	}
	h.guest("a").say("", "你好", nil)
	// 换一个访客编号也不能绕过限制。
	if got := h.guest("b").request("POST", "/messages", map[string]string{"text": "你好"}).StatusCode; got != http.StatusTooManyRequests {
		t.Fatalf("超过上限应返回 429，得到 %d", got)
	}
	if got := h.user("alice").request("POST", "/messages", map[string]string{"text": "你好"}).StatusCode; got != http.StatusOK {
		t.Fatalf("登录用户使用单独的上限，得到 %d", got)
	}
}
