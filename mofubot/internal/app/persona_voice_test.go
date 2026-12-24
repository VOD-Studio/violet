package app

import (
	"encoding/binary"
	"encoding/json"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/chat"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/persona"
)

// speaker 是一家只提供语音合成的服务，said 是每次合成使用的音色、语气和文字。
type speaker struct {
	said []string
	// gone 是已经下架的音色。
	gone string
	// popular 是公共音色，留空时只有一个看不出特征的。
	popular string
}

func (s *speaker) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch path := r.URL.Path; {
	case path == "/models":
		_, _ = io.WriteString(w, `[{"model_id":"acme-tts","name":"Acme"}]`)
	case path == "/voices" && r.URL.Query().Get("voice_type") == "personal":
		_, _ = io.WriteString(w, `{"voices":[{"voice_id":"voc_mine","name":"我的"}]}`)
	case path == "/voices" && s.popular != "":
		_, _ = io.WriteString(w, `{"voices":[`+s.popular+`]}`)
	case path == "/voices":
		_, _ = io.WriteString(w, `{"voices":[{"voice_id":"voc_popular","name":"常用"}]}`)
	default:
		var body struct{ Text, Instructions string }
		_ = json.NewDecoder(r.Body).Decode(&body)
		if s.gone != "" && strings.HasSuffix(path, s.gone) {
			http.Error(w, `{"message":"Voice not found"}`, http.StatusNotFound)
			return
		}
		s.said = append(s.said, strings.Join([]string{strings.TrimPrefix(path, "/text-to-speech/"), body.Instructions, body.Text}, "|"))
		if strings.HasSuffix(path, "/with-timestamps") {
			s.recite(w, body.Text)
			return
		}
		_, _ = io.WriteString(w, "ID3 mp3")
	}
}

// recite 假装逐字念出歌词，每个字是半秒的嗡鸣。
func (s *speaker) recite(w io.Writer, text string) {
	type word struct {
		Word  string  `json:"word"`
		Start float64 `json:"start"`
		End   float64 `json:"end"`
	}
	fields := strings.Fields(text)
	words := make([]word, 0, len(fields))
	var pcm []byte
	for i, v := range fields {
		words = append(words, word{v, float64(i) / 2, float64(i+1) / 2})
		for n := range 12000 {
			sample := 0.0
			for k := range 8 {
				sample += math.Sin(2*math.Pi*220*float64((k+1)*n)/24000) / float64(k+1)
			}
			pcm = binary.LittleEndian.AppendUint16(pcm, uint16(int16(8000*sample*math.Sin(math.Pi*float64(n)/12000))))
		}
	}
	_ = json.NewEncoder(w).Encode(map[string]any{"audio_base64": pcm, "word_timestamps": words})
}

func (s *speaker) last() string { return s.said[len(s.said)-1] }

func (h *harness) library() (out persona.Library) {
	h.t.Helper()
	if code := h.admin("GET", "personas", nil, &out); code != http.StatusOK {
		h.t.Fatal(code)
	}
	return out
}

func TestPersonaVoices(t *testing.T) {
	r := newChatRoom(t)
	r.site.Hello.Voice = true
	s := &speaker{}
	server := httptest.NewServer(s)
	defer server.Close()
	service := r.app.Assistant.Models
	provider, err := service.SaveProvider(t.Context(), models.Provider{Kind: "breeze", BaseURL: server.URL, APIKey: "key", Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	m, err := service.SaveModel(t.Context(), models.Model{ProviderID: provider.ID, Model: "acme-tts"})
	if err != nil {
		t.Fatal(err)
	}
	// 手动分配时试出来的音色也要存下来。
	if err := service.SetRoute(t.Context(), models.TaskSpeech, []string{m.ID}); err != nil {
		t.Fatal(err)
	}
	list, _ := service.Models(t.Context())
	if !slices.ContainsFunc(list, func(v models.Model) bool { return v.ID == m.ID && v.Extra["voice"] == "voc_mine" }) {
		t.Fatalf("应存下能用的音色：%+v", list)
	}
	var voices struct {
		Voices []struct{ ID, Group string } `json:"voices"`
	}
	if code := r.admin("GET", "models/"+m.ID+"/voices", nil, &voices); code != http.StatusOK || len(voices.Voices) != 2 || voices.Voices[0].ID != "voc_mine" {
		t.Fatalf("%d %+v", code, voices)
	}

	use := func(id string) {
		t.Helper()
		config, err := r.app.Assistant.Settings.Get(t.Context(), r.siteID)
		if err == nil {
			config.PersonaID = id
			err = r.app.Assistant.Settings.Save(t.Context(), r.siteID, config)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	say := func(want string) {
		t.Helper()
		r.model.script(reply{tools: []toolUse{{"mofu_say", `{"text":"晚安呀"}`}}})
		r.say("小明", "说声晚安", mention)
		if out := r.next(); out.Voice == "" || !strings.HasPrefix(s.last(), want+"|") || !strings.HasSuffix(s.last(), "|晚安呀") {
			t.Fatalf("应使用 %s：%s %+v", want, s.last(), out)
		}
		r.quiet()
	}
	put := func(id, body string) int { return r.admin("PUT", "personas/"+id+"/voices", []byte(body), nil) }

	use("preset:butler")
	say("voc_mine")
	if !strings.Contains(s.last(), "|年长的男声") {
		t.Fatalf("应带上声线描述：%s", s.last())
	}
	use("preset:whale")
	say("voc_u3nxkd5578wc")
	if code := put("preset:whale", `{"voices":{"`+m.ID+`":"voc_8yud7hz7c9q2","gone":"x"}}`); code != http.StatusOK {
		t.Fatal(code)
	}
	say("voc_8yud7hz7c9q2")
	if code := put("default", `{"voices":{"`+m.ID+`":"voc_mofu"}}`); code != http.StatusOK {
		t.Fatal(code)
	}
	use("")
	say("voc_mofu")
	// 选好的音色下架后换成模型自己的。
	s.gone = "voc_mofu"
	say("voc_mine")
	s.gone = ""
	if code := put("nobody", `{"voices":{}}`); code != http.StatusNotFound {
		t.Fatalf("不存在的人设不能指定音色：%d", code)
	}

	// 复制出来的人设带着选好的音色，保存时不带这一项则不修改。
	whale := r.library().Presets[1]
	if len(whale.VoiceIDs) != 1 || whale.VoiceIDs[m.ID] != "voc_8yud7hz7c9q2" {
		t.Fatalf("应列出选好的音色：%+v", whale.VoiceIDs)
	}
	whale.ID = ""
	saved, err := r.app.Assistant.Personas.Save(t.Context(), whale)
	if err != nil {
		t.Fatal(err)
	}
	saved.VoiceIDs = nil
	if saved, err = r.app.Assistant.Personas.Save(t.Context(), *saved); err != nil {
		t.Fatal(err)
	}
	if mine := r.library().Personas; len(mine) != 1 || mine[0].VoiceIDs[m.ID] != "voc_8yud7hz7c9q2" {
		t.Fatalf("应保留音色：%+v", mine)
	}

	// 试听和试聊用的都是还没有保存的内容。
	draft, _ := json.Marshal(map[string]any{"name": "", "greeting": "在呢", "voice": "小声一点", "voice_ids": map[string]string{m.ID: "voc_draft"}})
	var sound struct{ Voice string }
	if code := r.admin("POST", "auditions", []byte(`{"model":"`+m.ID+`","persona":`+string(draft)+`}`), &sound); code != http.StatusOK || !strings.HasPrefix(sound.Voice, "data:audio/mpeg;base64,") || s.last() != "voc_draft|小声一点|在呢" {
		t.Fatalf("%d %s %s", code, sound.Voice, s.last())
	}
	r.model.script(reply{tools: []toolUse{{"mofu_say", `{"text":"来啦"}`}}})
	var out chat.Rehearsal
	body := `{"site":"` + r.siteID + `","persona":{"name":"阿喵","identity":"你是猫娘","style":"毒舌","voice_ids":{"` + m.ID + `":"voc_draft"}},"messages":[{"text":"说句话"}]}`
	if code := r.admin("POST", "rehearsals", []byte(body), &out); code != http.StatusOK || out.Voice == "" || s.last() != "voc_draft||来啦" {
		t.Fatalf("%d %s", code, s.last())
	}
	if code := r.admin("POST", "auditions", []byte(`{"model":"`+m.ID+`","persona":{"voice":"`+strings.Repeat("长", 501)+`"}}`), nil); code != http.StatusBadRequest {
		t.Fatalf("过长的描述应拒绝：%d", code)
	}

	// 删除模型或人设后不留下音色。
	if err := r.app.Assistant.Personas.Delete(t.Context(), saved.ID); err != nil {
		t.Fatal(err)
	}
	if err := service.DeleteModel(t.Context(), m.ID); err != nil {
		t.Fatal(err)
	}
	var left int
	if err := r.app.Assistant.DB.Read.QueryRowContext(t.Context(), `SELECT count(*) FROM persona_voices`).Scan(&left); err != nil || left != 0 {
		t.Fatalf("%d %v", left, err)
	}
}

// 没有选音色的人设自动用最像的，排行变了也不换。
func TestVoiceFollowsThePersona(t *testing.T) {
	r := newChatRoom(t)
	const (
		girl   = `{"voice_id":"voc_girl","name":"小雅","gender":"female","age":"young","tone":["bright"]}`
		sister = `{"voice_id":"voc_sister","name":"小琴","gender":"female","age":"young","tone":["bright","energetic"]}`
		old    = `{"voice_id":"voc_old","name":"老周","gender":"male","age":"old","tone":["steady"]}`
	)
	s := &speaker{popular: girl + "," + old}
	server := httptest.NewServer(s)
	defer server.Close()
	service := r.app.Assistant.Models
	provider, err := service.SaveProvider(t.Context(), models.Provider{Kind: "breeze", BaseURL: server.URL, APIKey: "key", Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	m, err := service.SaveModel(t.Context(), models.Model{ProviderID: provider.ID, Model: "acme-tts", Extra: map[string]any{"voice": "voc_mine"}})
	if err != nil {
		t.Fatal(err)
	}
	match := func(body string) string {
		t.Helper()
		var out struct{ Voice *struct{ ID string } }
		if code := r.admin("POST", "models/"+m.ID+"/voice-match", []byte(body), &out); code != http.StatusOK {
			t.Fatal(code)
		}
		if out.Voice == nil {
			return ""
		}
		return out.Voice.ID
	}
	audition := func(persona, want string) {
		t.Helper()
		if code := r.admin("POST", "auditions", []byte(`{"model":"`+m.ID+`","persona":`+persona+`}`), nil); code != http.StatusOK || !strings.HasPrefix(s.last(), want+"|") {
			t.Fatalf("应使用 %s：%d %s", want, code, s.last())
		}
	}
	const lively, butler, plain = `{"voice":"清亮的少女音，活泼"}`, `{"voice":"年长的男声，低沉平稳"}`, `{"name":"路人"}`
	if match(lively) != "voc_girl" || match(butler) != "voc_old" || match(plain) != "" {
		t.Fatal(match(lively), match(butler), match(plain))
	}
	if got := match(`{"voice":"少女音","voice_hints":[{"kind":"breeze","voice":"voc_hint"}]}`); got != "" {
		t.Fatalf("自带音色的人设不需要自动选：%s", got)
	}
	audition(lively, "voc_girl")
	audition(butler, "voc_old")
	audition(plain, "voc_mine")

	s.popular = sister + "," + girl
	if _, err := service.Voices(t.Context(), m.ID); err != nil {
		t.Fatal(err)
	}
	audition(lively, "voc_girl")
	audition(butler, "voc_old")
	if match(lively) != "voc_girl" || match(butler) != "voc_old" {
		t.Fatal("后台应显示实际会用的音色")
	}
	// 声音要求变了才重新选，换语言时全部重新选。
	audition(`{"voice":"清亮的少女音，活泼，咬字清楚"}`, "voc_sister")
	m.Extra = map[string]any{"voice": "voc_mine", "language_code": "ja"}
	if _, err := service.SaveModel(t.Context(), *m); err != nil {
		t.Fatal(err)
	}
	audition(lively, "voc_sister")
}
