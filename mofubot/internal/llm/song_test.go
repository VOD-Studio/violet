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

func TestBreezeSingsInTheChosenVoice(t *testing.T) {
	var asked map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = map[string]any{}
		_ = json.NewDecoder(r.Body).Decode(&asked)
		if r.URL.Path != "/text-to-speech/voc_a" || asked["voice"] != nil {
			t.Errorf("应使用选好的音色：%s %v", r.URL.Path, asked)
		}
		_, _ = w.Write([]byte("ID3 mp3"))
	}))
	defer server.Close()
	p, err := NewProvider("breeze", ProviderConfig{BaseURL: server.URL})
	if err != nil {
		t.Fatal(err)
	}
	extra := map[string]any{"voice": "voc_a", "voice_settings": map[string]any{"speed": 1.2}}
	for lyrics, want := range map[string][2]string{
		"晚风吹过\nla la la":    {"[唱歌] ", "念白。曲风：轻快"},
		"夜の風が吹いて":           {"[歌う] ", "朗読にしない。曲調：轻快"},
		"the wind is quiet": {"(singing) ", "not as speech. Style: 轻快"},
	} {
		sound, usage, err := p.(Vocalist).SingAs(t.Context(), "acme-tts", Song{Lyrics: lyrics, Style: "轻快"}, extra)
		if err != nil || sound.MIME != "audio/mpeg" || usage.Chars != billedChars(want[0]+lyrics) {
			t.Fatalf("%s：%+v %+v %v", lyrics, sound, usage, err)
		}
		if how, _ := asked["instructions"].(string); asked["text"] != want[0]+lyrics || !strings.HasSuffix(how, want[1]) {
			t.Errorf("%s：请求不符：%v", lyrics, asked)
		}
		if got := asked["voice_settings"].(map[string]any); got["guidance_scale"] != 3.0 || got["speed"] != 1.2 {
			t.Errorf("应保留管理员的设置：%v", got)
		}
	}
	if len(extra["voice_settings"].(map[string]any)) != 1 {
		t.Error("不能改动传入的参数")
	}
}
