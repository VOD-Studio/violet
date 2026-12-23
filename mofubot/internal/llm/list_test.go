package llm

import (
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"testing"
)

var pngHeader = []byte("\x89PNG\r\n\x1a\n0000")

func TestList(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("/o/models", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"data":[{"id":"talk"},{"id":"some-embed"},{"id":"draw-image-1"},{"id":"talk-audio"},{"id":"acme-tts"},{"id":"acme-asr-1"},{"id":"speech-to-text"},{"id":"voice-clone"},{"id":"mystery","architecture":{"input_modalities":["text","image"],"output_modalities":["text"]}},{"id":"painter","architecture":{"output_modalities":["image","text"]}}]}`))
	})
	mux.HandleFunc("/a/v1/models", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("after_id") == "" {
			_, _ = w.Write([]byte(`{"data":[{"id":"one","display_name":"一"}],"has_more":true,"last_id":"one"}`))
			return
		}
		_, _ = w.Write([]byte(`{"data":[{"id":"two"}],"has_more":false}`))
	})
	mux.HandleFunc("/g/models", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"models":[{"name":"models/talk","supportedGenerationMethods":["generateContent"]},{"name":"models/vector","supportedGenerationMethods":["embedContent"]},{"name":"models/canvas","supportedGenerationMethods":["predict"]},{"name":"models/qa","supportedGenerationMethods":["generateAnswer"]}]}`))
	})
	server := httptest.NewServer(mux)
	defer server.Close()
	for kind, c := range map[string]struct {
		path string
		want map[string]string
	}{
		"openai":    {"/o", map[string]string{"talk": UseChat, "some-embed": UseEmbedding, "draw-image-1": UseImage, "talk-audio": UseVoice, "acme-tts": UseSpeech, "acme-asr-1": UseHearing, "speech-to-text": UseHearing, "voice-clone": UseOther, "mystery": UseChat, "painter": UseImage}},
		"anthropic": {"/a", map[string]string{"one": UseChat, "two": UseChat}},
		"gemini":    {"/g", map[string]string{"talk": UseChat, "vector": UseEmbedding, "canvas": UseImage, "qa": UseOther}},
	} {
		p, err := NewProvider(kind, ProviderConfig{BaseURL: server.URL + c.path, APIKey: "k"})
		if err != nil {
			t.Fatal(err)
		}
		list, err := p.(Lister).List(t.Context())
		if err != nil || len(list) != len(c.want) {
			t.Fatalf("%s：%+v %v", kind, list, err)
		}
		for _, m := range list {
			if m.Use != c.want[m.ID] {
				t.Errorf("%s 的 %s 判断为 %s", kind, m.ID, m.Use)
			}
			if m.Vision != (m.ID == "mystery") {
				t.Errorf("%s 的看图声明不符", m.ID)
			}
		}
	}
}

func TestPaint(t *testing.T) {
	data := base64.StdEncoding.EncodeToString(pngHeader)
	mux := http.NewServeMux()
	server := httptest.NewServer(mux)
	defer server.Close()
	mux.HandleFunc("/file.png", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(pngHeader) })
	mux.HandleFunc("/base64/images/generations", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"data":[{"b64_json":"` + data + `"}]}`))
	})
	mux.HandleFunc("/link/images/generations", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"data":[{"url":"` + server.URL + `/file.png"}]}`))
	})
	mux.HandleFunc("/chat/chat/completions", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"choices":[{"message":{"images":[{"image_url":{"url":"data:image/png;base64,` + data + `"}}]}}]}`))
	})
	mux.HandleFunc("/gemini/models/m:generateContent", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"candidates":[{"content":{"parts":[{"text":"好"},{"inlineData":{"mimeType":"image/png","data":"` + data + `"}}]}}]}`))
	})
	mux.HandleFunc("/predict/models/m:predict", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"predictions":[{"bytesBase64Encoded":"` + data + `"}]}`))
	})
	mux.HandleFunc("/html/images/generations", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"data":[{"b64_json":"` + base64.StdEncoding.EncodeToString([]byte("<html>")) + `"}]}`))
	})
	mux.HandleFunc("/huge/images/generations", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"data":[{"b64_json":"` + base64.StdEncoding.EncodeToString(append(pngHeader, make([]byte, maxPicture)...)) + `"}]}`))
	})
	paint := func(kind, path string) (*Picture, error) {
		p, err := NewProvider(kind, ProviderConfig{BaseURL: server.URL + path})
		if err != nil {
			t.Fatal(err)
		}
		picture, _, err := p.(Painter).Paint(t.Context(), "m", "鲸鱼")
		return picture, err
	}
	for _, c := range [][2]string{{"openai", "/base64"}, {"openai", "/link"}, {"openai", "/chat"}, {"gemini", "/gemini"}, {"gemini", "/predict"}} {
		if picture, err := paint(c[0], c[1]); err != nil || picture.MIME != "image/png" {
			t.Errorf("%s：%+v %v", c[1], picture, err)
		}
	}
	if _, err := paint("openai", "/html"); err == nil {
		t.Error("不是图片时应返回错误")
	}
	if _, err := paint("openai", "/huge"); err == nil {
		t.Error("过大的图片应返回错误")
	}
}
