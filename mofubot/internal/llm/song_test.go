package llm

import (
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGeminiSings(t *testing.T) {
	mp3 := base64.StdEncoding.EncodeToString([]byte("ID3\x04歌"))
	replies := map[string]string{
		"sung":    `{"candidates":[{"content":{"parts":[{"text":"[Verse] 晒太阳"},{"inlineData":{"mimeType":"audio/mpeg","data":"` + mp3 + `"}}]},"finishReason":"STOP"}]}`,
		"blocked": `{"promptFeedback":{"blockReason":"PROHIBITED_CONTENT"}}`,
		"copied":  `{"candidates":[{"content":{"parts":[]},"finishReason":"RECITATION"}]}`,
		"silent":  `{"candidates":[{"content":{"parts":[{"text":"没有声音"}]},"finishReason":"STOP"}]}`,
	}
	var asked string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		asked = string(raw)
		name := strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/models/"), ":generateContent")
		_, _ = w.Write([]byte(replies[name]))
	}))
	defer server.Close()
	p, err := NewProvider("gemini", ProviderConfig{BaseURL: server.URL})
	if err != nil {
		t.Fatal(err)
	}
	sing := func(model string) (*Sound, Usage, error) {
		return p.(Singer).Sing(t.Context(), model, Song{Lyrics: "鲸鱼晒太阳", Style: "轻快的民谣"})
	}
	sound, usage, err := sing("sung")
	if err != nil || sound.MIME != "audio/mpeg" || usage.Chars != 1 {
		t.Fatalf("%+v %+v %v", sound, usage, err)
	}
	if !strings.Contains(asked, `轻快的民谣`) || !strings.Contains(asked, "About 10 seconds") || !strings.Contains(asked, `Lyrics:\n[Verse]\n鲸鱼晒太阳`) {
		t.Errorf("请求不符：%s", asked)
	}
	for model, want := range map[string]string{"blocked": "PROHIBITED_CONTENT", "copied": "RECITATION", "silent": "没有返回语音"} {
		if _, usage, err := sing(model); err == nil || !strings.Contains(err.Error(), want) || usage.Chars != 0 {
			t.Errorf("%s：%+v %v", model, usage, err)
		}
	}
}

func TestBreezeRecitesWordByWord(t *testing.T) {
	var asked map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = map[string]any{}
		_ = json.NewDecoder(r.Body).Decode(&asked)
		if r.URL.Path != "/text-to-speech/voc_a/with-timestamps" || r.URL.Query().Get("output_format") != "pcm_24000" || asked["voice"] != nil {
			t.Errorf("应使用选好的音色：%s %v", r.URL, asked)
		}
		_, _ = w.Write([]byte(`{"audio_base64":"AEAAwA==","word_timestamps":[{"index":0,"word":"晚","start":0.1,"end":0.5}]}`))
	}))
	defer server.Close()
	p, err := NewProvider("breeze", ProviderConfig{BaseURL: server.URL})
	if err != nil {
		t.Fatal(err)
	}
	extra := map[string]any{"voice": "voc_a", "voice_settings": map[string]any{"speed": 1.2, "volume": 0.5}}
	for text, want := range map[string]string{"晚 风\nla la": "用唱歌的方式", "夜 の": "歌うように", "the wind": "Sing it word by word"} {
		var phrases [][]string
		for line := range strings.SplitSeq(text, "\n") {
			phrases = append(phrases, strings.Fields(line))
		}
		r, usage, err := p.(Vocalist).Recite(t.Context(), "acme-tts", phrases, extra)
		if err != nil || usage.Chars != billedChars(text) || len(r.PCM) != 2 || r.PCM[0] != 0.5 || r.PCM[1] != -0.5 || len(r.Words) != 1 || r.Words[0] != (Spoken{"晚", 0.1, 0.5}) {
			t.Fatalf("%s：%+v %+v %v", text, r, usage, err)
		}
		if how, _ := asked["instructions"].(string); asked["text"] != text || !strings.HasPrefix(how, want) {
			t.Errorf("%s：请求不符：%v", text, asked)
		}
		if got := asked["voice_settings"].(map[string]any); got["guidance_scale"] != 2.0 || got["volume"] != 0.5 || got["speed"] != nil {
			t.Errorf("应保留管理员的设置，快慢除外：%v", got)
		}
	}
	if len(extra["voice_settings"].(map[string]any)) != 2 {
		t.Error("不能改动传入的参数")
	}
}
