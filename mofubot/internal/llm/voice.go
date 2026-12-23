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
	// Speak 朗读文字。extra 合并进请求体，其中的 voice 是音色。
	Speak(ctx context.Context, model, text string, extra map[string]any) (*Sound, Usage, error)
	// Voices 返回不知道模型有哪些音色时依次尝试的取值。
	Voices(model string) []string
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

// Speak 实现 Speaker。
func (p *openAI) Speak(ctx context.Context, model, text string, extra map[string]any) (*Sound, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, voiceTimeout)
	defer cancel()
	if model == toolSpeech {
		sound, err := p.toolSpeak(ctx, text, extra)
		return sound, Usage{}, err
	}
	resp, err := post(ctx, p.cfg.BaseURL+"/audio/speech", p.headers(), withExtra(map[string]any{"model": model, "input": text, "response_format": "mp3"}, extra))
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
	} `json:"candidates"`
	Usage struct {
		Input  int `json:"promptTokenCount"`
		Output int `json:"candidatesTokenCount"`
	} `json:"usageMetadata"`
}

// Speak 实现 Speaker。返回的是裸采样，需要自己加上文件头。
func (p *gemini) Speak(ctx context.Context, model, text string, extra map[string]any) (*Sound, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, voiceTimeout)
	defer cancel()
	voice, _ := extra["voice"].(string)
	var out geminiAudio
	err := postJSON(ctx, p.endpoint(model, "generateContent"), p.headers(), map[string]any{
		"contents": []any{map[string]any{"role": "user", "parts": []any{map[string]any{"text": text}}}},
		"generationConfig": map[string]any{"responseModalities": []string{"AUDIO"},
			"speechConfig": map[string]any{"voiceConfig": map[string]any{"prebuiltVoiceConfig": map[string]any{"voiceName": voice}}}},
	}, &out)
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
