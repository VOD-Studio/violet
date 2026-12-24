package llm

import (
	"encoding/base64"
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
