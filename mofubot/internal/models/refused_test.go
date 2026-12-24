package models

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
)

// 列表里有、调用却返回 404 的模型不能添加，之后在列表里标出来。
func TestModelsTheServiceRefuses(t *testing.T) {
	closed := true
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/models") {
			_, _ = w.Write([]byte(`{"data":[{"id":"old"},{"id":"new"}]}`))
			return
		}
		var in struct{ Model string }
		_ = json.NewDecoder(r.Body).Decode(&in)
		if in.Model == "old" && closed {
			http.Error(w, `{"error":{"message":"no longer available to new users"}}`, http.StatusNotFound)
			return
		}
		if in.Model == "busy" {
			http.Error(w, `{"error":{"message":"later"}}`, http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = w.Write([]byte("data: {\"choices\":[{\"delta\":{\"content\":\"你好\"}}]}\n\ndata: [DONE]\n\n"))
	}))
	t.Cleanup(service.Close)
	s := newService(t)
	p, err := s.SaveProvider(t.Context(), Provider{Kind: "openai", BaseURL: service.URL, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	refusals := func() string {
		t.Helper()
		list, err := s.Catalog(t.Context(), p.ID)
		if err != nil {
			t.Fatal(err)
		}
		out := ""
		for _, m := range list {
			out += m.ID + "=" + m.Refused + ";"
		}
		return out
	}
	_, err = s.SubmitModel(t.Context(), Model{ProviderID: p.ID, Model: "old"})
	if !errors.Is(err, ErrInvalid) || !strings.Contains(err.Error(), "old 用不了，服务商说：no longer available to new users") {
		t.Fatalf("应说明用不了：%v", err)
	}
	if got := refusals(); got != "old=no longer available to new users;new=;" {
		t.Errorf("列表应标出来：%s", got)
	}
	for _, name := range []string{"new", "busy"} {
		if _, err := s.SubmitModel(t.Context(), Model{ProviderID: p.ID, Model: name}); err != nil {
			t.Errorf("%s 应能添加：%v", name, err)
		}
	}
	closed = false
	if _, err := s.SubmitModel(t.Context(), Model{ProviderID: p.ID, Model: "old"}); err != nil {
		t.Error(err)
	}
	if got := refusals(); got != "old=;new=;" {
		t.Errorf("恢复后应清除：%s", got)
	}
}

func TestDetectSkipsModelsThatAreGone(t *testing.T) {
	day := func(months int) string { return time.Now().AddDate(0, months, 0).Format(time.DateOnly) }
	d := detector{list: []Listing{
		{ModelInfo: llm.ModelInfo{ID: "old", Use: llm.UseChat}, Refused: "用不了"},
		{ModelInfo: llm.ModelInfo{ID: "gone", Use: llm.UseChat}, Retired: day(0)},
		{ModelInfo: llm.ModelInfo{ID: "new", Use: llm.UseChat}, Retired: day(1)},
	}}
	if got := d.candidates(llm.UseChat); len(got) != 1 || got[0].Model != "new" {
		t.Errorf("自动选择应跳过用不了的：%+v", got)
	}
}

func TestRetirementDates(t *testing.T) {
	table := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"gemini/a":{"litellm_provider":"gemini","mode":"chat","deprecation_date":"2026-10-16"},
			"gemini/b":{"litellm_provider":"gemini","mode":"chat","deprecation_date":"soon"}}`))
	}))
	t.Cleanup(table.Close)
	got, err := loadPrices(t.Context(), table.URL)
	if err != nil {
		t.Fatal(err)
	}
	if got["gemini/a"].Retired != "2026-10-16" || got["gemini/b"].Retired != "" {
		t.Errorf("下线日期不对：%+v", got)
	}
}
