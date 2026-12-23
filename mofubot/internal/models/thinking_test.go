package models

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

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
