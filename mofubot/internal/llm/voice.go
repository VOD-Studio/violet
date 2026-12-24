package llm

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
)

// MaxSound 是一段语音的大小上限。
const MaxSound = 10 << 20

const voiceTimeout = 2 * time.Minute

var (
	errNoSound       = errors.New("模型没有返回语音")
	errSoundTooLarge = errors.New("语音过大")
)

// Sound 是一段语音。
type Sound struct {
	MIME string
	Data []byte
}

// Speaker 由支持语音合成的来源实现。
type Speaker interface {
	// Speak 朗读文字。manner 描述用怎样的声音和语气，可以为空，不支持的来源忽略它。extra 合并进请求体，其中的 voice 是音色。
	Speak(ctx context.Context, model, text, manner string, extra map[string]any) (*Sound, Usage, error)
	// Voices 返回不知道模型有哪些音色时依次尝试的取值。
	Voices(model string) []string
}

// Voice 是来源提供的一个音色。
type Voice struct {
	// ID 是请求里使用的取值。
	ID   string `json:"id"`
	Name string `json:"name,omitempty"`
	Note string `json:"note,omitempty"`
	// Gender 是 Female、Male 或 Neutral，Age 是 Child 到 Old，不知道时为空。
	Gender string `json:"gender,omitempty"`
	Age    string `json:"-"`
	// Tones 是语气标签。
	Tones []string `json:"-"`
	// Language 是音色说的语言，不知道时为空。
	Language string `json:"-"`
	// Group 是后台分组显示时的标题。
	Group string `json:"group,omitempty"`
}

// VoiceLister 由能列出音色的来源实现。列表为空表示这个模型的音色只能由管理员填写。
type VoiceLister interface {
	ListVoices(ctx context.Context, model string, extra map[string]any) ([]Voice, error)
}

// VoiceBrief 说明要做一个怎样的音色。
type VoiceBrief struct {
	Name, Note, Gender string
	// Language 是音色说的语言，取值为 ISO 639-1 代码。
	Language string
	// Look 描述想要的声音，Line 是候选试听时说的话。两者只用于按描述创建。
	Look, Line string
	// Denoise 表示先去掉录音里的杂音。
	Denoise bool
}

// VoiceDraft 是一个还没有保存的音色。
type VoiceDraft struct {
	ID    string
	Sound *Sound
}

// VoiceMaker 由能创建音色的来源实现。创建出来的音色只属于当前密钥所在的账号。
type VoiceMaker interface {
	// Account 区分不同的密钥，不能从中还原密钥。
	Account() string
	// CloneVoice 用一段录音复刻音色，得到一个候选。
	CloneVoice(ctx context.Context, brief VoiceBrief, sample Sound) (*VoiceDraft, Usage, error)
	// DesignVoice 按描述创建几个候选。
	DesignVoice(ctx context.Context, brief VoiceBrief) ([]VoiceDraft, Usage, error)
	// KeepVoice 把候选保存成音色，返回它的编号。
	KeepVoice(ctx context.Context, draft string, brief VoiceBrief) (string, error)
	// OwnVoices 列出这个账号自己的音色。
	OwnVoices(ctx context.Context) ([]Voice, error)
	// VoiceSample 返回自己的音色的试听录音，没有时为 nil。
	VoiceSample(ctx context.Context, id string) (*Sound, error)
	DropVoice(ctx context.Context, id string) error
}

// withManner 先带着语气描述请求。不认识这个参数的服务会拒绝整个请求，去掉后再试一次。
func withManner[T any](manner string, ask func(manner string) (T, error)) (T, error) {
	out, err := ask(manner)
	if e, ok := errors.AsType[*APIError](err); ok && manner != "" && (e.Status == http.StatusBadRequest || e.Status == http.StatusUnprocessableEntity) {
		return ask("")
	}
	return out, err
}

// Listener 由支持语音识别的来源实现。
type Listener interface {
	Listen(ctx context.Context, model string, sound Sound) (string, Usage, error)
}

// SoundMIME 按内容判断语音格式，不认识时返回空。只认浏览器能直接播放的格式。
func SoundMIME(data []byte) string {
	at := func(offset int, magic string) bool {
		return len(data) >= offset+len(magic) && string(data[offset:offset+len(magic)]) == magic
	}
	switch {
	case at(0, "RIFF") && at(8, "WAVE"):
		return "audio/wav"
	case at(0, "ID3"), len(data) > 2 && data[0] == 0xff && data[1]&0xe6 == 0xe2:
		return "audio/mpeg"
	case at(0, "OggS"):
		return "audio/ogg"
	case at(4, "ftyp"):
		return "audio/mp4"
	case at(0, "\x1a\x45\xdf\xa3"):
		return "audio/webm"
	}
	return ""
}

func newSound(data []byte) (*Sound, error) {
	if len(data) > MaxSound {
		return nil, errSoundTooLarge
	}
	kind := SoundMIME(data)
	if kind == "" {
		return nil, errNoSound
	}
	return &Sound{MIME: kind, Data: data}, nil
}

// wave 给裸的 16 位单声道采样加上 WAV 文件头。
func wave(pcm []byte, rate uint32) []byte {
	var b bytes.Buffer
	size := uint32(len(pcm)) // #nosec G115 -- 调用方已限制大小
	b.WriteString("RIFF")
	_ = binary.Write(&b, binary.LittleEndian, 36+size)
	b.WriteString("WAVEfmt ")
	_ = binary.Write(&b, binary.LittleEndian, []uint32{16, 1 | 1<<16, rate, rate * 2, 2 | 16<<16})
	b.WriteString("data")
	_ = binary.Write(&b, binary.LittleEndian, size)
	b.Write(pcm)
	return b.Bytes()
}

// SoundOf 把 -1 到 1 的单声道采样存成 WAV。
func SoundOf(samples []float64, rate int) (*Sound, error) {
	pcm := make([]byte, 2*len(samples))
	for i, v := range samples {
		binary.LittleEndian.PutUint16(pcm[2*i:], uint16(int16(max(min(v, 1), -1)*32767))) // #nosec G115 -- 已限制在范围内
	}
	return newSound(wave(pcm, uint32(rate))) // #nosec G115 -- 采样率是常量
}

// Silence 返回一段静音，用来试用语音识别。
func Silence(d time.Duration) Sound {
	const rate = 16000
	return Sound{MIME: "audio/wav", Data: wave(make([]byte, 2*int(rate*d.Seconds())), rate)}
}

// Voices 实现 Speaker。兼容服务有的沿用官方的音色名，有的要求加上模型标识。
func (p *openAI) Voices(model string) []string {
	if model == toolSpeech {
		return []string{""}
	}
	return []string{"alloy", model + ":anna", ""}
}

// ListVoices 实现 VoiceLister。兼容接口没有约定怎样列出音色。
func (p *openAI) ListVoices(_ context.Context, model string, _ map[string]any) ([]Voice, error) {
	if model == toolSpeech {
		return toolVoices, nil
	}
	return nil, nil
}

// Speak 实现 Speaker。
func (p *openAI) Speak(ctx context.Context, model, text, manner string, extra map[string]any) (*Sound, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, voiceTimeout)
	defer cancel()
	if model == toolSpeech {
		sound, err := p.toolSpeak(ctx, text, extra)
		return sound, Usage{}, err
	}
	resp, err := withManner(manner, func(manner string) (*http.Response, error) {
		body := map[string]any{"model": model, "input": text, "response_format": "mp3"}
		if manner != "" {
			body["instructions"] = manner
		}
		return post(ctx, p.cfg.BaseURL+"/audio/speech", p.headers(), withExtra(body, extra))
	})
	if err != nil {
		return nil, Usage{}, err
	}
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(io.LimitReader(resp.Body, MaxSound+1))
	if err != nil {
		return nil, Usage{}, err
	}
	sound, err := newSound(data)
	return sound, Usage{}, err
}

var soundNames = map[string]string{"audio/wav": "voice.wav", "audio/mpeg": "voice.mp3", "audio/ogg": "voice.ogg", "audio/mp4": "voice.m4a", "audio/webm": "voice.webm"}

// Listen 实现 Listener。
func (p *openAI) Listen(ctx context.Context, model string, sound Sound) (string, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, voiceTimeout)
	defer cancel()
	address := p.cfg.BaseURL + "/audio/transcriptions"
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	if model != toolHearing {
		_ = form.WriteField("model", model)
	} else if address = p.toolkit() + "/asr"; sound.MIME != "audio/wav" && sound.MIME != "audio/ogg" {
		return "", Usage{}, errSoundKind
	}
	// 服务按文件名判断格式。
	file, err := form.CreateFormFile("file", soundNames[sound.MIME])
	if err != nil {
		return "", Usage{}, err
	}
	_, _ = file.Write(sound.Data)
	if err := form.Close(); err != nil {
		return "", Usage{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, address, &body)
	if err != nil {
		return "", Usage{}, err
	}
	for k, v := range p.headers() {
		if v != "" {
			req.Header.Set(k, v)
		}
	}
	req.Header.Set("Content-Type", form.FormDataContentType())
	resp, err := do(req)
	if err != nil {
		return "", Usage{}, err
	}
	defer func() { _ = resp.Body.Close() }()
	var out struct {
		Text string `json:"text"`
	}
	if err := decode(resp.Body, &out); err != nil {
		return "", Usage{}, err
	}
	return strings.TrimSpace(out.Text), Usage{}, nil
}

// Voices 实现 Speaker。
func (p *gemini) Voices(string) []string { return []string{"Kore"} }

// geminiVoices 是所有语音模型共用的预置音色，接口不提供列表。
var geminiVoices = []Voice{
	{ID: "Zephyr", Gender: Female, Note: "明亮"}, {ID: "Puck", Gender: Male, Note: "欢快"}, {ID: "Charon", Gender: Male, Note: "清楚，像讲解"}, {ID: "Kore", Gender: Female, Note: "坚定"}, {ID: "Fenrir", Gender: Male, Note: "容易激动"},
	{ID: "Leda", Gender: Female, Note: "年轻"}, {ID: "Orus", Gender: Male, Note: "坚定"}, {ID: "Aoede", Gender: Female, Note: "轻快"}, {ID: "Callirrhoe", Gender: Female, Note: "随和"}, {ID: "Autonoe", Gender: Female, Note: "明亮"},
	{ID: "Enceladus", Gender: Male, Note: "带气声"}, {ID: "Iapetus", Gender: Male, Note: "清晰"}, {ID: "Umbriel", Gender: Male, Note: "随和"}, {ID: "Algieba", Gender: Male, Note: "顺滑"}, {ID: "Despina", Gender: Female, Note: "顺滑"},
	{ID: "Erinome", Gender: Female, Note: "清晰"}, {ID: "Algenib", Gender: Male, Note: "沙哑"}, {ID: "Rasalgethi", Gender: Male, Note: "清楚，像讲解"}, {ID: "Laomedeia", Gender: Female, Note: "欢快"}, {ID: "Achernar", Gender: Female, Note: "柔软"},
	{ID: "Alnilam", Gender: Male, Note: "坚定"}, {ID: "Schedar", Gender: Male, Note: "平稳"}, {ID: "Gacrux", Gender: Female, Note: "成熟"}, {ID: "Pulcherrima", Gender: Female, Note: "直接"}, {ID: "Achird", Gender: Male, Note: "友好"},
	{ID: "Zubenelgenubi", Gender: Male, Note: "随意"}, {ID: "Sadachbia", Gender: Male, Note: "活泼"}, {ID: "Sadaltager", Gender: Male, Note: "博学"}, {ID: "Sulafat", Gender: Female, Note: "温暖"}, {ID: "Vindemiatrix", Gender: Female, Note: "温柔"},
}

// ListVoices 实现 VoiceLister。
func (p *gemini) ListVoices(context.Context, string, map[string]any) ([]Voice, error) {
	return geminiVoices, nil
}

type geminiAudio struct {
	Candidates []struct {
		Content struct {
			Parts []struct {
				Text   string `json:"text"`
				Inline struct {
					MIME string `json:"mimeType"`
					Data string `json:"data"`
				} `json:"inlineData"`
			} `json:"parts"`
		} `json:"content"`
		Finish string `json:"finishReason"`
	} `json:"candidates"`
	Feedback struct {
		Reason string `json:"blockReason"`
	} `json:"promptFeedback"`
	Usage struct {
		Input  int `json:"promptTokenCount"`
		Output int `json:"candidatesTokenCount"`
	} `json:"usageMetadata"`
}

// Speak 实现 Speaker。返回的是裸采样，需要自己加上文件头。
func (p *gemini) Speak(ctx context.Context, model, text, manner string, extra map[string]any) (*Sound, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, voiceTimeout)
	defer cancel()
	voice, _ := extra["voice"].(string)
	out, err := withManner(manner, func(manner string) (out geminiAudio, err error) {
		// 语气写进正文会被念出来，要放在单独的字段里。
		part := map[string]any{"text": text}
		if manner != "" {
			part["speech_metadata"] = map[string]any{"style": manner}
		}
		err = postJSON(ctx, p.endpoint(model, "generateContent"), p.headers(), map[string]any{
			"contents": []any{map[string]any{"role": "user", "parts": []any{part}}},
			"generationConfig": map[string]any{"responseModalities": []string{"AUDIO"},
				"speechConfig": map[string]any{"voiceConfig": map[string]any{"prebuiltVoiceConfig": map[string]any{"voiceName": voice}}}},
		}, &out)
		return out, err
	})
	usage := Usage{Input: out.Usage.Input, Output: out.Usage.Output}
	if err != nil {
		return nil, usage, err
	}
	for _, c := range out.Candidates {
		for _, part := range c.Content.Parts {
			if part.Inline.Data == "" {
				continue
			}
			if base64.StdEncoding.DecodedLen(len(part.Inline.Data)) > MaxSound {
				return nil, usage, errSoundTooLarge
			}
			data, err := base64.StdEncoding.DecodeString(part.Inline.Data)
			if err != nil {
				return nil, usage, fmt.Errorf("语音内容损坏: %w", err)
			}
			if kind, params, err := mime.ParseMediaType(part.Inline.MIME); err == nil && slices.Contains([]string{"audio/l16", "audio/pcm"}, strings.ToLower(kind)) {
				rate, err := strconv.ParseUint(params["rate"], 10, 32)
				if err != nil {
					rate = 24000
				}
				data = wave(data, uint32(rate))
			}
			sound, err := newSound(data)
			return sound, usage, err
		}
	}
	return nil, usage, errNoSound
}

// Listen 实现 Listener。
func (p *gemini) Listen(ctx context.Context, model string, sound Sound) (string, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, voiceTimeout)
	defer cancel()
	var out geminiAudio
	err := postJSON(ctx, p.endpoint(model, "generateContent"), p.headers(), map[string]any{
		"contents": []any{map[string]any{"role": "user", "parts": []any{
			map[string]any{"inlineData": map[string]any{"mimeType": sound.MIME, "data": base64.StdEncoding.EncodeToString(sound.Data)}},
			map[string]any{"text": "逐字写出这段语音说的话，只输出文字。没有人说话时输出空。"},
		}}},
	}, &out)
	usage := Usage{Input: out.Usage.Input, Output: out.Usage.Output}
	if err != nil {
		return "", usage, err
	}
	var text strings.Builder
	for _, c := range out.Candidates {
		for _, part := range c.Content.Parts {
			text.WriteString(part.Text)
		}
	}
	return strings.TrimSpace(text.String()), usage, nil
}
