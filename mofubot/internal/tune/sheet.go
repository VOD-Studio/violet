// Package tune 把逐字念出的歌词唱成歌：按乐谱校准每个字的音高和时长，再配上伴奏。
//
// 输入是说话的录音，因此歌声就是说话的音色，不依赖会唱歌的模型。
package tune

import (
	"fmt"
	"slices"
	"strings"
	"unicode"
)

// Note 是一个音。
type Note struct {
	// Pitch 是与主音相差的半音数。
	Pitch int
	Beats float64
}

// Word 是一次发音和它唱的音，Text 为空时休止。
type Word struct {
	Text  string
	Notes []Note
}

func (w Word) beats() (sum float64) {
	for _, n := range w.Notes {
		sum += n.Beats
	}
	return sum
}

// Chord 是一小节的和弦。
type Chord struct {
	// Root 是根音与主音相差的半音数。
	Root  int
	Minor bool
}

// Sheet 是一首歌的乐谱。
type Sheet struct {
	Title string
	BPM   float64
	// Meter 是每小节的拍数。
	Meter int
	// Pickup 是第一小节之前弱起的拍数。
	Pickup float64
	Words  []Word
	// Chords 每小节一个，不够时从头循环。
	Chords []Chord
	// Phrases 把 Words 里要发音的字按句分开。
	Phrases [][]string
	// Lines 是歌词原文，用于显示。
	Lines []string
}

// Recital 返回要念的歌词，重复的句子只念一遍。
func (s Sheet) Recital() [][]string {
	var out [][]string
	for _, p := range s.Phrases {
		if !slices.ContainsFunc(out, func(v []string) bool { return slices.Equal(v, p) }) {
			out = append(out, p)
		}
	}
	return out
}

func (s Sheet) beats() (sum float64) {
	for _, w := range s.Words {
		sum += w.beats()
	}
	return sum
}

// Seconds 是唱完需要的时间，含前奏和尾奏。
func (s Sheet) Seconds() float64 {
	return (s.beats() + float64(2*s.Meter)) * 60 / s.BPM
}

// major 是大调各级与主音相差的半音数。
var major = [7]int{0, 2, 4, 5, 7, 9, 11}

// degree 返回第 n 级音，从 0 数起，可以超出一个八度。
func degree(n int) int {
	octave := n / 7
	if n%7 < 0 {
		octave--
	}
	return 12*octave + major[n-7*octave]
}

// chordOf 是大调第 n 级上的三和弦，从 1 数起。
func chordOf(n int) Chord {
	return Chord{Root: major[n-1], Minor: n == 2 || n == 3 || n == 6}
}

// notes 解析一个字的简谱：数字是音级，0 休止；' 升、, 降八度；- 延长一拍，_ 减半，. 加半。
func notes(text string) ([]Note, error) {
	var out []Note
	for _, r := range text {
		if r >= '0' && r <= '7' {
			pitch := 0
			if r != '0' {
				pitch = major[r-'1']
			}
			out = append(out, Note{Pitch: pitch, Beats: 1})
			continue
		}
		if len(out) == 0 {
			return nil, fmt.Errorf("简谱 %q 要以音开头", text)
		}
		last := &out[len(out)-1]
		switch r {
		case '\'':
			last.Pitch += 12
		case ',':
			last.Pitch -= 12
		case '-':
			last.Beats++
		case '_':
			last.Beats /= 2
		case '.':
			last.Beats *= 1.5
		default:
			return nil, fmt.Errorf("简谱 %q 里有不认识的 %q", text, r)
		}
	}
	return out, nil
}

// score 解析“字:简谱”组成的乐谱，每行一句，单独的 0 是休止。
func score(text string) (words []Word, phrases [][]string, lines []string, err error) {
	for line := range strings.Lines(text) {
		sung := ""
		var phrase []string
		for _, field := range strings.Fields(line) {
			word, tune, ok := strings.Cut(field, ":")
			if !ok {
				word, tune = "", field
			}
			list, err := notes(tune)
			if err != nil {
				return nil, nil, nil, err
			}
			words = append(words, Word{Text: word, Notes: list})
			if word != "" {
				phrase = append(phrase, word)
			}
			if sung != "" && word != "" && word[0] < unicode.MaxASCII {
				sung += " "
			}
			sung += word
		}
		if sung != "" {
			lines, phrases = append(lines, sung), append(phrases, phrase)
		}
	}
	return words, phrases, lines, nil
}
