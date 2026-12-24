package tune

import (
	"math"
	"math/rand/v2"
	"slices"
)

// pluck 是一根拨动的弦。
func pluck(out []float64, at int, hz, gain, seconds float64, rng *rand.Rand) {
	period := Rate / hz
	size := int(period)
	line := make([]float64, size+1)
	low := 0.0
	for i := range line {
		// 先磨掉高频，接近尼龙弦。
		low += 0.45 * (rng.Float64()*2 - 1 - low)
		line[i] = low
	}
	share := period - float64(size)
	damp := math.Pow(0.001, 1/(hz*seconds))
	previous, last := 0.0, 0.0
	for i := range int(seconds * Rate) {
		if at+i >= len(out) {
			return
		}
		j := i % len(line)
		v := line[j]
		// 小数部分的延迟用插值补上，音才准。
		mixed := (1-share)*v + share*previous
		previous = v
		line[j] = damp * (0.5*mixed + 0.5*last)
		last = mixed
		if at+i >= 0 {
			out[at+i] += gain * v * min(float64(Rate)*seconds-float64(i), 600) / 600
		}
	}
}

// tone 是带几个泛音、慢慢减弱的音，用作低音和铺底。
func tone(out []float64, at int, hz, gain, seconds, attack, decay float64, partials []float64) {
	length := int(seconds * Rate)
	for i := range length {
		if at+i >= len(out) {
			return
		}
		if at+i < 0 {
			continue
		}
		t := float64(i) / Rate
		v := 0.0
		for n, p := range partials {
			v += p * math.Sin(2*math.Pi*hz*float64(n+1)*t)
		}
		out[at+i] += gain * v * min(t/attack, 1) * math.Exp(-t*decay) * min(float64(length-i)/(0.08*Rate), 1)
	}
}

// shake 是一下沙锤。
func shake(out []float64, at int, gain float64, rng *rand.Rand) {
	previous := 0.0
	for i := range Rate / 16 {
		if at+i >= len(out) || at+i < 0 {
			return
		}
		v := rng.Float64()*2 - 1
		out[at+i] += gain * (v - previous) / 2 * math.Exp(-float64(i)/(0.014*Rate)) * min(float64(i)/40, 1)
		previous = v
	}
}

// accompany 写出伴奏：前奏一小节，之后跟着和弦走，最后一个和弦自然收住。voice 是第一小节开始的时间。
func (s Sheet) accompany(length int, key int, start float64, rng *rand.Rand) []float64 {
	out := make([]float64, length)
	beat := 60 / s.BPM
	bars := len(s.Chords)
	at := func(bar int, beats float64) int {
		return int((start + (float64(bar*s.Meter)+beats)*beat) * Rate)
	}
	// 和弦的根音放在吉他的中低音区。
	base := key
	for base > 57 {
		base -= 12
	}
	for base < 46 {
		base += 12
	}
	for bar := -1; bar <= bars; bar++ {
		c := s.Chords[max(min(bar, bars-1), 0)]
		third := 4
		if c.Minor {
			third = 3
		}
		root := base + c.Root
		if root > 57 {
			root -= 12
		}
		shape := []int{0, 7, 12, 12 + third, 19}
		human := func() float64 { return 0.85 + 0.3*rng.Float64() }
		if bar == bars {
			for i, n := range shape {
				pluck(out, at(bar, 0)+i*Rate/40, hertz(float64(root+n)), 0.5*human(), 3, rng)
			}
			tone(out, at(bar, 0), hertz(float64(root-12)), 0.32, 2.4, 0.01, 1.2, []float64{1, 0.35, 0.1})
			break
		}
		long := float64(s.Meter) * beat
		for _, n := range []int{0, 7, 12 + third} {
			tone(out, at(bar, 0), hertz(float64(root+n)), 0.045, long*1.05, 0.25, 0.15, []float64{1, 0.4, 0.2, 0.1})
		}
		// 分解和弦，每半拍一个音。
		pattern := []int{0, 2, 3, 4, 3, 2, 3, 2}
		if s.Meter == 3 {
			pattern = []int{0, 2, 3, 4, 3, 2}
		}
		for i, n := range pattern {
			gain := 0.42
			if i == 0 {
				gain = 0.6
			}
			pluck(out, at(bar, float64(i)/2)+rng.IntN(Rate/150), hertz(float64(root+shape[n])), gain*human(), 1.6, rng)
		}
		if bar < 0 {
			continue
		}
		tone(out, at(bar, 0), hertz(float64(root-12)), 0.32, beat*1.8, 0.008, 1.6, []float64{1, 0.35, 0.1})
		if s.Meter == 4 {
			tone(out, at(bar, 2), hertz(float64(root-5)), 0.24, beat*1.6, 0.008, 1.8, []float64{1, 0.35, 0.1})
		}
		if s.BPM >= 84 {
			for i := range 2 * s.Meter {
				gain := 0.05
				if i%2 == 1 {
					gain = 0.1
				}
				shake(out, at(bar, float64(i)/2), gain, rng)
			}
		}
	}
	return out
}

// reverb 给干声加一点房间的回响。回声的条数少、间隔短时会有金属声。
func reverb(pcm []float64, wet float64) []float64 {
	out := make([]float64, len(pcm))
	for _, size := range []int{1213, 1291, 1381, 1471, 1549, 1621, 1693, 1759} {
		line, low := make([]float64, size), 0.0
		for i, v := range pcm {
			j := i % size
			got := line[j]
			low += 0.65 * (got - low)
			line[j] = v + 0.76*low
			out[i] += got / 8
		}
	}
	for _, size := range []int{607, 479, 373, 241} {
		line := make([]float64, size)
		for i, v := range out {
			j := i % size
			got := line[j]
			line[j] = v + 0.5*got
			out[i] = got - 0.5*line[j]
		}
	}
	for i := range out {
		out[i] = pcm[i] + wet*out[i]
	}
	return out
}

// master 把响度调到合适，只压住少数冒头的地方，免得失真。
func master(pcm []float64) {
	peaks := make([]float64, 0, len(pcm)/240+1)
	for i := 0; i < len(pcm); i += 240 {
		peak := 0.0
		for _, v := range pcm[i:min(i+240, len(pcm))] {
			peak = max(peak, math.Abs(v))
		}
		peaks = append(peaks, peak)
	}
	slices.Sort(peaks)
	gain := 0.7 / max(peaks[len(peaks)*98/100], 1e-6)
	for i, v := range pcm {
		v *= gain
		if size := math.Abs(v); size > 0.75 {
			v = math.Copysign(0.75+0.2*math.Tanh((size-0.75)/0.2), v)
		}
		pcm[i] = v
	}
}
