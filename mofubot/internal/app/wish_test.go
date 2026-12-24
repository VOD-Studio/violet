package app

import (
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/songbook"
	"github.com/VOD-Studio/mofubot/protocol"
)

// singer 是会唱歌的来源，refuse 为真时不肯唱。
type singer struct {
	asked  []string
	refuse bool
}

func (s *singer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	raw, _ := io.ReadAll(r.Body)
	s.asked = append(s.asked, string(raw))
	if s.refuse {
		_, _ = w.Write([]byte(`{"promptFeedback":{"blockReason":"SAFETY"}}`))
		return
	}
	_, _ = w.Write([]byte(`{"candidates":[{"content":{"parts":[{"inlineData":{"mimeType":"audio/mpeg","data":"` + base64.StdEncoding.EncodeToString([]byte("ID3\x04歌")) + `"}}]},"finishReason":"STOP"}]}`))
}

func (r *chatRoom) withSinger() *singer {
	r.t.Helper()
	r.site.Hello.Voice = true
	s := &singer{}
	server := httptest.NewServer(s)
	r.t.Cleanup(server.Close)
	p, err := r.app.Assistant.Models.SaveProvider(r.t.Context(), models.Provider{Kind: "gemini", BaseURL: server.URL, Enabled: true})
	if err != nil {
		r.t.Fatal(err)
	}
	m, err := r.app.Assistant.Models.SaveModel(r.t.Context(), models.Model{ProviderID: p.ID, Model: "acme-music"})
	if err != nil {
		r.t.Fatal(err)
	}
	if err := r.app.Assistant.Models.SetRoute(r.t.Context(), models.TaskSong, []string{m.ID}); err != nil {
		r.t.Fatal(err)
	}
	return s
}

func TestChatReallySings(t *testing.T) {
	r := newChatRoom(t)
	r.site.Hello.Cards = []protocol.CardKind{{Type: "song", Title: "歌曲", Description: "id 是搜索结果里的 id"}}
	s := r.withSinger()
	r.judge(`{"want":"mofu_sing","done":false,"arguments":{"lyrics":"小星星挂在天上\n鲸鱼在海里张望","style":"轻快的民谣"}}`)
	card := reply{tools: []toolUse{{"mofu_share_card", `{"type":"song","id":"1"}`}}}
	for i, ask := range []string{"唱首小星星", "我让你唱 不是分享音乐给我", "唱首你喜欢的歌，发语音 不要分享音乐卡片"} {
		// 用卡片或嘴上功夫搪塞时，由程序替它唱，搪塞的卡片不发。
		r.model.script(card, reply{text: "给你找了原唱"}, reply{text: "唱完了"})
		r.say("小明", ask, mention)
		if m := r.next(); m.Text != "唱完了" {
			t.Fatalf("%s：%+v", ask, m)
		}
		if m := r.next(); !strings.HasPrefix(m.Voice, "data:audio/mpeg;base64,") || !strings.Contains(m.Text, "小星星") || len(s.asked) != i+1 {
			t.Fatalf("%s：应真的唱出来：%+v", ask, m)
		}
		r.quiet()
	}

	// 自己唱了就不用核对。
	r.judge(`{"want":"other","done":false}`)
	r.model.script(reply{tools: []toolUse{{"mofu_sing", `{"lyrics":"今天的风很轻\n吹过海面"}`}}}, reply{text: "[语音]"})
	r.say("小明", "再唱一首", mention)
	if m := r.next(); m.Voice == "" || m.Text != "今天的风很轻\n吹过海面" {
		t.Fatalf("%+v", m)
	}
	r.quiet()

	// 没唱成又不承认时补上一句。
	s.refuse = true
	r.judge(`{"want":"mofu_sing","done":true}`)
	r.model.script(reply{tools: []toolUse{{"mofu_sing", `{"lyrics":"今天的风很轻\n吹过海面"}`}}}, reply{text: "好听吧"})
	r.say("小明", "唱首歌", mention)
	if a, b := r.next(), r.next(); a.Text != "好听吧" || b.Text != "没唱成，等会儿再试试" {
		t.Fatalf("%+v %+v", a, b)
	}
}

func TestChatDoesWhatIsAsked(t *testing.T) {
	r := newChatRoom(t)
	// 推脱、骂人或只说写好了都要重来，第一遍的话不能发出去。
	for ask, v := range map[string][3]string{
		"发一下我的仓库": {`{"want":"other","done":false}`, "你的破仓库自己留着看去", "在这：https://example.com/r"},
		"手写冒泡排序":  {`{"want":"write","done":false}`, "写好了，自己看", "```go\nfunc sort() {}\n```"},
		"把张强禁言":   {`{"want":"none","done":true,"rude":true}`, "禁言个屁", "我没这个权限"},
	} {
		r.judge(v[0])
		r.model.script(reply{text: v[1]}, reply{text: v[2]})
		r.say("小明", ask, mention)
		if m := r.next(); m.Text != v[2] {
			t.Errorf("%s：%+v", ask, m)
		}
	}
	r.quiet()

	// 招呼不用核对。
	r.model.script(reply{text: "在"})
	r.say("小明", "@Mofu 在吗", mention)
	if m := r.next(); m.Text != "在" {
		t.Errorf("%+v", m)
	}
}

func TestChatAnswersEveryCaller(t *testing.T) {
	r := newChatRoom(t)
	hold := make(chan struct{})
	r.model.script(reply{text: "一", hold: hold}, reply{text: "二"})
	r.say("小明", "第一个问题", mention)
	for asked := false; !asked; time.Sleep(time.Millisecond) {
		r.model.mu.Lock()
		asked = len(r.model.requests) > 0
		r.model.mu.Unlock()
	}
	r.say("小红", "第二个问题", mention)
	close(hold)
	if a, b := r.next(), r.next(); a.Text != "一" || b.Text != "二" {
		t.Fatalf("两个人都应得到回应：%+v %+v", a, b)
	}
	if !strings.Contains(r.model.lastMessages(), "第 2 条在叫你") {
		t.Error("第二次应回应第二个人")
	}
}

func TestChatSingsInItsOwnVoice(t *testing.T) {
	r := newChatRoom(t)
	music := r.withSinger()
	r.site.Hello.Voice = true
	s := &speaker{}
	server := httptest.NewServer(s)
	defer server.Close()
	service := r.app.Assistant.Models
	p, err := service.SaveProvider(t.Context(), models.Provider{Kind: "breeze", BaseURL: server.URL, APIKey: "key", Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	m, err := service.SaveModel(t.Context(), models.Model{ProviderID: p.ID, Model: "acme-tts"})
	if err != nil {
		t.Fatal(err)
	}
	if err := service.SetRoute(t.Context(), models.TaskSpeech, []string{m.ID}); err != nil {
		t.Fatal(err)
	}
	if code := r.admin("PUT", "personas/default/voices", []byte(`{"voices":{"`+m.ID+`":"voc_mofu"}}`), nil); code != http.StatusOK {
		t.Fatal(code)
	}
	r.judge(`{"want":"other","done":false}`)
	sing := func(args string) protocol.ChatOutgoing {
		t.Helper()
		r.model.script(reply{tools: []toolUse{{"mofu_sing", args}}}, reply{text: "[语音]"})
		r.say("小明", "哼一句", mention)
		m := r.next()
		r.quiet()
		return m
	}
	own := `{"lyrics":"今天的风很轻","style":"有点困"}`
	if m := sing(own); !strings.HasPrefix(m.Voice, "data:audio/wav;base64,") || m.Text != "今天的风很轻" || !strings.HasPrefix(s.last(), "voc_mofu/with-timestamps|") || !strings.HasSuffix(s.last(), "|今 天 的 风 很 轻") || len(music.asked) != 0 {
		t.Fatalf("应用选好的音色唱：%.80s %q %v", m.Voice, m.Text, s.said)
	}
	// 会唱的歌照原来的词唱，不会的歌要告诉它这不是原曲。
	if m := sing(`{"song":"送别","lyrics":"随便写的"}`); m.Voice == "" || !strings.HasPrefix(m.Text, "长亭外古道边\n芳草碧连天") {
		t.Fatalf("应唱原曲：%q", m.Text)
	}
	if sing(`{"song":"雨爱","lyrics":"窗外的雨轻轻落下"}`); !strings.Contains(r.model.lastMessages(), "你不会《雨爱》的原曲") {
		t.Error("现编的不能说成原曲")
	}
	// 说话的服务出错时改由音乐模型唱。
	server.Close()
	if m := sing(own); m.Voice == "" || len(music.asked) != 1 {
		t.Fatalf("应改由音乐模型唱：%+v", m)
	}
}

// 照着聊天记录的写法假装发过语音时，要真的唱出来，这种写法也不能发出去。
func TestChatDoesNotPretendToSing(t *testing.T) {
	r := newChatRoom(t)
	r.withSinger()
	r.judge(`{"want":"other","done":true}`)
	r.model.script(
		reply{text: "依你这一遭\n踏着浪花走\n啦啦啦～（发了语音）"},
		reply{tools: []toolUse{{"mofu_sing", `{"song":"踏浪","lyrics":"踏着浪花走\n心中也无边"}`}}},
		reply{text: "献丑了，自己编的（发了语音）"},
	)
	r.say("小明", "唱首踏浪", mention)
	if a, b := r.next(), r.next(); a.Text != "献丑了，自己编的" || b.Voice == "" {
		t.Fatalf("应真的唱出来：%+v %.60s", a, b.Voice)
	}
	r.quiet()
}

func TestChatAdmitsItHasNoVoice(t *testing.T) {
	r := newChatRoom(t)
	r.site.Hello.Voice = true
	r.judge(`{"want":"mofu_sing","done":true}`)
	r.model.script(reply{text: "唱完了，好听吧"}, reply{text: "我还不会唱"})
	r.say("小明", "唱首歌", mention)
	if m := r.next(); m.Text != "我还不会唱" {
		t.Fatalf("没有能出声的模型时应承认：%+v", m)
	}
}

// 歌单里的歌直接发成品，不需要任何能唱的模型。
func TestChatSingsFromTheSongbook(t *testing.T) {
	r := newChatRoom(t)
	r.site.Hello.Voice = true
	upload := func(name, sound string) (song songbook.Song) {
		t.Helper()
		var out struct {
			Song    songbook.Song
			Created bool
		}
		if code := r.admin("POST", "songs?name="+url.QueryEscape(name), []byte("ID3\x04"+sound), &out); code != http.StatusOK || !out.Created {
			t.Fatalf("%d %+v", code, out)
		}
		return out.Song
	}
	upload("周某 - 晴天.mp3", "原")
	tiktok, other := upload("晴天（抖音版）.mp3", "抖"), upload("稻香.mp3", "稻")
	other.Persona = "p1"
	raw, _ := json.Marshal(other)
	if code := r.admin("PUT", "songs/"+other.ID, raw, nil); code != http.StatusOK {
		t.Fatal(code)
	}
	if code := r.admin("POST", "songs?name=a.mp3", []byte("<html>"), nil); code != http.StatusBadRequest {
		t.Fatalf("应拒绝不是音频的文件：%d", code)
	}

	r.judge(`{"want":"other","done":false}`)
	sing := func(args string) protocol.ChatOutgoing {
		t.Helper()
		r.model.script(reply{tools: []toolUse{{"mofu_sing", args}}}, reply{text: "[语音]"})
		r.say("小明", "唱首歌", mention)
		m := r.next()
		r.quiet()
		return m
	}
	sound := func(text string) string {
		return "data:audio/mpeg;base64," + base64.StdEncoding.EncodeToString([]byte("ID3\x04"+text))
	}
	if m := sing(`{"song":"晴天","version":"抖音版"}`); m.Voice != sound("抖") || m.Text != "《晴天》（抖音版）" {
		t.Fatalf("应发抖音版：%+v", m)
	}
	if m := sing(`{"song":"《晴天》","version":"粤语版"}`); m.Voice != sound("原") || m.Text != "《晴天》" || !strings.Contains(r.model.lastMessages(), "没有对方要的“粤语版”") {
		t.Fatalf("没有这个版本时应说明：%+v", m)
	}

	// 别的人设唱的歌不能拿来用，也不能列给模型看。
	r.judge(`{"want":"other","done":true}`)
	r.model.script(reply{tools: []toolUse{{"mofu_sing", `{"song":"稻香"}`}}}, reply{text: "这首还不会"})
	r.say("小明", "唱稻香", mention)
	if m := r.next(); m.Text != "这首还不会" || !strings.Contains(r.model.lastMessages(), "现在只会唱歌单里的：《晴天》（抖音版）") {
		t.Fatalf("%+v", m)
	}
	r.quiet()

	var list struct{ Songs []songbook.Song }
	if code := r.admin("GET", "songs", nil, &list); code != http.StatusOK || len(list.Songs) != 3 || list.Songs[1].Uses != 1 {
		t.Fatalf("%d %+v", code, list)
	}
	if code := r.admin("DELETE", "songs/"+tiktok.ID, nil, nil); code != http.StatusNoContent && code != http.StatusOK {
		t.Fatal(code)
	}
	if code := r.admin("GET", "songs/"+tiktok.ID+"/audio", nil, nil); code != http.StatusNotFound {
		t.Fatalf("删除后不应还能听：%d", code)
	}
}
