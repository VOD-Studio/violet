package models

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/llm"
)

func TestCoverServiceIsAddedOnceAndUsedOnlyForCovers(t *testing.T) {
	up, made := false, 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case !up:
			http.Error(w, "{}", http.StatusBadGateway)
		case r.URL.Path == "/v1/models":
			_, _ = w.Write([]byte(`{"data":[{"id":"acme-svc"},{"id":"other-svc"}]}`))
		default:
			made++
			http.Error(w, "{}", http.StatusInternalServerError)
		}
	}))
	t.Cleanup(server.Close)
	s, ctx, address := newService(t), t.Context(), server.URL+"/v1"
	if err := s.preset(ctx, "cover", address); err == nil {
		t.Fatal("连不上时应当稍后再试")
	}
	if list, err := s.Providers(ctx); err != nil || len(list) != 0 {
		t.Fatalf("连不上时不应添加：%v %v", list, err)
	}
	up = true
	if err := s.preset(ctx, "cover", address); err != nil {
		t.Fatal(err)
	}
	s.fill(ctx)
	routes, err := s.Routes(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(routes) != 1 || len(routes[TaskCover]) != 2 {
		t.Fatalf("翻唱服务只用来翻唱，几个引擎按顺序备用：%v", routes)
	}
	if reply, err := s.TestModel(ctx, routes[TaskCover][0]); err != nil || reply.Reply != "服务在运行，没有试唱" || made != 0 {
		t.Errorf("测试时不应真的翻唱：%q %v", reply, err)
	}
	if err := s.SetRoute(ctx, TaskSong, routes[TaskCover]); err == nil {
		t.Error("翻唱的引擎不会自己写歌")
	}

	list, err := s.Providers(ctx)
	if err != nil || len(list) != 1 {
		t.Fatalf("%v %v", list, err)
	}
	if err := s.DeleteProvider(ctx, list[0].ID); err != nil {
		t.Fatal(err)
	}
	if err := s.preset(ctx, "cover", address); err != nil {
		t.Fatal(err)
	}
	if list, err := s.Providers(ctx); err != nil || len(list) != 0 {
		t.Errorf("删掉以后不应再出现：%v %v", list, err)
	}
}

func TestMissingCoverServiceIsNotAProblem(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"data":[]}`))
	}))
	t.Cleanup(server.Close)
	s := newService(t)
	p, err := s.SaveProvider(t.Context(), Provider{Kind: "openai", BaseURL: server.URL, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	found, err := s.Detect(t.Context(), p.ID)
	if err != nil {
		t.Fatal(err)
	}
	if slices.Contains(found.Missing, "翻唱") || !slices.Contains(found.Missing, "唱歌") {
		t.Errorf("翻唱要另外运行服务，没有也不算缺：%v", found.Missing)
	}
	if _, err := s.Cover(t.Context(), Call{Task: TaskCover}, llm.Original{}, nil); err == nil {
		t.Error("没有翻唱服务时应当说明")
	}
}
