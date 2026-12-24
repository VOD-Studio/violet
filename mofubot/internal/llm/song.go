package llm

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"time"
)

// singTimeout 比说话长，写一首歌要几十秒。
const singTimeout = 3 * time.Minute

// Song 是要唱的内容。
type Song struct {
	Lyrics string
	// Style 描述曲风、速度和人声，可以为空。
	Style string
}

// Singer 由能写曲并唱出来的来源实现。
type Singer interface {
	Sing(ctx context.Context, model string, song Song) (*Sound, Usage, error)
}

// Spoken 是录音里的一个词和它的起止时间，单位秒。
type Spoken struct {
	Text       string
	Start, End float64
}

// Recital 是逐字念出的歌词，供校准成歌声。
type Recital struct {
	// PCM 是单声道的采样，-1 到 1。
	PCM   []float64
	Rate  int
	Words []Spoken
}

// Vocalist 由能逐字念出歌词并给出每个字时间的来源实现，extra 与 Speaker 相同。
type Vocalist interface {
	// Recite 念出 phrases，每句是分好的一个个字。
	Recite(ctx context.Context, model string, phrases [][]string, extra map[string]any) (*Recital, Usage, error)
}

// Sings 判断这种来源能不能写曲并唱歌。
func Sings(kind string) bool { return KindOf(kind).Songs }

// prompt 按音乐模型通用的写法组织：先说曲风，歌词放在 Lyrics 之下并标明段落。
func (s Song) prompt() string {
	lyrics := strings.TrimSpace(s.Lyrics)
	if !strings.HasPrefix(lyrics, "[") {
		lyrics = "[Verse]\n" + lyrics
	}
	// 一句大约唱五秒。
	seconds := min(max(5*len(strings.FieldsFunc(s.Lyrics, func(r rune) bool { return r == '\n' })), 10), 60)
	return strings.TrimSpace(s.Style) + fmt.Sprintf("\nAbout %d seconds long. The vocals start right away, without a long intro. Sing exactly the lyrics below.\n\nLyrics:\n", seconds) + lyrics
}

// Sing 实现 Singer。不允许的内容返回 200，原因写在 blockReason 或 finishReason 里。
func (p *gemini) Sing(ctx context.Context, model string, song Song) (*Sound, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, singTimeout)
	defer cancel()
	var out geminiAudio
	if err := postJSON(ctx, p.endpoint(model, "generateContent"), p.headers(), map[string]any{
		"contents": []any{map[string]any{"role": "user", "parts": []any{map[string]any{"text": song.prompt()}}}},
	}, &out); err != nil {
		return nil, Usage{}, err
	}
	reason := out.Feedback.Reason
	for _, c := range out.Candidates {
		for _, part := range c.Content.Parts {
			if part.Inline.Data == "" {
				continue // 歌词和段落说明也会作为文字返回，顺序不固定
			}
			if base64.StdEncoding.DecodedLen(len(part.Inline.Data)) > MaxSound {
				return nil, Usage{Chars: 1}, errSoundTooLarge
			}
			data, err := base64.StdEncoding.DecodeString(part.Inline.Data)
			if err != nil {
				return nil, Usage{Chars: 1}, fmt.Errorf("语音内容损坏: %w", err)
			}
			sound, err := newSound(data)
			return sound, Usage{Chars: 1}, err
		}
		if reason == "" && c.Finish != "STOP" {
			reason = c.Finish
		}
	}
	if reason != "" {
		return nil, Usage{}, errors.New("服务不肯唱这段内容：" + reason)
	}
	return nil, Usage{}, errNoSound
}
