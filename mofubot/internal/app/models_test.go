package app

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/models"
)

func pixel(c color.Color) []byte {
	img := image.NewRGBA(image.Rect(0, 0, 2, 2))
	img.Set(0, 0, c)
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

// vendor 是一家提供多种模型的服务，只有 seeing 里的模型真的会看图。
type vendor struct {
	*fakeModel
	mu      sync.Mutex
	models  []string
	seeing  []string
	painted []string
	tried   []string
	voices  []string
}

func (v *vendor) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	raw, _ := io.ReadAll(r.Body)
	r.Body = io.NopCloser(bytes.NewReader(raw))
	var body struct {
		Model  string `json:"model"`
		Prompt string `json:"prompt"`
	}
	_ = json.Unmarshal(raw, &body)
	v.mu.Lock()
	defer v.mu.Unlock()
	switch r.URL.Path {
	case "/models":
		list := make([]string, 0, len(v.models))
		for _, id := range v.models {
			list = append(list, fmt.Sprintf(`{"id":%q}`, id))
		}
		_, _ = fmt.Fprintf(w, `{"data":[%s]}`, strings.Join(list, ","))
	case "/embeddings":
		_, _ = w.Write([]byte(`{"data":[{"index":0,"embedding":[1,0]}]}`))
	case "/audio/speech":
		var speech struct {
			Voice string `json:"voice"`
		}
		_ = json.Unmarshal(raw, &speech)
		v.voices = append(v.voices, speech.Voice)
		if speech.Voice != body.Model+":anna" {
			http.Error(w, `{"message":"没有这个音色"}`, http.StatusBadRequest)
			return
		}
		_, _ = w.Write(llm.Silence(time.Second).Data)
	case "/audio/transcriptions":
		if !bytes.Contains(raw, []byte("WAVEfmt ")) || !bytes.Contains(raw, []byte(`filename="voice.wav"`)) {
			http.Error(w, `{"message":"没有音频"}`, http.StatusBadRequest)
			return
		}
		_, _ = w.Write([]byte(`{"text":"明天去钓鱼"}`))
	case "/images/generations":
		v.painted = append(v.painted, body.Model+"："+body.Prompt)
		_, _ = fmt.Fprintf(w, `{"data":[{"b64_json":%q}]}`, base64.StdEncoding.EncodeToString(pixel(color.White)))
	default:
		if !bytes.Contains(raw, []byte("分别是哪三种颜色")) {
			v.fakeModel.ServeHTTP(w, r)
			return
		}
		v.tried = append(v.tried, body.Model)
		colors := describe(raw)
		if !slices.Contains(v.seeing, body.Model) {
			slices.Reverse(colors) // 颜色都猜对、顺序不对也不算看得见
		}
		answer := strings.Join(colors, "、")
		text, _ := json.Marshal(answer)
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = fmt.Fprintf(w, "data: {\"choices\":[{\"delta\":{\"content\":%s},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n", text)
	}
}

// describe 真的去看请求里的图片，从左到右说出颜色。
func describe(raw []byte) []string {
	_, rest, _ := bytes.Cut(raw, []byte("data:image/png;base64,"))
	encoded, _, _ := bytes.Cut(rest, []byte(`"`))
	data, _ := base64.StdEncoding.DecodeString(string(encoded))
	img, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		return []string{err.Error()}
	}
	name := func(x int) string {
		r, g, b, _ := img.At(x, 5).RGBA()
		switch high := func(v uint32) bool { return v>>8 > 128 }; {
		case high(r) && high(g):
			return "黄"
		case high(r):
			return "红"
		case high(g):
			return "绿"
		case high(b):
			return "蓝"
		}
		return "黑"
	}
	return []string{name(5), name(90), name(180)}
}

func (h *harness) addVendor(v *vendor) string {
	h.t.Helper()
	server := httptest.NewServer(v)
	h.t.Cleanup(server.Close)
	p, err := h.app.Assistant.Models.SaveProvider(h.t.Context(), models.Provider{Kind: "openai", Name: "综合服务", BaseURL: server.URL, Enabled: true})
	if err != nil {
		h.t.Fatal(err)
	}
	return p.ID
}

func (h *harness) routes() map[string][]string {
	h.t.Helper()
	var out struct {
		Models []models.Model      `json:"models"`
		Routes map[string][]string `json:"routes"`
	}
	if code := h.admin("GET", "models", nil, &out); code != http.StatusOK {
		h.t.Fatal(code)
	}
	names := map[string][]string{}
	for task, ids := range out.Routes {
		for _, id := range ids {
			names[task] = append(names[task], out.Models[slices.IndexFunc(out.Models, func(m models.Model) bool { return m.ID == id })].Model)
		}
	}
	return names
}

func TestModelsAreChosenAutomatically(t *testing.T) {
	h := newHarness(t)
	v := &vendor{
		fakeModel: h.model,
		models:    []string{"acme-chat", "acme-tts", "acme-text-embedding", "acme-vl-fake", "acme-vl", "acme-image", "acme-rerank"},
		seeing:    []string{"acme-vl"},
	}
	id := h.addVendor(v)
	if err := h.app.Assistant.Models.SetRoute(t.Context(), models.TaskChat, nil); err != nil {
		t.Fatal(err)
	}
	var report models.Detected
	if code := h.admin("POST", "providers/"+id+"/detect", nil, &report); code != http.StatusOK {
		t.Fatal(code)
	}
	got := h.routes()
	for task, want := range map[string]string{models.TaskChat: "acme-chat", models.TaskVision: "acme-vl", models.TaskEmbedding: "acme-text-embedding", models.TaskImage: "acme-image", models.TaskSpeech: "acme-tts"} {
		if !slices.Equal(got[task], []string{want}) {
			t.Errorf("%s 选了 %v，应为 %s", task, got[task], want)
		}
	}
	if report.Models != 7 || !slices.Equal(report.Missing, []string{"唱歌", "听语音"}) {
		t.Errorf("报告不符：%+v", report)
	}

	// 已经确定的结果不重复试用，管理员清空的任务也不再填上。
	if err := h.app.Assistant.Models.SetRoute(t.Context(), models.TaskImage, nil); err != nil {
		t.Fatal(err)
	}
	tried := len(v.tried)
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { h.app.Assistant.Models.Run(ctx); close(done) }()
	time.Sleep(300 * time.Millisecond)
	cancel()
	<-done
	if got := h.routes(); len(got[models.TaskImage]) != 0 || len(v.tried) != tried {
		t.Errorf("不应再次选择：%v，试用 %d 次", got, len(v.tried)-tried)
	}
}

// 只配置过对话模型的旧安装，启动后自动补上其余能力。
func TestExistingInstallGainsAbilities(t *testing.T) {
	h := newHarness(t)
	v := &vendor{fakeModel: h.model, models: []string{"acme-chat", "acme-image"}, seeing: []string{"acme-chat"}}
	id := h.addVendor(v)
	m, err := h.app.Assistant.Models.SaveModel(t.Context(), models.Model{ProviderID: id, Name: "对话", Model: "acme-chat"})
	if err != nil {
		t.Fatal(err)
	}
	if err := h.app.Assistant.Models.SetRoute(t.Context(), models.TaskChat, []string{m.ID}); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go h.app.Assistant.Models.Run(ctx)
	h.eventually("补上画图与看图", func() bool {
		return h.app.Assistant.Models.Ready(t.Context(), models.TaskImage) && h.app.Assistant.Models.SupportsVision(t.Context(), models.TaskChat)
	})
}

func TestSourcesNameThemselves(t *testing.T) {
	h := newHarness(t)
	var out struct {
		Untouched bool         `json:"untouched"`
		Vendors   []llm.Vendor `json:"vendors"`
	}
	if code := h.admin("GET", "models", nil, &out); code != http.StatusOK || len(out.Vendors) == 0 || out.Untouched {
		t.Fatalf("读取模型配置 %d %+v", code, out)
	}
	var p models.Provider
	if code := h.admin("PUT", "providers", []byte(`{"kind":"openai","base_url":"https://llm.test/v1"}`), &p); code != http.StatusOK || p.Name != "llm.test" {
		t.Fatalf("没有自动取名：%d %+v", code, p)
	}
}
