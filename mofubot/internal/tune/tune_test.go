package tune

import (
	"errors"
	"math"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"
)

// chant 假装逐字念歌词：每个字一段音高飘忽的元音，前面带一点气声，字与字之间停顿。
func chant(phrases [][]string, hz float64) (pcm []float64, words []Heard) {
	rng := rand.New(rand.NewPCG(1, 2))
	phase := 0.0
	for _, phrase := range phrases {
		for i, word := range phrase {
			start := float64(len(pcm)) / Rate
			for range Rate / 20 {
				pcm = append(pcm, 0.02*(rng.Float64()*2-1))
			}
			length := Rate * 45 / 100
			for n := range length {
				x := float64(n) / float64(length)
				// 像声调一样先降后升。
				phase += 2 * math.Pi * hz * math.Pow(2, (3*math.Cos(2*math.Pi*x)+float64(i%3))/12) / Rate
				v := 0.0
				for k := 1; k <= 12; k++ {
					v += math.Sin(float64(k)*phase) / float64(k)
				}
				pcm = append(pcm, 0.2*v*min(x*20, 1, (1-x)*10))
			}
			words = append(words, Heard{word, Span{start, float64(len(pcm)) / Rate}})
			pcm = append(pcm, make([]float64, Rate/12)...)
		}
	}
	return pcm, words
}

func TestKnownSongsFitTheBar(t *testing.T) {
	for _, title := range Titles() {
		s, ok := Find("《" + title + "》")
		if !ok {
			t.Fatalf("应会唱 %s", title)
		}
		if bars := s.beats() / float64(s.Meter); bars != math.Trunc(bars) || len(s.Chords) == 0 || s.Seconds() > 60 {
			t.Errorf("%s 的拍数不对：%v 小节，%v 秒", title, bars, s.Seconds())
		}
		if got := slices.Concat(s.Phrases...); len(got) == 0 || len(s.Lines) != len(s.Phrases) {
			t.Errorf("%s 的歌词没有分好句", title)
		}
	}
	if _, ok := Find("silent night"); !ok {
		t.Error("别的叫法也要认得")
	}
	for _, title := range []string{"", "雨爱"} {
		if _, ok := Find(title); ok {
			t.Errorf("不会唱 %q", title)
		}
	}
}

func TestScoreRejectsBadNotation(t *testing.T) {
	for _, text := range []string{"啊:'1", "啊:1x"} {
		if _, _, _, err := score(text); err == nil {
			t.Errorf("%q 应报错", text)
		}
	}
}

func TestComposeFollowsTheLyrics(t *testing.T) {
	lyrics := "窗外的雨轻轻落下\n想念在夜里发芽\nla la la\n就让雨声替我说话"
	s := Compose(lyrics, "慢慢的抒情歌")
	if again := Compose(lyrics, "慢慢的抒情歌"); !slices.EqualFunc(s.Words, again.Words, func(a, b Word) bool { return slices.Equal(a.Notes, b.Notes) }) {
		t.Error("同样的歌词应谱出同样的旋律")
	}
	if fast := Compose(lyrics, "轻快"); s.BPM >= fast.BPM {
		t.Error("快慢应跟着曲风")
	}
	if s.beats() != 32 || len(s.Chords) != 8 || len(s.Lines) != 4 || !slices.Equal(s.Phrases[2], []string{"la", "la", "la"}) {
		t.Fatalf("每句应占两小节：%v 拍 %+v", s.beats(), s)
	}
	last := s.Words[len(s.Words)-1]
	if last.Text == "" {
		last = s.Words[len(s.Words)-2]
	}
	if last.Notes[0].Pitch%12 != 0 {
		t.Errorf("应收在主音上：%+v", last)
	}
	if long := Compose(strings.Repeat("啊", 40), ""); slices.ContainsFunc(long.Phrases, func(p []string) bool { return len(p) > maxLine }) {
		t.Error("太长的句子要拆开")
	}
	if got := split("きゃっと、don't 停！"); !slices.Equal(got, []string{"きゃっ", "と", "don't", "停"}) {
		t.Errorf("分字不对：%q", got)
	}
}

// 每个字都要落在乐谱的音高上，不管念的时候是什么声调。
func TestVoiceLandsOnTheNotes(t *testing.T) {
	pcm, words := chant([][]string{{"长", "亭", "外"}}, 220)
	hz := track(pcm)
	for i, w := range words {
		s, ok := cut(pcm, hz, w.Span)
		if !ok {
			t.Fatalf("第 %d 个字没有找到能唱的部分", i)
		}
		for _, target := range []float64{185, 247, 370} {
			sung := s.sing(1.2, func(float64) float64 { return target }, rand.New(rand.NewPCG(3, 4)))
			if len(sung) != int(1.2*Rate) {
				t.Fatalf("长度应按乐谱：%d", len(sung))
			}
			if got := median(trackWithin(sung, minHz, maxHz)); math.Abs(midi(got)-midi(target)) > 0.3 {
				t.Errorf("第 %d 个字应唱到 %v 赫兹，实际 %v", i, target, got)
			}
		}
	}
}

func TestSing(t *testing.T) {
	s, _ := Find("生日快乐")
	// 四句词一样，只念一遍。
	if len(s.Recital()) != 1 {
		t.Fatalf("重复的句子只念一遍：%q", s.Recital())
	}
	pcm, words := chant(s.Recital(), 230)
	// 认出的词可能把两个字合在一起，也会带上标点。
	words[4] = Heard{"快乐。", Span{words[4].Span.Start, words[5].Span.End}}
	words = append(words[:5], Heard{"！", Span{0, 0.1}})
	sung, err := s.Sing(pcm, words)
	if err != nil {
		t.Fatal(err)
	}
	if got := float64(len(sung)) / Rate; math.Abs(got-s.Seconds()) > 4 {
		t.Errorf("时长不对：%v 秒，乐谱 %v 秒", got, s.Seconds())
	}
	peak := 0.0
	for _, v := range sung {
		peak = max(peak, math.Abs(v))
	}
	if peak < 0.5 || peak > 0.96 {
		t.Errorf("响度不合适：%v", peak)
	}
	if _, err := s.Sing(make([]float64, 3*Rate), words); !errors.Is(err, ErrUnclear) {
		t.Errorf("没有声音时应说明：%v", err)
	}
	if _, err := s.Sing(pcm, nil); !errors.Is(err, ErrUnclear) {
		t.Errorf("没有认出字时应说明：%v", err)
	}
}
