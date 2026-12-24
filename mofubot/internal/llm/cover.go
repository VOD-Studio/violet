package llm

import (
	"bufio"
	"bytes"
	"cmp"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"mime/multipart"
	"net/http"
	"strconv"
	"time"
)

func init() {
	Register(Kind{ID: "cover", Label: "翻唱服务", DefaultBaseURL: "http://localhost:8790/v1", Covers: true,
		Help: "自己运行的服务，把一首歌的主唱换成人设的声音，伴奏不变。", New: func(cfg ProviderConfig) (Provider, error) { return &coverService{cfg, coverSilence}, nil }})
}

// MaxOriginal 是原曲的大小上限，约合 8 分钟的 320 kbps MP3。
const MaxOriginal = 20 << 20

// coverSilence 是多久没有收到进度就认为服务已经失去响应。它忙的时候也会每隔几秒说一声。
const coverSilence = time.Minute

// Original 是要翻唱的歌。
type Original struct {
	// Data 是完整的原曲，MP3、WAV、FLAC 或 OGG。
	Data []byte
	// Voice 是目标声音说话的录音，至少 3 秒，12 秒左右最好。
	Voice Sound
	// Start 与 Seconds 是取用的一段，单位秒。Start 为负表示没有指定从哪里开始：这时有 Seconds 就自动挑副歌，没有就唱整首。
	// 指定了 Start 而没有 Seconds 时唱到结尾。
	Start, Seconds float64
}

// 翻唱的各个阶段。
const (
	CoverQueue    = "queue"    // 等前一首做完
	CoverDownload = "download" // 第一次使用，正在下载模型文件
	CoverSeparate = "separate" // 把人声和伴奏分开
	CoverConvert  = "convert"  // 换声
	CoverMix      = "mix"
)

// Coverer 由能把一首歌换成另一个声音唱的来源实现。一首歌要做几分钟，过程中用 report 报告阶段和 0 到 1 的进度。
type Coverer interface {
	Cover(ctx context.Context, model string, song Original, report func(stage string, progress float64)) (*Sound, Usage, error)
}

// Covers 判断这种来源会不会翻唱。
func Covers(kind string) bool { return KindOf(kind).Covers }

// coverService 是 cover/ 目录里的翻唱服务，接口见它的 README。
type coverService struct {
	cfg ProviderConfig
	// silence 是最多容忍多久没有进度。
	silence time.Duration
}

var (
	_ Coverer = (*coverService)(nil)
	_ Lister  = (*coverService)(nil)
)

func (p *coverService) headers() map[string]string {
	h := map[string]string{}
	if p.cfg.APIKey != "" {
		h["Authorization"] = "Bearer " + p.cfg.APIKey
	}
	return headersWith(p.cfg, h)
}

// Generate 实现 Provider。
func (p *coverService) Generate(context.Context, Request, func(Delta)) (*Response, error) {
	return nil, errors.New("这个来源只会翻唱")
}

// List 实现 Lister。
func (p *coverService) List(ctx context.Context) ([]ModelInfo, error) {
	var out struct {
		Data []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"data"`
	}
	if err := getJSON(ctx, p.cfg.BaseURL+"/models", p.headers(), &out); err != nil {
		return nil, err
	}
	list := make([]ModelInfo, len(out.Data))
	for i, m := range out.Data {
		list[i] = ModelInfo{ID: m.ID, Name: m.Name, Use: UseCover}
	}
	return list, nil
}

// Cover 实现 Coverer。断开连接时服务就停止制作，因此取消 ctx 就够了。
func (p *coverService) Cover(ctx context.Context, model string, song Original, report func(string, float64)) (*Sound, Usage, error) {
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	silence := time.AfterFunc(p.silence, func() { cancel(errors.New("翻唱服务没有响应")) })
	defer silence.Stop()

	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	_ = form.WriteField("model", model)
	if song.Start >= 0 {
		_ = form.WriteField("start", strconv.FormatFloat(song.Start, 'f', -1, 64))
	}
	if song.Seconds > 0 {
		_ = form.WriteField("seconds", strconv.FormatFloat(song.Seconds, 'f', -1, 64))
	}
	for name, data := range map[string][]byte{"song": song.Data, "voice": song.Voice.Data} {
		part, err := form.CreateFormFile(name, name)
		if err != nil {
			return nil, Usage{}, err
		}
		_, _ = part.Write(data)
	}
	if err := form.Close(); err != nil {
		return nil, Usage{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, p.cfg.BaseURL+"/covers", &body)
	if err != nil {
		return nil, Usage{}, err
	}
	for k, v := range p.headers() {
		req.Header.Set(k, v)
	}
	req.Header.Set("Content-Type", form.FormDataContentType())
	resp, err := do(req)
	if err != nil {
		return nil, Usage{}, because(ctx, err)
	}
	defer func() { _ = resp.Body.Close() }()
	lines := bufio.NewScanner(resp.Body)
	lines.Buffer(make([]byte, 64<<10), base64.StdEncoding.EncodedLen(MaxSound)+1<<10)
	for lines.Scan() {
		silence.Reset(p.silence)
		var line struct {
			Stage    string  `json:"stage"`
			Progress float64 `json:"progress"`
			Audio    []byte  `json:"audio"`
			Error    *struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		if err := json.Unmarshal(lines.Bytes(), &line); err != nil {
			return nil, Usage{}, fmt.Errorf("翻唱服务的回复无法识别: %w", err)
		}
		switch {
		case line.Error != nil:
			return nil, Usage{}, errors.New(line.Error.Message)
		case line.Audio != nil:
			sound, err := newSound(line.Audio)
			return sound, Usage{Chars: 1}, err
		default:
			report(line.Stage, line.Progress)
		}
	}
	return nil, Usage{}, because(ctx, cmp.Or(lines.Err(), errors.New("翻唱服务中途断开了")))
}

// because 在请求因为 ctx 中止时返回中止的原因，否则返回 err。
func because(ctx context.Context, err error) error {
	return cmp.Or(context.Cause(ctx), err)
}
