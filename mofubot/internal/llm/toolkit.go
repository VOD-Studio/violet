package llm

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"strings"
	"time"
)

// 有的服务除了模型，还用同一个密钥提供语音、检索和读取网页的接口。
// 语音列成来源的两个“模型”，和其他模型一样试用、分配；检索通过 Searcher 提供。

// toolkits 是这类服务的接口地址，键为域名。
var toolkits = map[string]string{"api.deepseek.com": "/v1/tools"}

const (
	toolSpeech  = "tools/tts"
	toolHearing = "tools/asr"
	toolRate    = 24000
	toolTimeout = 30 * time.Second
)

var toolModels = []ModelInfo{{ID: toolSpeech, Name: "语音合成", Use: UseSpeech}, {ID: toolHearing, Name: "语音识别", Use: UseHearing}}

var toolVoices = []Voice{{ID: "stella", Gender: Female}, {ID: "tide", Gender: Male}}

// Found 是一条检索结果。
type Found struct {
	Title   string `json:"title"`
	URL     string `json:"url"`
	Summary string `json:"summary"`
}

// Searcher 由能联网的来源实现，Searchable 为假时其余方法不可用。
type Searcher interface {
	Searchable() bool
	Search(ctx context.Context, query string, count int) ([]Found, error)
	// Read 读取网页，返回标题和 Markdown 正文。
	Read(ctx context.Context, address string) (title, text string, err error)
}

// toolkit 返回接口地址，来源没有提供时为空。
func (p *openAI) toolkit() string {
	u, err := url.Parse(p.cfg.BaseURL)
	if err != nil {
		return ""
	}
	path, ok := toolkits[strings.ToLower(u.Host)]
	if !ok {
		return ""
	}
	return u.Scheme + "://" + u.Host + path
}

// Searchable 实现 Searcher。
func (p *openAI) Searchable() bool { return p.toolkit() != "" }

// Search 实现 Searcher。
func (p *openAI) Search(ctx context.Context, query string, count int) ([]Found, error) {
	ctx, cancel := context.WithTimeout(ctx, toolTimeout)
	defer cancel()
	var out struct {
		Results []Found `json:"results"`
	}
	err := postJSON(ctx, p.toolkit()+"/search", p.headers(), map[string]any{"query": query, "count": count}, &out)
	return out.Results, err
}

// Read 实现 Searcher。
func (p *openAI) Read(ctx context.Context, address string) (title, text string, err error) {
	ctx, cancel := context.WithTimeout(ctx, toolTimeout)
	defer cancel()
	var out struct {
		Title   string `json:"title"`
		Content string `json:"content"`
	}
	err = postJSON(ctx, p.toolkit()+"/fetch", p.headers(), map[string]any{"url": address}, &out)
	return out.Title, out.Content, err
}

// toolSpeak 要裸采样再自己加文件头：对方边合成边返回，WAV 文件头里没有真实长度。
func (p *openAI) toolSpeak(ctx context.Context, text string, extra map[string]any) (*Sound, error) {
	body := map[string]any{"text": text, "format": "pcm"}
	if voice, _ := extra["voice"].(string); voice != "" {
		body["voice_id"] = voice
	}
	resp, err := post(ctx, p.toolkit()+"/tts", p.headers(), body)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	pcm, err := io.ReadAll(io.LimitReader(resp.Body, MaxSound+1))
	switch {
	case err != nil:
		return nil, fmt.Errorf("语音没有接收完整: %w", err)
	case len(pcm) < 2:
		return nil, errNoSound
	}
	return newSound(wave(pcm[:len(pcm)&^1], toolRate))
}

var errSoundKind = errors.New("这个服务只能识别 WAV 和 Ogg 语音")
