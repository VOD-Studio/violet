package models

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/llm"
)

func TestSongModelsAreFoundInThePriceTable(t *testing.T) {
	table := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{
			"gemini/long":{"litellm_provider":"gemini","mode":"chat","input_cost_per_token":0,"output_cost_per_token":0,"output_cost_per_image":0.1,"supported_output_modalities":["audio","text"]},
			"gemini/short":{"litellm_provider":"gemini","mode":"chat","input_cost_per_token":0,"output_cost_per_token":0,"output_cost_per_image":0.04,"supported_output_modalities":["audio"]},
			"gemini/painter":{"litellm_provider":"gemini","mode":"image_generation","output_cost_per_image":0.04,"supported_output_modalities":["image"]}}`))
	}))
	t.Cleanup(table.Close)
	called := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/models" {
			called++
			http.Error(w, "{}", http.StatusInternalServerError)
			return
		}
		_, _ = w.Write([]byte(`{"models":[{"name":"models/long","supportedGenerationMethods":["generateContent"]},{"name":"models/short","supportedGenerationMethods":["generateContent"]}]}`))
	}))
	t.Cleanup(server.Close)
	s := newService(t)
	s.PriceTable = table.URL
	// 价目表不用于本机的服务，因此地址写官方的，请求转到测试服务。
	real := llm.KindOf("gemini")
	t.Cleanup(func() { llm.Register(real) })
	fake := real
	fake.New = func(cfg llm.ProviderConfig) (llm.Provider, error) {
		cfg.BaseURL = server.URL
		return real.New(cfg)
	}
	llm.Register(fake)
	p, err := s.SaveProvider(t.Context(), Provider{Kind: "gemini", Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Detect(t.Context(), p.ID); err != nil {
		t.Fatal(err)
	}
	routes, err := s.Routes(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if len(routes[TaskSong]) != 2 || len(routes[TaskChat]) != 0 || called != 0 {
		t.Fatalf("歌曲模型只能用来唱歌，也不能试唱：%v，调用 %d 次", routes, called)
	}
	first, err := s.model(t.Context(), routes[TaskSong][0])
	if err != nil {
		t.Fatal(err)
	}
	if got := first.cost(llm.Usage{Chars: 1}); first.Model != "short" || got != 0.28 {
		t.Errorf("应先用便宜的，一首 0.28 元：%s %v", first.Model, got)
	}
	if reply, err := s.TestModel(t.Context(), first.ID); err != nil || reply.Reply != "按首收费，没有试唱" || called != 0 {
		t.Errorf("测试时不应真的唱：%q %v", reply, err)
	}

	other, err := s.SaveProvider(t.Context(), Provider{Kind: "openai", BaseURL: server.URL, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	m, err := s.SaveModel(t.Context(), Model{ProviderID: other.ID, Model: "acme-music"})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.SetRoute(t.Context(), TaskSong, []string{m.ID}); err == nil {
		t.Error("不会唱歌的来源不能用来唱歌")
	}
}
