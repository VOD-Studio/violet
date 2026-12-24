package tune

import (
	"math"
	"math/rand/v2"
	"regexp"
	"strings"
	"unicode"
)

const (
	// 每句最多和最少的字数，太长的拆成两句。
	maxLine = 14
	// candidates 是每句旋律的备选数，取最顺的一条。
	candidates = 160
)

var (
	slow = regexp.MustCompile(`慢|困|懒|轻声|温柔|抒情|难过|伤心|忧|安静|摇篮|(?i:slow|sad|sleepy|ballad|lullaby|soft)`)
	fast = regexp.MustCompile(`快|开心|高兴|活泼|兴奋|欢|跳|元气|(?i:fast|happy|upbeat|lively|dance)`)
)

// progressions 是常用的和弦走向，每小节一个级数，最后一句另外收回主和弦。
var progressions = [][]int{{1, 5, 6, 4}, {6, 4, 1, 5}, {1, 6, 4, 5}, {4, 5, 3, 6}, {1, 3, 4, 5}}

// Compose 给歌词谱曲。同样的歌词和曲风总是得到同一首歌。
func Compose(lyrics, style string) Sheet {
	s := Sheet{BPM: 88, Meter: 4}
	switch {
	case slow.MatchString(style):
		s.BPM = 74
	case fast.MatchString(style):
		s.BPM = 108
	}
	var phrases [][]string
	for line := range strings.Lines(lyrics) {
		words := split(line)
		for pieces := (len(words) + maxLine - 1) / maxLine; pieces > 0; pieces-- {
			n := (len(words) + pieces - 1) / pieces
			phrases, words = append(phrases, words[:n]), words[n:]
		}
		if line = strings.TrimSpace(line); line != "" {
			s.Lines = append(s.Lines, line)
		}
	}
	s.Phrases = phrases
	var seed uint64 = 14695981039346656037
	for _, b := range []byte(lyrics + style) {
		seed = (seed ^ uint64(b)) * 1099511628211
	}
	rng := rand.New(rand.NewPCG(seed, 1)) // #nosec G404 -- 只用来写旋律
	loop := progressions[rng.IntN(len(progressions))]
	rhythms := map[int][]float64{}
	previous := 4
	for i, words := range phrases {
		beats := rhythms[len(words)]
		if beats == nil {
			beats = rhythm(len(words), rng)
			rhythms[len(words)] = beats
		}
		last := i == len(phrases)-1
		bars := []int{loop[2*i%len(loop)], loop[(2*i+1)%len(loop)]}
		if last {
			bars = []int{5, 1}
			if len(phrases) == 1 {
				bars = []int{4, 1}
			}
		}
		for _, bar := range bars {
			s.Chords = append(s.Chords, chordOf(bar))
		}
		var best []int
		bestScore := math.Inf(-1)
		for range candidates {
			line := walk(beats, bars, previous, i, last, rng)
			if v := grade(line, beats, bars, i, len(phrases)); v > bestScore {
				best, bestScore = line, v
			}
		}
		sum := 0.0
		for j, word := range words {
			s.Words = append(s.Words, Word{Text: word, Notes: []Note{{Pitch: degree(best[j]), Beats: beats[j]}}})
			sum += beats[j]
		}
		if rest := float64(2*s.Meter) - sum; rest > 0 {
			s.Words = append(s.Words, Word{Notes: []Note{{Beats: rest}}})
		}
		previous = best[len(best)-1]
	}
	return s
}

// split 把一句歌词拆成一次次发音：汉字和假名各算一个，小假名、长音并入前一个，其余按空格分词。
func split(line string) []string {
	var out []string
	joined := false
	for _, r := range line {
		switch {
		case strings.ContainsRune("ゃゅょぁぃぅぇぉっんャュョァィゥェォッンー", r) && len(out) > 0:
			out[len(out)-1] += string(r)
			joined = false
		case unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul):
			out = append(out, string(r))
			joined = false
		case unicode.IsLetter(r) || unicode.IsNumber(r) || r == '\'' && joined:
			if joined {
				out[len(out)-1] += string(r)
			} else {
				out = append(out, string(r))
			}
			joined = true
		default:
			joined = false
		}
	}
	return out
}

// rhythm 把 n 个字放进两小节，以半拍为单位，最后一个字拖长，句末留出换气的时间。
func rhythm(n int, rng *rand.Rand) []float64 {
	const slots = 16
	// 前面的字尽量在两小节的四分之三以内唱完。
	span := min(max(2*(n-1), 8), 12)
	if n > 7 {
		span = 12
	}
	if n-1 > span {
		span = n - 1
	}
	starts := make([]int, n)
	for i := range n - 1 {
		starts[i] = i * span / max(n-1, 1)
	}
	starts[n-1] = span
	// 偶尔提前半拍，唱起来不死板。
	for i := 1; i < n-1; i++ {
		if starts[i]-starts[i-1] >= 2 && starts[i]%2 == 0 && starts[i]%8 != 0 && rng.IntN(5) == 0 {
			starts[i]--
		}
	}
	beats := make([]float64, n)
	for i := range n - 1 {
		beats[i] = float64(starts[i+1]-starts[i]) / 2
	}
	beats[n-1] = math.Max(float64(slots-span)/2-1, 1)
	return beats
}

// tones 是和弦里的音，用音级表示，从 0 数起。
func tones(chord, note int) bool {
	d := ((note-(chord-1))%7 + 7) % 7
	return d == 0 || d == 2 || d == 4
}

// 旋律的音域，0 是主音。
const lowest, highest = -2, 7

// walk 随机走出一句旋律，重拍落在和弦音上，不用容易别扭的四级和七级长音。
func walk(beats []float64, bars []int, from, index int, last bool, rng *rand.Rand) []int {
	line := make([]int, len(beats))
	at, position := from, 0.0
	for i := range line {
		chord := bars[min(int(position/4), len(bars)-1)]
		strong := math.Mod(position, 2) == 0 || beats[i] >= 1.5
		for range 24 {
			step := []int{0, 1, -1, 1, -1, 2, -2, 2, -2, 3, -3, 4}[rng.IntN(12)]
			next := at + step
			if next < lowest || next > highest || strong && !tones(chord, next) {
				continue
			}
			if d := (next%7 + 7) % 7; !strong && (d == 3 || d == 6) && rng.IntN(3) > 0 {
				continue
			}
			at = next
			break
		}
		line[i] = at
		position += beats[i]
	}
	if last {
		// 收在主音上，取离前一个音最近的一个。
		end := 0
		if len(line) > 1 && line[len(line)-2] > 3 {
			end = 7
		}
		line[len(line)-1] = end
	} else if index%2 == 0 && (line[len(line)-1]%7+7)%7 == 0 {
		line[len(line)-1]++
		if !tones(bars[len(bars)-1], line[len(line)-1]) {
			line[len(line)-1]++
		}
	}
	return line
}

// grade 评价一句旋律好不好听：起伏自然、跳进之后回头、不老是一个音，后半首比前半首高。
func grade(line []int, beats []float64, bars []int, index, total int) float64 {
	score, position, peak, sum := 0.0, 0.0, lowest, 0
	turns := map[int]bool{}
	for i, note := range line {
		turns[note] = true
		peak = max(peak, note)
		sum += note
		if i > 0 {
			step := note - line[i-1]
			switch size := max(step, -step); {
			case size == 0:
				score -= 0.6
				if i > 1 && line[i-2] == note {
					score -= 2
				}
			case size == 1:
				score++
			case size == 2:
				score += 0.6
			case size >= 4:
				score -= 1.5
			}
			if i > 1 {
				before := line[i-1] - line[i-2]
				if (before > 2 && step > 0) || (before < -2 && step < 0) {
					score -= 1.5
				}
			}
		}
		if tones(bars[min(int(position/4), len(bars)-1)], note) {
			score += 0.4 * beats[i]
		}
		position += beats[i]
	}
	variety := float64(len(turns)) / float64(len(line))
	score = score/float64(len(line)) + 1.5*math.Min(variety, 0.7)
	// 第三句附近唱得最高。
	target := 2.0
	if total > 2 && index*4/total == 2 {
		target = 4.5
	}
	return score - 0.35*math.Abs(float64(sum)/float64(len(line))-target)
}

// harmonize 按旋律给每小节配一个和弦。
func harmonize(s Sheet) []Chord {
	bars := int(math.Ceil((s.beats() - s.Pickup) / float64(s.Meter)))
	weights := make([][12]float64, bars)
	at := -s.Pickup
	for _, w := range s.Words {
		for _, n := range w.Notes {
			if bar := int(math.Floor(at / float64(s.Meter))); bar >= 0 && bar < bars && w.Text != "" {
				weight := n.Beats
				if math.Mod(at, float64(s.Meter)) == 0 {
					weight++
				}
				weights[bar][(n.Pitch%12+12)%12] += weight
			}
			at += n.Beats
		}
	}
	chords := make([]Chord, bars)
	for i, w := range weights {
		best := math.Inf(-1)
		for _, option := range []struct {
			chord int
			bonus float64
		}{{1, 0.6}, {5, 0.4}, {4, 0.3}, {6, 0}, {2, 0}} {
			c := chordOf(option.chord)
			third := 4
			if c.Minor {
				third = 3
			}
			if v := option.bonus + w[c.Root] + w[(c.Root+third)%12] + w[(c.Root+7)%12]; v > best {
				best, chords[i] = v, c
			}
		}
	}
	if bars > 0 {
		chords[bars-1] = chordOf(1)
	}
	return chords
}
