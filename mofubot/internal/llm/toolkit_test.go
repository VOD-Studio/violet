package llm

import (
	"encoding/binary"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"
)

// 自带工具接口的服务：语音列成可以分配的模型，检索用同一个密钥。
func TestToolkit(t *testing.T) {
	cut := false
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/models", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(`{"data":[{"id":"m"}]}`)) })
	mux.HandleFunc("POST /v1/tools/", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer key" {
			t.Errorf("%s 没有带密钥", r.URL.Path)
		}
		raw, _ := io.ReadAll(r.Body)
		var body map[string]any
		_ = json.Unmarshal(raw, &body)
		switch strings.TrimPrefix(r.URL.Path, "/v1/tools/") {
		case "tts":
			if body["text"] != "你好" || body["format"] != "pcm" || body["voice_id"] != "tide" {
				t.Errorf("合成请求不符：%s", raw)
			}
			if cut {
				w.Header().Set("Content-Length", "4800")
			}
			_, _ = w.Write(make([]byte, 480))
		case "asr":
			if !strings.Contains(string(raw), `name="file"`) || strings.Contains(string(raw), `name="model"`) {
				t.Errorf("识别请求不符：%.200q", raw)
			}
			_, _ = w.Write([]byte(`{"text":" 明天去钓鱼 ","duration_ms":1000}`))
		case "search":
			if body["query"] != "天气" || body["count"] != 6.0 {
				t.Errorf("检索请求不符：%s", raw)
			}
			_, _ = w.Write([]byte(`{"results":[{"title":"晴","url":"https://weather.example/","snippet":"短","summary":"25 度"}]}`))
		case "fetch":
			_, _ = w.Write([]byte(`{"title":"晴","content":"# 晴"}`))
		}
	})
	server := httptest.NewServer(mux)
	defer server.Close()
	host, _ := url.Parse(server.URL)
	toolkits[host.Host] = "/v1/tools"
	defer delete(toolkits, host.Host)
	p := &openAI{ProviderConfig{BaseURL: server.URL + "/v1", APIKey: "key"}}

	list, err := p.List(t.Context())
	if err != nil || len(list) != 3 || list[1].Use != UseSpeech || list[2].Use != UseHearing {
		t.Fatalf("应多出说话和听语音：%+v %v", list, err)
	}
	for _, m := range list[1:] {
		if UseOf(m.ID) != m.Use {
			t.Errorf("%s 的用途看不出来", m.ID)
		}
	}
	sound, _, err := p.Speak(t.Context(), list[1].ID, "你好", "语速快一点", map[string]any{"voice": "tide"})
	if err != nil || sound.MIME != "audio/wav" || binary.LittleEndian.Uint32(sound.Data[40:]) != 480 || binary.LittleEndian.Uint32(sound.Data[24:]) != toolRate {
		t.Fatalf("语音不符：%+v %v", sound, err)
	}
	cut = true
	if _, _, err := p.Speak(t.Context(), list[1].ID, "你好", "语速快一点", map[string]any{"voice": "tide"}); err == nil {
		t.Error("中途断开的语音不能当作成功")
	}
	if text, _, err := p.Listen(t.Context(), list[2].ID, Silence(time.Second)); err != nil || text != "明天去钓鱼" {
		t.Errorf("识别结果不符：%q %v", text, err)
	}
	if _, _, err := p.Listen(t.Context(), list[2].ID, Sound{MIME: "audio/mpeg", Data: []byte("ID3")}); err == nil {
		t.Error("不支持的格式应直接说明")
	}
	if found, err := p.Search(t.Context(), "天气", 6); err != nil || !slices.Equal(found, []Found{{"晴", "https://weather.example/", "25 度"}}) {
		t.Errorf("检索结果不符：%+v %v", found, err)
	}
	if title, text, err := p.Read(t.Context(), "https://weather.example/"); err != nil || title != "晴" || text != "# 晴" {
		t.Errorf("网页不符：%s %s %v", title, text, err)
	}

	if other := (&openAI{ProviderConfig{BaseURL: "https://llm.example/v1"}}); other.Searchable() {
		t.Error("其他服务不应当作能检索")
	}
}
