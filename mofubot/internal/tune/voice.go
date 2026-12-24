package tune

import (
	"math"
	"math/rand/v2"
	"slices"
)

// Rate 是录音和成品的采样率。
const Rate = 24000

// Span 是一个字在录音里的起止时间，单位秒。
type Span struct{ Start, End float64 }

const (
	frame = Rate / 200 // 每 5 毫秒算一次音高
	// 人声音高的范围。
	minHz, maxHz = 75, 700
)

// track 逐帧估计音高，没有声带振动的帧为 0。
func track(pcm []float64) []float64 {
	hz := trackWithin(pcm, minHz, maxHz)
	middle := median(hz)
	if middle == 0 {
		return hz
	}
	// 同一个人说话很少超出上下七八个半音，按这个范围再找一遍，免得认高或认低八度。
	return trackWithin(pcm, max(middle/1.6, minHz), min(middle*1.7, maxHz))
}

// median 返回有音高的帧的中位数，都没有时为 0。
func median(hz []float64) float64 {
	voiced := slices.DeleteFunc(slices.Clone(hz), func(v float64) bool { return v == 0 })
	if len(voiced) == 0 {
		return 0
	}
	slices.Sort(voiced)
	return voiced[len(voiced)/2]
}

func trackWithin(pcm []float64, low, high float64) []float64 {
	// 先降到一半的采样率，音高只需要低频。
	half := make([]float64, len(pcm)/2)
	for i := range half {
		half[i] = (pcm[2*i] + pcm[2*i+1]) / 2
	}
	const rate, window = Rate / 2, Rate / 2 * 35 / 1000
	shortest, longest := int(rate/high), int(rate/low)
	type guess struct{ lag, value float64 }
	frames := len(pcm) / frame
	guesses := make([][]guess, frames)
	for f := range frames {
		start := f*frame/2 - window/2
		if start < 0 || start+window+longest+1 >= len(half) {
			continue
		}
		base := half[start : start+window]
		energy := 0.0
		for _, v := range base {
			energy += v * v
		}
		if energy/window < 1e-6 {
			continue
		}
		other := 0.0
		for _, v := range half[start+shortest-1 : start+shortest-1+window] {
			other += v * v
		}
		scores := make([]float64, longest+2)
		for lag := shortest - 1; lag <= longest+1 && start+lag+window < len(half); lag++ {
			shifted := half[start+lag : start+lag+window]
			sum := 0.0
			for i, v := range base {
				sum += v * shifted[i]
			}
			scores[lag] = sum / math.Sqrt(energy*other+1e-9)
			other += half[start+lag+window]*half[start+lag+window] - half[start+lag]*half[start+lag]
		}
		for lag := shortest; lag <= longest; lag++ {
			a, b, c := scores[lag-1], scores[lag], scores[lag+1]
			if b < 0.45 || b < a || b < c {
				continue
			}
			shift := 0.0
			if d := a - 2*b + c; d < 0 {
				shift = (a - c) / (2 * d)
			}
			// 长的周期总是和短的一样像，稍微偏向短的，免得低八度。
			guesses[f] = append(guesses[f], guess{float64(lag) + shift, b - 0.06*float64(lag)/float64(longest)})
		}
		slices.SortFunc(guesses[f], func(a, b guess) int { return int(math.Copysign(1, b.value-a.value)) })
		guesses[f] = guesses[f][:min(len(guesses[f]), 6)]
	}
	// 在相邻的帧之间选变化最小的一条路。
	out := make([]float64, frames)
	costs, from := make([][]float64, frames), make([][]int, frames)
	flush := func(end int) {
		if end < 0 || len(guesses[end]) == 0 {
			return
		}
		at := 0
		for i, v := range costs[end] {
			if v < costs[end][at] {
				at = i
			}
		}
		for f := end; f >= 0 && len(guesses[f]) > 0; f-- {
			out[f] = rate / guesses[f][at].lag
			at = from[f][at]
		}
	}
	for f := range frames {
		costs[f], from[f] = make([]float64, len(guesses[f])), make([]int, len(guesses[f]))
		for i, g := range guesses[f] {
			best := 0.0
			if f > 0 && len(guesses[f-1]) > 0 {
				best = math.Inf(1)
				for j, p := range guesses[f-1] {
					if v := costs[f-1][j] + 2.5*math.Abs(math.Log2(g.lag/p.lag)); v < best {
						best, from[f][i] = v, j
					}
				}
			}
			costs[f][i] = best + 1 - g.value
		}
		if len(guesses[f]) == 0 {
			flush(f - 1)
		}
	}
	flush(frames - 1)
	return out
}

func rms(pcm []float64) float64 {
	if len(pcm) == 0 {
		return 0
	}
	sum := 0.0
	for _, v := range pcm {
		sum += v * v
	}
	return math.Sqrt(sum / float64(len(pcm)))
}

// syllable 是录音里的一个字：开头不带音高的辅音，和后面能唱的部分。
type syllable struct {
	head []float64
	body []float64
	// marks 是 body 里每个周期的位置，periods 是对应的周期长度。
	marks   []int
	periods []float64
	level   float64
}

// cut 从录音里取出一个字，没有能唱的部分时返回 false。
func cut(pcm, hz []float64, span Span) (syllable, bool) {
	first, last := int(span.Start*Rate), min(int(span.End*Rate), len(pcm))
	if last-first < Rate/50 {
		return syllable{}, false
	}
	peak := 0.0
	for i := first; i+frame <= last; i += frame {
		peak = max(peak, rms(pcm[i:i+frame]))
	}
	loud := func(f int, ratio float64) bool {
		return (f+1)*frame <= len(pcm) && rms(pcm[f*frame:(f+1)*frame]) > peak*ratio
	}
	// 找最长的一段有音高的部分，中间断开几帧也算连着。
	from, to := 0, 0
	for f, end := first/frame, min(last/frame, len(hz)); f < end; f++ {
		if hz[f] == 0 || !loud(f, 0.06) {
			continue
		}
		stop, gap := f, 0
		for g := f; g < end && gap < 8; g++ {
			if hz[g] > 0 && loud(g, 0.06) {
				stop, gap = g+1, 0
			} else {
				gap++
			}
		}
		if stop-f > to-from {
			from, to = f, stop
		}
		f = stop
	}
	if to-from < 8 {
		return syllable{}, false
	}
	begin := from
	for begin > first/frame && from-begin < 36 && loud(begin-1, 0.03) {
		begin--
	}
	s := syllable{head: pcm[begin*frame : from*frame], body: pcm[from*frame : min(to*frame, len(pcm))]}
	s.level = rms(s.body)
	period := func(at int) float64 {
		f := min(from+at/frame, to-1)
		for d := range to - from {
			if f-d >= from && hz[f-d] > 0 {
				return Rate / hz[f-d]
			}
			if f+d < to && hz[f+d] > 0 {
				return Rate / hz[f+d]
			}
		}
		return Rate / 200
	}
	s.mark(period)
	return s, len(s.marks) >= 4
}

// mark 找出每个周期的位置：从最响的地方往两边走，每次取与上一个周期最像的位置，拼接时相位才对得上。
func (s *syllable) mark(period func(at int) float64) {
	loudest := 0
	for i, v := range s.body {
		if v > s.body[loudest] {
			loudest = i
		}
	}
	alike := func(a, b, half int) float64 {
		sum, x, y := 0.0, 1e-9, 1e-9
		for i := -half; i <= half; i++ {
			if a+i < 0 || b+i < 0 || a+i >= len(s.body) || b+i >= len(s.body) {
				continue
			}
			u, v := s.body[a+i], s.body[b+i]
			sum, x, y = sum+u*v, x+u*u, y+v*v
		}
		return sum / math.Sqrt(x*y)
	}
	walk := func(way int) (out []int) {
		for at := loudest; ; {
			p := period(at)
			best, found := math.Inf(-1), -1
			for d := int(p * 0.88); d <= int(p*1.12)+1; d++ {
				next := at + way*d
				if next < 0 || next >= len(s.body) {
					break
				}
				if v := alike(at, next, int(p*0.6)); v > best {
					best, found = v, next
				}
			}
			if found < 0 {
				return out
			}
			out = append(out, found)
			at = found
		}
	}
	before := walk(-1)
	slices.Reverse(before)
	s.marks = append(append(before, loudest), walk(1)...)
	s.periods = make([]float64, len(s.marks))
	for i := range s.marks {
		low, high := max(i-1, 0), min(i+1, len(s.marks)-1)
		s.periods[i] = float64(s.marks[high]-s.marks[low]) / float64(max(high-low, 1))
	}
}

// bands 把声音分成低频和高频两部分。
func bands(pcm []float64) (low, high []float64) {
	const half, edge = 48, 3600.0 / Rate
	var taps [2*half + 1]float64
	sum := 0.0
	for i := range taps {
		x := float64(i - half)
		v := 2 * edge
		if x != 0 {
			v = math.Sin(2*math.Pi*edge*x) / (math.Pi * x)
		}
		taps[i] = v * (0.5 + 0.5*math.Cos(math.Pi*x/(half+1)))
		sum += taps[i]
	}
	low, high = make([]float64, len(pcm)), make([]float64, len(pcm))
	for i := range pcm {
		v := 0.0
		for j, tap := range taps {
			if k := i + j - half; k >= 0 && k < len(pcm) {
				v += tap * pcm[k]
			}
		}
		low[i] = v / sum
		high[i] = pcm[i] - low[i]
	}
	return low, high
}

// contour 返回一个字里 t 秒时的音高，单位是半音。
func contour(list []Note, beat float64, from float64, t float64) float64 {
	const glide = 0.1
	start := 0.0
	for i, n := range list {
		long := n.Beats * beat
		if t < start+long || i == len(list)-1 {
			pitch, since := float64(n.Pitch), t-start
			if since < glide {
				// 从前一个音滑过来，跨得太远时只滑最后三个半音。
				gap := max(min(from-pitch, 3), -3)
				x := max(since, 0) / glide
				pitch += gap * (1 - x*x*(3-2*x))
			}
			if since > 0.28 && long > 0.5 {
				depth := 0.28 * min((since-0.28)/0.35, 1)
				pitch += depth * math.Sin(2*math.Pi*5.4*(since-0.28))
			}
			return pitch
		}
		start += long
		from = float64(n.Pitch)
	}
	return 0
}

// sing 把一个字唱成给定的长度，pitch 返回某一时刻的频率。
func (s syllable) sing(seconds float64, pitch func(t float64) float64, rng *rand.Rand) []float64 {
	length := int(seconds * Rate)
	out, weight := make([]float64, length), make([]float64, length)
	source := float64(len(s.body))
	// 字头和字尾照原来的速度，只拉长中间，咬字才清楚。
	head, tail := min(0.07*Rate, source*0.25), min(0.1*Rate, source*0.3)
	warp := func(t float64) float64 {
		target := float64(length)
		if target < (head+tail)*1.3 {
			return t / target * source
		}
		switch {
		case t < head:
			return t
		case t > target-tail:
			return source - (target - t)
		}
		return head + (t-head)/(target-head-tail)*(source-head-tail)
	}
	low, high := bands(s.body)
	for i, v := range high {
		low[i] += 0.55 * v
		high[i] = 0.8 * v
	}
	near, drift, wander := 0, 0, 0.0
	slowed := float64(length) > source*1.3
	for t := 0.0; t < float64(length); {
		at := warp(t)
		for near+1 < len(s.marks) && math.Abs(float64(s.marks[near+1])-at) <= math.Abs(float64(s.marks[near])-at) {
			near++
		}
		// 保留说话时每个周期细小的长短变化，再加一点慢慢的游移，太准反而像机器。
		around := 0.0
		first, last := max(near-4, 0), min(near+4, len(s.marks)-1)
		for _, p := range s.periods[first : last+1] {
			around += p / float64(last-first+1)
		}
		wander = 0.985*wander + 0.02*rng.NormFloat64()
		wanted := Rate / pitch(t/Rate) * math.Pow(2, wander/12) * max(min(s.periods[near]/around, 1.02), 0.98)
		pick := near
		if slowed && t > head && t < float64(length)-tail {
			// 反复用同一个周期会有机器声，在附近慢慢游走。
			if rng.IntN(3) == 0 {
				drift = max(min(drift+rng.IntN(3)-1, 4), -4)
			}
			pick = max(min(near+drift, len(s.marks)-1), 0)
		}
		// 窗口取原周期和目标周期之间，升降很多时也不会听出两个音高。
		s.paste(out, weight, low, s.marks[pick], int(math.Round(t)), int(min((s.periods[pick]+wanted)/2, 1.25*s.periods[pick])))
		t += wanted
	}
	for i := range out {
		if weight[i] > 1 {
			out[i] /= weight[i]
		}
	}
	// 高频大半是气声，全按音高重复会变成电音，另一半一小段一小段地错开叠加。
	const grain = Rate * 12 / 1000
	breath, weight := make([]float64, length), make([]float64, length)
	for t := 0; t < length+grain; t += grain / 2 {
		s.paste(breath, weight, high, int(warp(float64(min(t, length))))+rng.IntN(grain/2)-grain/4, t, grain)
	}
	for i := range out {
		if weight[i] > 1 {
			breath[i] /= weight[i]
		}
		out[i] += breath[i]
	}
	fade(out, Rate/250, min(Rate*6/100, length/4))
	return out
}

// paste 把 band 里 mark 附近的一段加窗后叠加到 out 的 center 处，响度往整个字的平均靠。
func (s syllable) paste(out, weight, band []float64, mark, center, half int) {
	local := rms(s.body[max(min(mark-half, len(s.body)-1), 0):max(min(mark+half, len(s.body)), 0)])
	gain := math.Pow(s.level/max(local, s.level*0.2), 0.6)
	for i := -half; i <= half; i++ {
		from, to := mark+i, center+i
		if from < 0 || from >= len(band) || to < 0 || to >= len(out) {
			continue
		}
		w := 0.5 + 0.5*math.Cos(math.Pi*float64(i)/float64(half))
		out[to] += w * gain * band[from]
		weight[to] += w
	}
}

func fade(pcm []float64, in, out int) {
	for i := range min(in, len(pcm)) {
		pcm[i] *= float64(i) / float64(in)
	}
	for i := range min(out, len(pcm)) {
		pcm[len(pcm)-1-i] *= float64(i) / float64(out)
	}
}

func hertz(midi float64) float64 { return 440 * math.Pow(2, (midi-69)/12) }

func midi(hz float64) float64 { return 69 + 12*math.Log2(hz/440) }

// key 选一个调，让整首歌落在这个嗓音最舒服的高度，返回主音的 MIDI 编号。
func (s Sheet) key(hz []float64) int {
	middle := median(hz)
	if middle == 0 {
		return 60
	}
	sum, beats := 0.0, 0.0
	for _, w := range s.Words {
		if w.Text == "" {
			continue
		}
		for _, n := range w.Notes {
			sum += float64(n.Pitch) * n.Beats
			beats += n.Beats
		}
	}
	// 唱歌比说话稍高一点。
	return int(math.Round(midi(middle) + 1.5 - sum/max(beats, 1)))
}
