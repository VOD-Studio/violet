package tune

import (
	"errors"
	"math"
	"math/rand/v2"
	"slices"
	"strings"
)

// ErrUnclear 表示录音里找不到能唱的字。
var ErrUnclear = errors.New("念出的歌词不够清楚，唱不成歌")

// Heard 是录音里认出的一个词。
type Heard struct {
	Text string
	Span Span
}

// spans 找出每个字在录音里的位置，找不到的留空。认出的词可能包含几个字，按字数平分。
func (s Sheet) spans(words []Heard) []Span {
	recital := s.Recital()
	expected := slices.Concat(recital...)
	found := make([]Span, len(expected))
	i := 0
	for _, w := range words {
		text := strings.Join(split(w.Text), "")
		if text == "" {
			continue
		}
		// 漏念的字最多跳过几个，对不上的词不要。
		for skipped := 0; skipped < 5 && i+skipped < len(expected); skipped++ {
			covers := prefix(expected[i+skipped:], text)
			if covers == 0 {
				continue
			}
			i += skipped
			each := (w.Span.End - w.Span.Start) / float64(covers)
			for n := range covers {
				found[i+n] = Span{w.Span.Start + float64(n)*each, w.Span.Start + float64(n+1)*each}
			}
			i += covers
			break
		}
	}
	at := map[string][]Span{}
	for _, phrase := range recital {
		at[strings.Join(phrase, " ")], found = found[:len(phrase)], found[len(phrase):]
	}
	out := make([]Span, 0, len(expected))
	for _, phrase := range s.Phrases {
		out = append(out, at[strings.Join(phrase, " ")]...)
	}
	return out
}

// prefix 返回 words 开头几个字连起来正好是 text，不是时为 0。
func prefix(words []string, text string) int {
	joined := ""
	for n, word := range words {
		if joined += word; strings.EqualFold(joined, text) {
			return n + 1
		}
		if len(joined) >= len(text) {
			break
		}
	}
	return 0
}

// Sing 按乐谱唱歌并配上伴奏。pcm 是念出 Recital 的录音，words 是从中认出的词。
func (s Sheet) Sing(pcm []float64, words []Heard) ([]float64, error) {
	spans := s.spans(words)
	if len(spans) == 0 || len(s.Chords) == 0 {
		return nil, ErrUnclear
	}
	rng := rand.New(rand.NewPCG(uint64(len(pcm)), 7)) // #nosec G404 -- 只用来让声音自然一点
	hz := track(pcm)
	key := s.key(hz)
	beat := 60 / s.BPM
	// 前奏一小节，弱起的字唱在前奏的末尾。
	downbeat := float64(s.Meter)*beat + 0.1
	length := int((downbeat + (s.beats()-s.Pickup)*beat + 3) * Rate)
	voice := make([]float64, length)

	at, previous, next, missed := downbeat-s.Pickup*beat, math.NaN(), 0, 0
	sounds := make([]syllable, len(spans))
	heard := make([]bool, len(spans))
	for i, span := range spans {
		if sounds[i], heard[i] = cut(pcm, hz, span); !heard[i] {
			missed++
		}
	}
	if missed*4 > len(spans) {
		return nil, ErrUnclear
	}
	for i, w := range s.Words {
		long := w.beats() * beat
		if w.Text == "" {
			at, previous = at+long, math.NaN()
			continue
		}
		sound, ok := sounds[next], heard[next]
		next++
		if !ok {
			at += long
			continue
		}
		from := previous
		if math.IsNaN(from) {
			from = float64(w.Notes[0].Pitch) - 1
		}
		// 下一个字的辅音占这个字的末尾，元音才能落在拍子上。
		room := long
		if i+1 < len(s.Words) && s.Words[i+1].Text != "" {
			room = max(long-min(float64(len(sounds[next].head))/Rate, 0.12), long*0.6)
		}
		sung := sound.sing(room, func(t float64) float64 {
			return hertz(float64(key) + contour(w.Notes, beat, from, t))
		}, rng)
		gain := 0.16 / max(rms(sung), 1e-4)
		head := sound.head[max(len(sound.head)-Rate*12/100, 0):]
		start := int(at * Rate)
		// 辅音和元音的比例照原来的。
		consonant := 0.16 / max(sound.level, 1e-4)
		soft := make([]float64, len(head))
		copy(soft, head)
		fade(soft, Rate/200, 0)
		for j, v := range soft {
			if k := start - len(soft) + j; k >= 0 && k < length {
				voice[k] += v * consonant
			}
		}
		for j, v := range sung {
			if k := start + j; k < length {
				voice[k] += v * gain
			}
		}
		at += long
		previous = float64(w.Notes[len(w.Notes)-1].Pitch)
	}
	voice = reverb(voice, 0.16)
	band := s.accompany(length, key, downbeat, rng)
	level := 0.055 / max(rms(band), 1e-6)
	for i := range voice {
		voice[i] += level * band[i]
	}
	master(voice)
	fade(voice, Rate/100, Rate/2)
	return voice, nil
}
