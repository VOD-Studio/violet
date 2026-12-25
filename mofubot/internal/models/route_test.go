package models

import (
	"context"
	"encoding/json"
	"errors"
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

func newService(t *testing.T) *Service {
	t.Helper()
	db, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	box, err := secret.NewBox(make([]byte, 32))
	if err != nil {
		t.Fatal(err)
	}
	return NewService(db, box)
}

func TestRouteRejectsModelsThatCannotDoTheTask(t *testing.T) {
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Model string }
		_ = json.NewDecoder(r.Body).Decode(&in)
		switch in.Model {
		case "talker":
			http.Error(w, `{"error":{"message":"no embeddings"}}`, http.StatusNotFound)
		case "busy":
			http.Error(w, `{"error":{"message":"later"}}`, http.StatusServiceUnavailable)
		default:
			_, _ = w.Write([]byte(`{"data":[{"index":0,"embedding":[1,2]}]}`))
		}
	}))
	t.Cleanup(service.Close)
	s := newService(t)
	p, err := s.SaveProvider(t.Context(), Provider{Kind: "openai", BaseURL: service.URL, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]string{}
	for _, name := range []string{"talker", "busy", "vectors"} {
		m, err := s.SaveModel(t.Context(), Model{ProviderID: p.ID, Model: name})
		if err != nil {
			t.Fatal(err)
		}
		ids[name] = m.ID
	}
	if err := s.SetRoute(t.Context(), TaskEmbedding, []string{ids["vectors"], ids["busy"]}); err != nil {
		t.Fatalf("暂时的错误不应妨碍保存：%v", err)
	}
	err = s.SetRoute(t.Context(), TaskEmbedding, []string{ids["talker"], ids["vectors"]})
	if !errors.Is(err, ErrInvalid) || !strings.Contains(err.Error(), "talker 不能用于内容检索") {
		t.Fatalf("应说明模型不能胜任：%v", err)
	}
	if routes, err := s.Routes(t.Context()); err != nil || len(routes[TaskEmbedding]) != 2 {
		t.Fatalf("被拒绝时应保留原来的分配：%v %v", routes, err)
	}
	if reply, err := s.TestModel(t.Context(), ids["vectors"]); err != nil || reply.Reply != "内容检索没问题" {
		t.Fatalf("应按分配的任务检查：%q %v", reply, err)
	}
	// 以前保存的错误分配要能查出来，并且可以移除。
	if err := s.setRoute(t.Context(), TaskEmbedding, []string{ids["talker"]}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.TestModel(t.Context(), ids["talker"]); err == nil {
		t.Fatal("对话模型不能通过内容检索的检查")
	}
	if err := s.SetRoute(t.Context(), TaskEmbedding, nil); err != nil {
		t.Fatal(err)
	}

	// 真正使用时发现不能胜任就移除，不会每次都失败；成功过的只当作暂时的故障。
	embed := func(name string) []string {
		t.Helper()
		if err := s.setRoute(t.Context(), TaskEmbedding, []string{ids[name]}); err != nil {
			t.Fatal(err)
		}
		if _, _, err := s.Embed(t.Context(), "", []string{"你好"}); err == nil {
			t.Fatalf("%s 应该失败", name)
		}
		routes, err := s.Routes(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		return routes[TaskEmbedding]
	}
	if got := embed("busy"); len(got) != 1 {
		t.Error("暂时的错误不应移除模型")
	}
	if got := embed("talker"); len(got) != 0 {
		t.Error("不能胜任的模型应移除")
	}
	state := autoState{}
	if err := s.db.Setting(t.Context(), autoKey, &state); err != nil || state.Decided[TaskEmbedding] {
		t.Errorf("移除后应能重新自动选择：%+v %v", state, err)
	}
	s.record(Call{Task: TaskEmbedding}, Model{ID: ids["talker"]}, llm.Usage{}, time.Now(), nil)
	if got := embed("talker"); len(got) != 1 {
		t.Error("以前成功过的模型不应移除")
	}
}

func TestCatalogLearnsUsesFromThePublicTable(t *testing.T) {
	working := true
	table := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if !working {
			http.Error(w, "", http.StatusBadGateway)
			return
		}
		_, _ = w.Write([]byte(`{"gemini/fruit":{"litellm_provider":"gemini","mode":"image_generation","supports_vision":true,"input_cost_per_token":1e-6,"output_cost_per_token":2e-6},
			"gemini/film":{"litellm_provider":"gemini","mode":"video_generation"},"gemini/odd":{"litellm_provider":"gemini","mode":"responses"}}`))
	}))
	t.Cleanup(table.Close)
	uses := func(s *Service) map[string]Listing {
		t.Helper()
		// 价目表按官方地址识别厂商，这里直接替换成假的来源。
		p, err := s.SaveProvider(t.Context(), Provider{Kind: "gemini", BaseURL: "https://generativelanguage.googleapis.com/v1beta", Enabled: true})
		if err != nil {
			t.Fatal(err)
		}
		s.cache[p.ID] = &ring{clients: []llm.Provider{fakeList{}}, until: make([]time.Time, 1), trouble: make([]string, 1)}
		list, err := s.Catalog(t.Context(), p.ID)
		if err != nil {
			t.Fatal(err)
		}
		out := map[string]Listing{}
		for _, m := range list {
			out[m.ID] = m
		}
		return out
	}
	s := newService(t)
	s.PriceTable = table.URL
	got := uses(s)
	for id, want := range map[string]string{"fruit": llm.UseImage, "film": llm.UseOther, "odd": llm.UseChat, "unlisted": llm.UseChat} {
		if got[id].Use != want {
			t.Errorf("%s 的用途是 %s，应为 %s", id, got[id].Use, want)
		}
	}
	if !got["fruit"].Vision || got["unlisted"].Vision {
		t.Errorf("是否能看图不对：%+v", got)
	}
	if got["fruit"].PriceInput != 7 || got["fruit"].PriceOutput != 14 || got["unlisted"].PriceInput != 0 {
		t.Errorf("价格不对：%+v", got)
	}
	providers, err := s.Providers(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	saved, err := s.SaveModel(t.Context(), Model{ProviderID: providers[0].ID, Model: "fruit"})
	if err != nil {
		t.Fatal(err)
	}
	if !saved.PriceListed || saved.PriceOutput != 14 {
		t.Errorf("保存时没有填好价格：%+v", saved)
	}
	working = false
	s = newService(t)
	s.PriceTable = table.URL
	if got := uses(s); got["fruit"].Use != llm.UseChat {
		t.Errorf("读不到价目表时应按标识判断：%+v", got)
	}
}

type fakeList struct{}

func (fakeList) Generate(context.Context, llm.Request, func(llm.Delta)) (*llm.Response, error) {
	return nil, errUnfit
}

func (fakeList) List(context.Context) ([]llm.ModelInfo, error) {
	ids := []string{"fruit", "film", "odd", "unlisted"}
	out := make([]llm.ModelInfo, 0, len(ids))
	for _, id := range ids {
		out = append(out, llm.ModelInfo{ID: id, Use: llm.UseOf(id)})
	}
	return out, nil
}
