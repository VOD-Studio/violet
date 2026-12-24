package app

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/cover"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/songbook"
)

// studio 是翻唱服务。hold 不为空时做到一半停下，直到对方断开。
type studio struct {
	mu    sync.Mutex
	asked []string
	fails string
	hold  chan struct{}
}

func (s *studio) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		_, _ = w.Write([]byte(`{"data":[{"id":"acme-svc"}]}`))
		return
	}
	file, _, _ := r.FormFile("song")
	song, _ := io.ReadAll(file)
	s.mu.Lock()
	s.asked = append(s.asked, fmt.Sprintf("%s|%s|%s", song, r.FormValue("start"), r.FormValue("seconds")))
	n, fails, hold := len(s.asked), s.fails, s.hold
	s.mu.Unlock()
	if fails != "" {
		_ = json.NewEncoder(w).Encode(map[string]any{"error": map[string]string{"message": fails}})
		return
	}
	_, _ = w.Write([]byte(`{"stage":"convert","progress":0.5}` + "\n"))
	if hold != nil {
		w.(http.Flusher).Flush()
		close(hold)
		<-r.Context().Done()
		return
	}
	_ = json.NewEncoder(w).Encode(map[string]string{"audio": base64.StdEncoding.EncodeToString(fmt.Appendf(nil, "ID3\x04翻唱 %d：%s", n, song))})
}

func (s *studio) set(change func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	change()
}

func (r *chatRoom) withStudio() *studio {
	r.t.Helper()
	r.site.Hello.Voice = true
	s := &studio{}
	service := r.app.Assistant.Models
	for task, v := range map[string]struct {
		kind    string
		model   string
		handler http.Handler
	}{models.TaskCover: {"cover", "acme-svc", s}, models.TaskSpeech: {"breeze", "acme-tts", &speaker{}}} {
		server := httptest.NewServer(v.handler)
		r.t.Cleanup(server.Close)
		p, err := service.SaveProvider(r.t.Context(), models.Provider{Kind: v.kind, BaseURL: server.URL, APIKey: "key", Enabled: true})
		if err != nil {
			r.t.Fatal(err)
		}
		m, err := service.SaveModel(r.t.Context(), models.Model{ProviderID: p.ID, Model: v.model})
		if err != nil {
			r.t.Fatal(err)
		}
		if err := service.SetRoute(r.t.Context(), task, []string{m.ID}); err != nil {
			r.t.Fatal(err)
		}
	}
	return s
}

type coverList struct {
	Covers  []cover.Job
	Trouble string
}

func TestAdminMakesCovers(t *testing.T) {
	r := newChatRoom(t)
	covers := func() (v coverList) {
		t.Helper()
		if code := r.admin("GET", "covers", nil, &v); code != http.StatusOK {
			t.Fatal(code)
		}
		return v
	}
	if v := covers(); !strings.Contains(v.Trouble, "翻唱服务") || r.admin("POST", "covers?name=a.mp3&persona=default", []byte("歌"), nil) != http.StatusBadRequest {
		t.Fatalf("没有翻唱服务时应说明：%+v", v)
	}
	s := r.withStudio()
	if v := covers(); v.Trouble != "" {
		t.Fatal(v.Trouble)
	}
	for _, query := range []string{"name=a.mp3&persona=nobody", "name=a.mp3&persona=default&start=-3", "name=a.mp3&persona=default&seconds=NaN"} {
		if code := r.admin("POST", "covers?"+query, []byte("歌"), nil); code != http.StatusBadRequest {
			t.Errorf("%s：%d", query, code)
		}
	}
	add := func(query string) (v cover.Job) {
		t.Helper()
		if code := r.admin("POST", "covers?persona=default&"+query, []byte("原曲"), &v); code != http.StatusOK {
			t.Fatal(code)
		}
		return v
	}
	tick := func() {
		t.Helper()
		if err := r.app.Covers.Tick(t.Context()); err != nil {
			t.Fatal(err)
		}
	}

	if v := add("name=some%20-%20song.mp3&seconds=45"); v.Title != "song" || v.Version != "副歌" || v.State != cover.Waiting {
		t.Fatalf("没有写歌名时按文件名填写：%+v", v)
	}
	tick()
	var songs struct{ Songs []songbook.Song }
	if r.admin("GET", "songs", nil, &songs); len(songs.Songs) != 1 || songs.Songs[0].Title != "song" || songs.Songs[0].Version != "副歌" || songs.Songs[0].Persona != "default" || !songs.Songs[0].Enabled || s.asked[0] != "原曲||45" || len(covers().Covers) != 0 {
		t.Fatalf("做好后应放进歌单：%+v %v", songs, s.asked)
	}
	r.quiet()

	// 没有做成时留着原因，可以重试。
	s.set(func() { s.fails = "没有听到足够的人声" })
	add("title=晴天&start=0")
	tick()
	failed := covers().Covers
	if len(failed) != 1 || failed[0].State != cover.Failed || !strings.Contains(failed[0].Error, "没有听到足够的人声") || s.asked[1] != "原曲|0|" {
		t.Fatalf("%+v %v", failed, s.asked)
	}
	s.set(func() { s.fails = "" })
	if code := r.admin("POST", "covers/"+failed[0].ID+"/retry", nil, nil); code != http.StatusOK {
		t.Fatal(code)
	}
	tick()
	if r.admin("GET", "songs", nil, &songs); len(songs.Songs) != 2 || songs.Songs[1].Title != "晴天" {
		t.Fatalf("%+v", songs)
	}

	// 正在做的可以取消。
	hold := make(chan struct{})
	s.set(func() { s.hold = hold })
	job := add("title=稻香")
	done := make(chan error)
	go func() { done <- r.app.Covers.Tick(t.Context()) }()
	<-hold
	r.eventually("看到进度", func() bool {
		v := covers().Covers
		return len(v) == 1 && v[0].State == cover.Working && v[0].Stage == "convert" && v[0].Progress == 0.5
	})
	if code := r.admin("DELETE", "covers/"+job.ID, nil, nil); code >= 300 {
		t.Fatal(code)
	}
	if err := <-done; err != nil || len(covers().Covers) != 0 {
		t.Fatalf("取消后应停下来：%v", err)
	}
}
