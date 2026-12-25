package models

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
)

func TestSpeakTriesAgainWhenDropped(t *testing.T) {
	var asked atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if asked.Add(1) > 1 {
			_, _ = w.Write(llm.Silence(time.Second).Data)
			return
		}
		conn, _, err := http.NewResponseController(w).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		_ = conn.Close()
	}))
	defer server.Close()
	s := newService(t)
	p, err := s.SaveProvider(t.Context(), Provider{Kind: "breeze", BaseURL: server.URL, APIKey: "k", Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	m, err := s.SaveModel(t.Context(), Model{ProviderID: p.ID, Model: "tts", Extra: map[string]any{"voice": "v"}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Audition(t.Context(), m.ID, "你好", Timbre{}); err != nil {
		t.Fatalf("连接断开后应再试一次：%v", err)
	}
	if n := asked.Load(); n != 2 {
		t.Errorf("共请求 %d 次", n)
	}
}
