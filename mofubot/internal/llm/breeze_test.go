package llm

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"testing"
	"time"
)

func TestBreeze(t *testing.T) {
	var asked []string
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/models", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`[{"model_id":"acme-tts","name":"Acme TTS"},{"model_id":"acme-design","name":"设计音色"}]`))
	})
	mux.HandleFunc("GET /v1/voices", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		asked = append(asked, q.Get("voice_type")+" "+q.Get("language_code"))
		_, _ = w.Write([]byte(`{"voices":[{"voice_id":"voc_` + q.Get("voice_type") + `","name":"音色","description":" 清亮 "}],"has_more":false}`))
	})
	mux.HandleFunc("POST /v1/text-to-speech/{voice}", func(w http.ResponseWriter, r *http.Request) {
		if r.PathValue("voice") != "voc_a" {
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"ok":false,"code":"RESOURCE_NOT_FOUND","detail":"no","error":"Voice not found","meta":null}`))
			return
		}
		raw, _ := io.ReadAll(r.Body)
		var body map[string]any
		_ = json.Unmarshal(raw, &body)
		want := map[string]any{"model_id": "acme-tts", "text": "你好", "instructions": "小声一点", "voice_settings": map[string]any{"speed": 1.2}}
		if !reflect.DeepEqual(body, want) || r.URL.Query().Get("output_format") != "mp3" {
			t.Errorf("合成请求不符：%s %s", r.URL, raw)
		}
		_, _ = w.Write([]byte("ID3 mp3"))
	})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("xi-api-key") != "key" {
			t.Errorf("%s 没有带密钥", r.URL.Path)
		}
		mux.ServeHTTP(w, r)
	}))
	defer server.Close()
	client, err := NewProvider("breeze", ProviderConfig{BaseURL: server.URL + "/v1", APIKey: "key"})
	if err != nil {
		t.Fatal(err)
	}
	p := client.(*breeze)

	models, err := p.List(t.Context())
	if err != nil || !slices.Equal(models, []ModelInfo{{ID: "acme-tts", Name: "Acme TTS", Use: UseSpeech}, {ID: "acme-design", Name: "设计音色", Use: UseOther}}) {
		t.Fatalf("模型不符：%+v %v", models, err)
	}
	voices, err := p.ListVoices(t.Context(), "acme-tts", map[string]any{"language_code": "ja"})
	if err != nil || len(voices) != 2 || voices[0].ID != "voc_personal" || voices[1].Note != "清亮" || !slices.Equal(asked, []string{"personal ", "default ja"}) {
		t.Fatalf("应先列自己的音色，再列同一语言的公共音色：%+v %v %v", voices, asked, err)
	}
	extra := map[string]any{"voice": "voc_a", "voice_settings": map[string]any{"speed": 1.2}}
	sound, usage, err := p.Speak(t.Context(), "acme-tts", "你好", "小声一点", extra)
	if usage.Chars != 4 || billedChars("Hi，はい") != 7 {
		t.Errorf("计费字符数不符：%+v", usage)
	}
	if err != nil || sound.MIME != "audio/mpeg" || extra["voice"] != "voc_a" {
		t.Fatalf("语音不符：%+v %v", sound, err)
	}
	_, _, err = p.Speak(t.Context(), "acme-tts", "你好", "", map[string]any{"voice": "gone"})
	if e, ok := errors.AsType[*APIError](err); !ok || e.Status != http.StatusNotFound || e.Message != "Voice not found" {
		t.Errorf("应说明音色不存在：%v", err)
	}
	if _, _, err := p.Speak(t.Context(), "acme-tts", "你好", "", nil); err == nil {
		t.Error("没有音色时应直接说明")
	}
	if _, err := p.Generate(t.Context(), Request{}, nil); err == nil {
		t.Error("不能用来对话")
	}
}

// 语气交给认识它的服务，不认识的服务去掉后照常说话。
func TestMannerIsOptional(t *testing.T) {
	strict, bodies := false, []map[string]any{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		bodies = append(bodies, body)
		if raw, _ := json.Marshal(body); strict && bytes.Contains(raw, []byte("小声一点")) {
			http.Error(w, `{"message":"不认识的参数"}`, http.StatusBadRequest)
			return
		}
		if r.URL.Path == "/audio/speech" || r.URL.Path == "/text-to-speech/a" {
			_, _ = w.Write(Silence(time.Second).Data)
			return
		}
		_, _ = w.Write([]byte(`{"candidates":[{"content":{"parts":[{"inlineData":{"mimeType":"audio/L16;rate=24000","data":"AAAAAA=="}}]}}]}`))
	}))
	defer server.Close()
	cfg := ProviderConfig{BaseURL: server.URL}
	for name, p := range map[string]Speaker{"openai": &openAI{cfg}, "gemini": &gemini{cfg}, "breeze": &breeze{cfg}} {
		for _, strict = range []bool{false, true} {
			bodies = nil
			if _, _, err := p.Speak(t.Context(), "m", "你好", "小声一点", map[string]any{"voice": "a"}); err != nil {
				t.Errorf("%s：%v", name, err)
			}
			first, _ := json.Marshal(bodies[0])
			if !bytes.Contains(first, []byte("小声一点")) || (strict && len(bodies) != 2) || (!strict && len(bodies) != 1) {
				t.Errorf("%s 的请求不符：%v", name, bodies)
			}
		}
	}
}
