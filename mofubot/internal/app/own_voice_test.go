package app

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/models"
)

// studio 是一家能做音色的服务，音色只属于做出它的账号。
type studio struct {
	// accounts 是每个密钥属于哪个账号，voices 是各个账号里的音色和录音。
	accounts map[string]string
	voices   map[string]map[string]string
	drafts   map[string]string
	broke    map[string]bool
	full     map[string]bool
	cloned   int
	// said 是最后一次合成的账号和音色。
	said string
	url  string
}

func (s *studio) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
	if parts[0] == "samples" {
		if r.Header.Get("xi-api-key") != "" {
			http.Error(w, "不该带密钥", http.StatusBadRequest)
			return
		}
		_, _ = io.WriteString(w, "ID3 sample "+parts[1])
		return
	}
	account := s.accounts[r.Header.Get("xi-api-key")]
	mine := s.voices[account]
	fail := func(code int, why string) {
		w.WriteHeader(code)
		_, _ = fmt.Fprintf(w, `{"error":%q}`, why)
	}
	switch at := r.Method + " " + strings.Join(parts[:min(2, len(parts))], "/"); {
	case at == "GET voices" && r.URL.Query().Get("voice_type") == "default":
		_, _ = io.WriteString(w, `{"voices":[{"voice_id":"voc_popular","name":"常用"}]}`)
	case at == "GET voices":
		list := []map[string]string{}
		for id := range mine {
			list = append(list, map[string]string{"voice_id": id, "name": "音色" + id, "language_code": "zh"})
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"voices": list})
	case strings.HasPrefix(at, "GET voices/"):
		_, _ = fmt.Fprintf(w, `{"voice_id":%q,"preview_url":%q}`, parts[1], s.url+"/samples/"+parts[1])
	case strings.HasPrefix(at, "DELETE voices/"):
		delete(mine, parts[1])
	case at == "POST voice-previews/clone":
		if s.broke[account] {
			fail(http.StatusPaymentRequired, "Insufficient credits.")
			return
		}
		file, _, err := r.FormFile("files")
		if err != nil {
			fail(http.StatusBadRequest, err.Error())
			return
		}
		data, _ := io.ReadAll(file)
		s.cloned++
		id := fmt.Sprintf("gvi_%d", s.cloned)
		s.drafts[id] = string(data)
		_, _ = fmt.Fprintf(w, `{"generated_voice_id":%q,"usage":{"billable_units":20}}`, id)
	case at == "POST voice-previews/design":
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		s.drafts["gvi_a"], s.drafts["gvi_b"] = "ID3 甲", "ID3 乙"
		_, _ = io.WriteString(w, `{"previews":[{"generated_voice_id":"gvi_a"},{"generated_voice_id":"gvi_b"}],"text":"x"}`)
	case parts[0] == "voice-previews" && parts[2] == "stream":
		_, _ = io.WriteString(w, "ID3 "+s.drafts[parts[1]])
	case parts[0] == "voice-previews" && parts[2] == "save":
		if s.full[account] {
			fail(http.StatusForbidden, "Saved voice limit reached.")
			return
		}
		id := fmt.Sprintf("voc_%s%d", account, len(mine)+1)
		mine[id] = s.drafts[parts[1]]
		_, _ = fmt.Fprintf(w, `{"voice_id":%q}`, id)
	case parts[0] == "text-to-speech":
		if s.broke[account] {
			fail(http.StatusPaymentRequired, "Insufficient credits.")
			return
		}
		if _, ok := mine[parts[1]]; !ok && parts[1] != "voc_popular" {
			fail(http.StatusNotFound, "Voice not found")
			return
		}
		s.said = account + ":" + parts[1]
		_, _ = io.WriteString(w, "ID3 mp3")
	default:
		fail(http.StatusNotFound, at)
	}
}

func TestOwnVoicesFollowTheAccounts(t *testing.T) {
	h := newHarness(t)
	s := &studio{
		accounts: map[string]string{"key-a": "甲", "key-a2": "甲", "key-b": "乙"},
		voices:   map[string]map[string]string{"甲": {}, "乙": {"voc_old": ""}},
		drafts:   map[string]string{}, broke: map[string]bool{}, full: map[string]bool{},
	}
	server := httptest.NewServer(s)
	defer server.Close()
	s.url = server.URL
	service := h.app.Assistant.Models
	provider, err := service.SaveProvider(t.Context(), models.Provider{Kind: "breeze", BaseURL: server.URL, APIKey: "key-a", Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	m, err := service.SaveModel(t.Context(), models.Model{ProviderID: provider.ID, Model: "acme-tts", Extra: map[string]any{"voice": "voc_popular"}})
	if err != nil {
		t.Fatal(err)
	}
	audition := func(voice, want string) {
		t.Helper()
		s.said = ""
		body := `{"model":"` + m.ID + `","persona":{"greeting":"在呢","voice_ids":{"` + m.ID + `":"` + voice + `"}}}`
		if code := h.admin("POST", "auditions", []byte(body), nil); code != http.StatusOK && want != "" || s.said != want {
			t.Fatalf("应由 %q 说，实际 %q：%d", want, s.said, code)
		}
	}

	// 复刻：先试听候选，选中后保存。
	var sketched struct {
		Drafts []struct{ ID, Voice string } `json:"drafts"`
	}
	if code := h.admin("POST", "voices/clones?language=zh", []byte("不是录音"), nil); code != http.StatusBadRequest {
		t.Fatalf("不是录音的文件应拒绝：%d", code)
	}
	if code := h.admin("POST", "voices/clones?language=zh", []byte("ID3 me"), &sketched); code != http.StatusOK || len(sketched.Drafts) != 1 || !strings.HasPrefix(sketched.Drafts[0].Voice, "data:audio/mpeg;base64,") {
		t.Fatalf("%d %+v", code, sketched)
	}
	keep := `{"draft":"` + sketched.Drafts[0].ID + `","name":"我的声音","gender":"female"}`
	var mine models.OwnVoice
	if code := h.admin("POST", "voices", []byte(keep), &mine); code != http.StatusOK || mine.Name != "我的声音" || len(mine.Copies) != 1 || !mine.Copies[0].Ready {
		t.Fatalf("%d %+v", code, mine)
	}
	audition(mine.ID, "甲:voc_甲1")

	// 加上同一个账号的另一个密钥和一个新账号。前者直接沿用，后者在第一次说话时用录音重做。
	_, err = service.SaveProvider(t.Context(), models.Provider{ID: provider.ID, Kind: "breeze", BaseURL: server.URL, Enabled: true, AddKeys: "key-a2 key-b"})
	if err != nil {
		t.Fatal(err)
	}
	before := s.cloned
	if v, err := service.OwnVoices(t.Context()); err != nil || len(v[0].Copies) != 3 || v[0].Copies[1].Ready {
		t.Fatalf("%+v %v", v, err)
	} else if _, err := service.SyncVoice(t.Context(), mine.ID, v[0].Copies[1].Account); err != nil || s.cloned != before || len(s.voices["甲"]) != 1 {
		t.Fatalf("同一个账号不应再做一份：%v %d", err, s.cloned)
	}
	s.broke["甲"] = true
	audition(mine.ID, "乙:voc_乙2")
	if s.cloned != before+1 || s.voices["乙"]["voc_乙2"] != "ID3 me" {
		t.Fatalf("新账号应用原来的录音复刻：%d %+v", s.cloned, s.voices)
	}
	// 在对方那边被删掉后重新做。
	delete(s.voices["乙"], "voc_乙2")
	audition(mine.ID, "乙:voc_乙2")
	if s.cloned != before+2 {
		t.Fatalf("应只重做一次：%d", s.cloned)
	}

	// 只在一个账号里有的音色，由有它的账号说；收进来后别的账号也能用。
	s.broke["甲"] = false
	service.Reset()
	audition("voc_old", "乙:voc_old")
	var strays struct {
		Voices []struct{ ID string } `json:"voices"`
	}
	if code := h.admin("GET", "voices/strays", nil, &strays); code != http.StatusOK || len(strays.Voices) != 1 || strays.Voices[0].ID != "voc_old" {
		t.Fatalf("%d %+v", code, strays)
	}
	if code := h.admin("PUT", "personas/default/voices", []byte(`{"voices":{"`+m.ID+`":"voc_old"}}`), nil); code != http.StatusOK {
		t.Fatal(code)
	}
	var old models.OwnVoice
	if code := h.admin("POST", "voices/strays/voc_old", nil, &old); code != http.StatusOK {
		t.Fatal(code)
	}
	if got := h.library().Default.VoiceIDs[m.ID]; got != old.ID {
		t.Fatalf("选了它的人设应跟着换：%s", got)
	}
	audition(old.ID, "甲:voc_甲2")
	audition("voc_old", "甲:voc_甲2") // 原来的编号也认得
	if got := s.voices["甲"]["voc_甲2"]; got != "ID3 sample voc_old" {
		t.Fatalf("应使用试听录音：%s", got)
	}

	// 音色放满的账号换别的账号说，密钥不受影响。
	var designed struct {
		Drafts []struct{ ID string } `json:"drafts"`
	}
	if code := h.admin("POST", "voices/designs", []byte(`{"look":"清亮的少女音","line":"在呢"}`), &designed); code != http.StatusOK || len(designed.Drafts) != 2 {
		t.Fatalf("%d %+v", code, designed)
	}
	s.full["甲"] = true
	if code := h.admin("POST", "voices", []byte(`{"draft":"`+designed.Drafts[1].ID+`","name":"设计"}`), nil); code != http.StatusBadGateway {
		t.Fatalf("放不下时应说明：%d", code)
	}
	s.full["甲"] = false
	var third models.OwnVoice
	if code := h.admin("POST", "voices", []byte(`{"draft":"`+designed.Drafts[1].ID+`","name":"设计"}`), &third); code != http.StatusOK {
		t.Fatal(code)
	}
	delete(s.voices["甲"], "voc_甲3")
	s.full["甲"] = true
	audition(third.ID, "乙:voc_乙3")
	list, err := service.Providers(t.Context())
	if err != nil || list[0].Keys[0].Trouble != "" {
		t.Fatalf("密钥没有问题，不应停用：%+v %v", list, err)
	}

	var listed struct {
		Voices []struct{ ID, Group string } `json:"voices"`
	}
	if code := h.admin("GET", "models/"+m.ID+"/voices", nil, &listed); code != http.StatusOK || len(listed.Voices) != 4 || listed.Voices[0].ID != third.ID || listed.Voices[3].ID != "voc_popular" {
		t.Fatalf("自己做的只列一次，排在公共音色前面：%d %+v", code, listed)
	}

	// 删除时清掉做出来的，账号里原来就有的留着。
	for _, id := range []string{mine.ID, old.ID, third.ID} {
		if code := h.admin("DELETE", "voices/"+id, nil, nil); code != http.StatusNoContent {
			t.Fatal(code)
		}
	}
	if len(s.voices["甲"]) != 0 || len(s.voices["乙"]) != 1 || h.library().Default.VoiceIDs[m.ID] != "" {
		t.Fatalf("%+v", s.voices)
	}
	audition(mine.ID, "")
}
