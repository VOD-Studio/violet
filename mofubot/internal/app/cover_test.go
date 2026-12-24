package app

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/examples/plant-shop/shop"
	"github.com/VOD-Studio/mofubot/internal/cover"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/songbook"
	"github.com/VOD-Studio/mofubot/protocol"
)

// coverStudio 是翻唱服务。hold 不为空时做到一半停下，直到对方断开。
type coverStudio struct {
	mu    sync.Mutex
	asked []string
	fails string
	hold  chan struct{}
}

func (s *coverStudio) ServeHTTP(w http.ResponseWriter, r *http.Request) {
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

func (s *coverStudio) set(change func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	change()
}

func (r *chatRoom) withStudio() *coverStudio {
	r.t.Helper()
	r.site.Hello.Voice = true
	s := &coverStudio{}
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
	if songs := r.songs(); len(songs) != 1 || songs[0].Title != "song" || songs[0].Version != "副歌" || songs[0].Persona != "default" || !songs[0].Enabled || s.asked[0] != "原曲||45" || len(covers().Covers) != 0 {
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
	if songs := r.songs(); len(songs) != 2 || songs[1].Title != "晴天" {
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

// 点的歌不在歌单里时向网站要原曲，录好后发到聊天室，下次直接发。
func TestChatRecordsRequestedSongs(t *testing.T) {
	asked := make(chan protocol.SongRequest, 10)
	r := newChatRoom(t, func(s *shop.Shop) {
		s.OnSong = func(_ context.Context, want protocol.SongRequest) (*protocol.SongResult, error) {
			asked <- want
			if want.Title != "雨天" {
				return nil, nil
			}
			return &protocol.SongResult{Title: "雨天 Rainy", Audio: "data:audio/mpeg;base64," + base64.StdEncoding.EncodeToString([]byte("雨天原曲"))}, nil
		}
	})
	if !r.site.Hello.Songs {
		t.Fatal("设置 OnSong 后应登记能提供原曲")
	}
	s := r.withStudio()
	config := settings.Default()
	config.Widget.Enabled, config.Chat.Typing, config.Limits.Songs = true, false, 1
	if err := r.app.Assistant.Settings.Save(t.Context(), r.siteID, config); err != nil {
		t.Fatal(err)
	}
	r.judge(`{"want":"other","done":true}`)
	order := func(args, answer string) string {
		t.Helper()
		r.model.script(reply{tools: []toolUse{{"mofu_sing", args}}}, reply{text: answer})
		id := r.say("小明", "唱首歌", mention)
		if m := r.next(); m.Text != answer || m.Voice != "" {
			t.Fatalf("%+v", m)
		}
		return id
	}
	id := order(`{"song":"雨天","artist":"某人"}`, "等我几分钟")
	if want := <-asked; want.Artist != "某人" || want.ID == "" || !strings.Contains(r.model.lastMessages(), "已经拿到《雨天 Rainy》（副歌）的原曲") {
		t.Fatalf("%+v", want)
	}
	// 还在排着的歌不会再要一次，同一个聊天室也只发一次。
	order(`{"song":"雨天"}`, "在录了")
	// 排着的也算今天的次数。
	order(`{"song":"雪天"}`, "明天再点吧")
	if len(asked) != 0 || !strings.Contains(r.model.lastMessages(), "今天唱歌的次数已经用完") {
		t.Fatal("次数用完时不应再向网站要")
	}
	if err := r.app.Covers.Tick(t.Context()); err != nil {
		t.Fatal(err)
	}
	voice := "data:audio/mpeg;base64," + base64.StdEncoding.EncodeToString([]byte("ID3\x04翻唱 1：雨天原曲"))
	if m := r.next(); m.Voice != voice || m.Text != "《雨天 Rainy》（副歌）" || m.ReplyTo != id || s.asked[0] != "雨天原曲||45" {
		t.Fatalf("录好后应引用点歌的消息发出来：%+v %v", m, s.asked)
	}
	r.quiet()

	// 录过的直接发，原来的叫法也认得。
	r.model.script(reply{tools: []toolUse{{"mofu_sing", `{"song":"雨天"}`}}}, reply{text: "[语音]"})
	r.say("小明", "再来一遍", mention)
	if m := r.next(); m.Voice != voice {
		t.Fatalf("%+v", m)
	}
	r.quiet()

	// 网站没有的歌如实说；没有做成时告诉等着的人。
	config.Limits.Songs = 0
	if err := r.app.Assistant.Settings.Save(t.Context(), r.siteID, config); err != nil {
		t.Fatal(err)
	}
	order(`{"song":"雪天"}`, "没找到")
	if <-asked; !strings.Contains(r.model.lastMessages(), "不会唱《雪天》的原曲") {
		t.Fatal(r.model.lastMessages())
	}
	if r.admin("DELETE", "songs/"+r.songs()[0].ID, nil, nil) >= 300 {
		t.Fatal("删除失败")
	}
	s.set(func() { s.fails = "没有听到足够的人声" })
	order(`{"song":"雨天"}`, "等我几分钟")
	if err := r.app.Covers.Tick(t.Context()); err != nil {
		t.Fatal(err)
	}
	if m := r.next(); m.Voice != "" || m.Text != "《雨天 Rainy》没录成，这次先欠着" {
		t.Fatalf("%+v", m)
	}
}

// 几个聊天室同时点歌时，同一首只做一次，次数也不会超。
func TestConcurrentSongOrders(t *testing.T) {
	var together sync.WaitGroup
	r := newChatRoom(t, func(s *shop.Shop) {
		s.OnSong = func(_ context.Context, want protocol.SongRequest) (*protocol.SongResult, error) {
			together.Done()
			together.Wait()
			return &protocol.SongResult{Title: want.Title, Audio: "data:audio/mpeg;base64," + base64.StdEncoding.EncodeToString([]byte("原曲"))}, nil
		}
	})
	r.withStudio()
	order := func(titles ...string) (full int) {
		t.Helper()
		together.Add(len(titles))
		results := make(chan error, len(titles))
		for i, title := range titles {
			go func() {
				_, err := r.app.Covers.Order(t.Context(), cover.Order{Title: title, Persona: persona.Default().ID, Limit: 1, Room: cover.Room{Site: r.siteID, Room: fmt.Sprintf("room-%d", i)}})
				results <- err
			}()
		}
		for range titles {
			if err := <-results; errors.Is(err, cover.ErrFull) {
				full++
			} else if err != nil {
				t.Fatal(err)
			}
		}
		return full
	}
	covers := func() []cover.Job {
		t.Helper()
		list, err := r.app.Covers.List(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		return list
	}
	if full := order("雨天", "雨天"); full != 0 || len(covers()) != 1 {
		t.Fatalf("同一首歌只应做一次：%d %+v", full, covers())
	}
	if err := r.app.Covers.Delete(t.Context(), covers()[0].ID); err != nil {
		t.Fatal(err)
	}
	if full := order("雪天", "晴天"); full != 1 || len(covers()) != 1 {
		t.Fatalf("只应做一首：%d %+v", full, covers())
	}
}

// 现编的歌由音乐模型谱曲，再换成人设的声音，不放进歌单；换不成时说明，没有翻唱服务时直接发。
func TestChatSingsOwnSongsInItsVoice(t *testing.T) {
	r := newChatRoom(t)
	music := r.withSinger()
	r.judge(`{"want":"other","done":true}`)
	sing := func(args, answer string) {
		t.Helper()
		r.model.script(reply{tools: []toolUse{{"mofu_sing", args}}}, reply{text: answer})
		r.say("小明", "唱首歌", mention)
	}
	const lyrics = `{"song":"雨爱","lyrics":"窗外的雨轻轻落下\n我在屋里听着它"}`
	sing(lyrics, "我自己编的")
	if a, b := r.next(), r.next(); a.Text != "我自己编的" || b.Voice == "" || !strings.Contains(r.model.lastMessages(), "你不会《雨爱》的原曲") {
		t.Fatalf("没有翻唱服务时应直接发：%+v %+v", a, b)
	}
	s := r.withStudio()
	sing(lyrics, "等我录一下")
	if m := r.next(); m.Text != "等我录一下" || m.Voice != "" || !strings.Contains(r.model.lastMessages(), "正在用你的声音录") {
		t.Fatalf("%+v", m)
	}
	r.quiet()
	if err := r.app.Covers.Tick(t.Context()); err != nil {
		t.Fatal(err)
	}
	if m := r.next(); m.Text != "窗外的雨轻轻落下\n我在屋里听着它" || m.Voice == "" || m.ReplyTo == "" || s.asked[0] != "ID3\x04歌|0|" {
		t.Fatalf("应发出换过声音的整首歌：%+v %q", m, s.asked)
	}
	if songs := r.songs(); len(songs) != 0 {
		t.Fatalf("现编的歌不进歌单：%+v", songs)
	}
	if n, err := r.app.Assistant.Models.SongsSince(t.Context(), r.siteID, time.Now().Add(-time.Hour)); err != nil || n != 2 || len(music.asked) != 2 {
		t.Fatalf("一首歌只算一次：%d %v", n, err)
	}
	s.set(func() { s.fails = "没有听到足够的人声" })
	sing(lyrics, "等我录一下")
	r.next()
	if err := r.app.Covers.Tick(t.Context()); err != nil {
		t.Fatal(err)
	}
	if m := r.next(); m.Voice != "" || m.Text != "刚才那首没录成，这次先欠着" {
		t.Fatalf("%+v", m)
	}
	if list, err := r.app.Covers.List(t.Context()); err != nil || len(list) != 0 {
		t.Fatalf("现编的歌不留着重试：%+v %v", list, err)
	}
}

func (h *harness) songs() []songbook.Song {
	h.t.Helper()
	var out struct{ Songs []songbook.Song }
	if code := h.admin("GET", "songs", nil, &out); code != http.StatusOK {
		h.t.Fatal(code)
	}
	return out.Songs
}
