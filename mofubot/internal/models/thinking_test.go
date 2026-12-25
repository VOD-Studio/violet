package models

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/secret"
	"github.com/VOD-Studio/mofubot/internal/store"
)

func TestThinkingIsCheckedWithTheServiceBeforeSaving(t *testing.T) {
	db, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	box, err := secret.NewBox(make([]byte, 32))
	if err != nil {
		t.Fatal(err)
	}
	last := ""
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		last = string(raw)
		switch {
		case strings.Contains(last, `"reasoning_effort":"max"`):
			w.WriteHeader(http.StatusBadRequest)
			_, _ = w.Write([]byte(`{"error":{"message":"unsupported effort"}}`))
		case strings.Contains(last, `"model":"stubborn"`):
			_, _ = w.Write([]byte("data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"想\"}}]}\n\ndata: [DONE]\n\n"))
		default:
			_, _ = w.Write([]byte("data: {\"choices\":[{\"delta\":{\"content\":\"好\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n"))
		}
	}))
	t.Cleanup(service.Close)
	s := NewService(db, box)
	p, err := s.SaveProvider(t.Context(), Provider{Kind: "openai", BaseURL: service.URL, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	m, err := s.SaveModel(t.Context(), Model{ProviderID: p.ID, Model: "plain"})
	if err != nil || last != "" {
		t.Fatalf("没有设置思考时不应请求服务商：%v %s", err, last)
	}
	m.Thinking = llm.ThinkingOff
	if _, err := s.SaveModel(t.Context(), *m); err != nil || !strings.Contains(last, `"reasoning_effort":"none"`) {
		t.Fatalf("关闭思考应先向服务商确认：%v %s", err, last)
	}
	if saved, err := s.model(t.Context(), m.ID); err != nil || saved.Thinking != llm.ThinkingOff {
		t.Fatalf("没有保存思考设置：%+v %v", saved, err)
	}
	last = ""
	m.Name = "改个名字"
	if _, err := s.SaveModel(t.Context(), *m); err != nil || last != "" {
		t.Fatalf("没有改动思考设置时不应再次请求：%v %s", err, last)
	}
	m.Thinking = llm.ThinkingMax
	if _, err := s.SaveModel(t.Context(), *m); !errors.Is(err, ErrInvalid) || !strings.Contains(err.Error(), "unsupported effort") {
		t.Fatalf("服务商不接受的设置不能保存：%v", err)
	}
	if _, err := s.SaveModel(t.Context(), Model{ProviderID: p.ID, Model: "stubborn", Thinking: llm.ThinkingOff}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("关不掉思考的模型应说明：%v", err)
	}
	if _, err := s.SaveModel(t.Context(), Model{ProviderID: p.ID, Model: "plain", Thinking: "很多"}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("不认识的设置不能保存：%v", err)
	}
}

func TestQuickCallsSkipThinkingUnlessTheModelRefuses(t *testing.T) {
	db, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	box, err := secret.NewBox(make([]byte, 32))
	if err != nil {
		t.Fatal(err)
	}
	var asked []string
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		body, kind := string(raw), "默认"
		if strings.Contains(body, `"reasoning_effort":"none"`) {
			kind = "不想"
		}
		asked = append(asked, kind)
		if kind == "不想" && strings.Contains(body, `"model":"stubborn"`) {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = w.Write([]byte(`{"error":{"message":"unsupported effort"}}`))
			return
		}
		_, _ = w.Write([]byte("data: {\"choices\":[{\"delta\":{\"content\":\"好\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n"))
	}))
	t.Cleanup(service.Close)
	s := NewService(db, box)
	p, err := s.SaveProvider(t.Context(), Provider{Kind: "openai", BaseURL: service.URL, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct{ model, want string }{{"plain", "不想 不想 默认"}, {"stubborn", "不想 默认 默认 默认"}} {
		m, err := s.SaveModel(t.Context(), Model{ProviderID: p.ID, Model: c.model})
		if err != nil {
			t.Fatal(err)
		}
		if err := s.SetRoute(t.Context(), TaskChat, []string{m.ID}); err != nil {
			t.Fatal(err)
		}
		asked = nil
		for _, quick := range []bool{true, true, false} {
			if _, err := s.Generate(t.Context(), Call{Task: TaskChat, Quick: quick}, llm.Request{Messages: []llm.Message{llm.UserText("在吗")}}, nil); err != nil {
				t.Fatal(err)
			}
		}
		if got := strings.Join(asked, " "); got != c.want {
			t.Errorf("%s：%s，应为 %s", c.model, got, c.want)
		}
	}
}

func TestEachModelOffersItsOwnThinkingLevels(t *testing.T) {
	last := ""
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			_, _ = w.Write([]byte(`{
				"openai/tall":{"litellm_provider":"openai","input_cost_per_token":1e-06,"supports_reasoning":true,"supports_none_reasoning_effort":true,"supports_xhigh_reasoning_effort":true},
				"openai/plain":{"litellm_provider":"openai","supports_reasoning":true},
				"openai/single":{"litellm_provider":"openai","reasoning_effort_levels":["high"],"supports_none_reasoning_effort":false},
				"gemini/leveled":{"litellm_provider":"gemini","supports_reasoning":true,"supports_minimal_reasoning_effort":true,"gemini_uses_thinking_level":true},
				"gemini/budgeted":{"litellm_provider":"gemini","supports_reasoning":true,"supports_minimal_reasoning_effort":true,"gemini_uses_thinking_level":false},
				"anthropic/restless":{"litellm_provider":"anthropic","supports_reasoning":true,"supports_max_reasoning_effort":true,"thinking_always_on":true},
				"other/dev/free":{"litellm_provider":"other","reasoning_effort_levels":["low","high","max"]}
			}`))
			return
		}
		raw, _ := io.ReadAll(r.Body)
		last = string(raw)
		_, _ = w.Write([]byte("data: {\"choices\":[{\"delta\":{\"content\":\"好\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n"))
	}))
	t.Cleanup(service.Close)
	s := newService(t)
	s.PriceTable = service.URL
	if err := s.awaitTable(t.Context(), time.Minute); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct{ kind, address, model, want string }{
		{"openai", "https://api.openai.com/v1", "tall", "off low medium high xhigh"},
		{"openai", "https://api.openai.com/v1", "plain", "low medium high"},
		{"openai", "https://api.openai.com/v1", "single", "high"},
		{"gemini", "", "leveled", "minimal low medium high"},
		{"gemini", "", "budgeted", "off minimal low medium high"},
		{"gemini", "", "unlisted", "off low medium high"},
		{"anthropic", "", "restless", "low medium high max"},
		{"openai", "https://api.deepseek.com/v1", "whatever", "off low high max"},
		{"openai", "https://llm.test/v1", "vendor/free", "off low high max"},
		{"openai", "https://llm.test/v1", "tall", "off low medium high xhigh"},
		{"openai", "https://llm.test/v1", "unheard", ""},
	} {
		if got := strings.Join(s.levels(Provider{Kind: c.kind, BaseURL: c.address}, c.model), " "); got != c.want {
			t.Errorf("%s 的 %s：得到 %q，应为 %q", c.address, c.model, got, c.want)
		}
	}

	// 以前保存的“最高”按模型真正的最高一档发送，关不掉思考的设置不受影响。
	p, err := s.SaveProvider(t.Context(), Provider{Kind: "openai", BaseURL: service.URL, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct{ model, level, want string }{{"tall", "max", "xhigh"}, {"tall", "off", "none"}, {"unheard", "max", "max"}} {
		m, err := s.SaveModel(t.Context(), Model{ProviderID: p.ID, Model: c.model, Thinking: c.level})
		if err != nil {
			t.Fatal(err)
		}
		if err := s.SetRoute(t.Context(), TaskChat, []string{m.ID}); err != nil {
			t.Fatal(err)
		}
		if _, err := s.Generate(t.Context(), Call{Task: TaskChat}, llm.Request{Messages: []llm.Message{llm.UserText("在吗")}}, nil); err != nil || !strings.Contains(last, `"reasoning_effort":"`+c.want+`"`) {
			t.Errorf("%s 设为 %s：%v %s", c.model, c.level, err, last)
		}
	}
}

func TestTheModelTestTellsWhetherThinkingIsVisible(t *testing.T) {
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		body := string(raw)
		if strings.Contains(body, `"toolless"`) && strings.Contains(body, `"tools"`) {
			w.WriteHeader(http.StatusUnprocessableEntity)
			_, _ = w.Write([]byte(`{"error":{"message":"tools are not supported"}}`))
			return
		}
		if strings.Contains(body, `"open"`) {
			_, _ = w.Write([]byte("data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"想\"}}]}\n\n"))
		}
		usage := ""
		if strings.Contains(body, `"closed"`) {
			usage = `,"usage":{"completion_tokens_details":{"reasoning_tokens":9}}`
		}
		_, _ = w.Write([]byte(`data: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}]` + usage + "}\n\ndata: [DONE]\n\n"))
	}))
	t.Cleanup(service.Close)
	s := newService(t)
	p, err := s.SaveProvider(t.Context(), Provider{Kind: "openai", BaseURL: service.URL, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct{ model, want string }{
		{"open", "shown"}, {"closed", "hidden"}, {"toolless", "none"},
	} {
		m, err := s.SaveModel(t.Context(), Model{ProviderID: p.ID, Model: c.model})
		if err != nil {
			t.Fatal(err)
		}
		if got, err := s.TestModel(t.Context(), m.ID); err != nil || got.Reply != "好" || got.Thinking != c.want {
			t.Errorf("%s：得到 %+v %v", c.model, got, err)
		}
	}
	if _, err := s.SaveModel(t.Context(), Model{ProviderID: p.ID, Model: "closed", Thinking: llm.ThinkingOff}); !errors.Is(err, ErrInvalid) {
		t.Errorf("只在用量里看得出想过时也要说明关不掉：%v", err)
	}
}
