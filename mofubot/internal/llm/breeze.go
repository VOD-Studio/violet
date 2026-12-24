package llm

import (
	"cmp"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"strings"
	"unicode"
)

func init() {
	Register(Kind{ID: "breeze", Label: "Breeze Blue", DefaultBaseURL: "https://api.breeze.blue/v1", SpeechOnly: true, Vocal: true, Makes: true, CharPrice: 30,
		Help: "只提供语音合成。商用需要付费套餐，免费版以它的条款为准。", New: func(cfg ProviderConfig) (Provider, error) { return &breeze{cfg}, nil }})
}

// breeze 只会语音合成，音色是音色库里的编号。
type breeze struct{ cfg ProviderConfig }

var (
	_ Speaker     = (*breeze)(nil)
	_ Vocalist    = (*breeze)(nil)
	_ VoiceLister = (*breeze)(nil)
	_ Lister      = (*breeze)(nil)
	_ VoiceMaker  = (*breeze)(nil)
)

var errSpeechOnly = errors.New("这个来源只提供语音合成")

func (p *breeze) headers() map[string]string {
	return headersWith(p.cfg, map[string]string{"xi-api-key": p.cfg.APIKey})
}

// Generate 实现 Provider。
func (p *breeze) Generate(context.Context, Request, func(Delta)) (*Response, error) {
	return nil, errSpeechOnly
}

// List 实现 Lister。
func (p *breeze) List(ctx context.Context) ([]ModelInfo, error) {
	var out []struct {
		ID   string `json:"model_id"`
		Name string `json:"name"`
	}
	if err := getJSON(ctx, p.cfg.BaseURL+"/models", p.headers(), &out); err != nil {
		return nil, err
	}
	list := make([]ModelInfo, 0, len(out))
	for _, m := range out {
		use := UseOf(m.ID)
		if use != UseSpeech {
			use = UseOther
		}
		list = append(list, ModelInfo{ID: m.ID, Name: m.Name, Use: use})
	}
	return list, nil
}

// Voices 实现 Speaker。音色是编号，猜不出来，由 ListVoices 提供。
func (p *breeze) Voices(string) []string { return nil }

// ListVoices 实现 VoiceLister。音色库太大，公共音色只列出这种语言里最常用的，其余的由管理员填写编号。
func (p *breeze) ListVoices(ctx context.Context, _ string, extra map[string]any) ([]Voice, error) {
	language, _ := extra["language_code"].(string)
	list, err := p.OwnVoices(ctx)
	if err != nil {
		return nil, err
	}
	popular, _, err := p.library(ctx, url.Values{"voice_type": {"default"}, "sort": {"trend"}, "language_code": {cmp.Or(language, "zh")}})
	for i := range popular {
		popular[i].Group = "常用的公共音色"
	}
	return append(list, popular...), err
}

// library 读出音色库的一页，next 是下一页的位置，没有时为空。
func (p *breeze) library(ctx context.Context, query url.Values) (list []Voice, next string, err error) {
	query.Set("page_size", "100")
	var out struct {
		Voices []struct {
			ID          string   `json:"voice_id"`
			Name        string   `json:"name"`
			Description string   `json:"description"`
			Gender      string   `json:"gender"`
			Age         string   `json:"age"`
			Tone        []string `json:"tone"`
			Language    string   `json:"language_code"`
		} `json:"voices"`
		Next string `json:"next_page_token"`
	}
	if err := getJSON(ctx, p.cfg.BaseURL+"/voices?"+query.Encode(), p.headers(), &out); err != nil {
		return nil, "", err
	}
	for _, v := range out.Voices {
		list = append(list, Voice{ID: v.ID, Name: v.Name, Note: strings.TrimSpace(v.Description), Gender: v.Gender, Age: v.Age, Tones: v.Tone, Language: v.Language})
	}
	return list, out.Next, nil
}

// Speak 实现 Speaker。
func (p *breeze) Speak(ctx context.Context, model, text, manner string, extra map[string]any) (*Sound, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, voiceTimeout)
	defer cancel()
	return p.sound(text, func() (*http.Response, error) {
		return withManner(manner, func(manner string) (*http.Response, error) {
			return p.say(ctx, model, text, manner, extra, "?output_format=mp3")
		})
	})
}

// chants 是各种语言里让它把字念长、念平的说明，要和歌词用同一种语言，最后一种用于其余的语言。
var chants = []struct {
	script *unicode.RangeTable
	how    string
}{
	{unicode.Hiragana, "歌うように一音ずつ発声する。どの音も長く伸ばし、声は安定して豊かに、音の高さは一定に保つ。"},
	{unicode.Han, "用唱歌的方式一个字一个字地唱，每个字都拖长，声音平稳饱满，音高保持不变。"},
	{nil, "Sing it word by word. Hold every word long, with a steady full voice on one constant pitch."},
}

// reciteRate 是它合成时本来的采样率。
const reciteRate = 24000

// Recite 实现 Vocalist。它不认旋律，只负责用这个音色把每个字念长。字之间留空格，返回的时间才会逐字给出。
func (p *breeze) Recite(ctx context.Context, model string, phrases [][]string, extra map[string]any) (*Recital, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, voiceTimeout)
	defer cancel()
	lines := make([]string, len(phrases))
	for i, words := range phrases {
		lines[i] = strings.Join(words, " ")
	}
	text := strings.Join(lines, "\n")
	how := chants[len(chants)-1].how
	for _, c := range chants {
		if c.script != nil && strings.ContainsFunc(text, func(r rune) bool { return unicode.Is(c.script, r) }) {
			how = c.how
			break
		}
	}
	settings := map[string]any{"guidance_scale": 2}
	own, _ := extra["voice_settings"].(map[string]any)
	maps.Copy(settings, own)
	delete(settings, "speed") // 快慢由乐谱决定
	with := maps.Clone(extra)
	if with == nil {
		with = map[string]any{}
	}
	with["voice_settings"] = settings
	resp, err := p.say(ctx, model, text, how, with, "/with-timestamps?output_format=pcm_24000")
	if err != nil {
		return nil, Usage{}, err
	}
	defer func() { _ = resp.Body.Close() }()
	var out struct {
		Audio []byte `json:"audio_base64"`
		Words []struct {
			Word  string  `json:"word"`
			Start float64 `json:"start"`
			End   float64 `json:"end"`
		} `json:"word_timestamps"`
	}
	usage := Usage{Chars: billedChars(text)}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 2*MaxSound)).Decode(&out); err != nil {
		return nil, usage, fmt.Errorf("读取念出的歌词失败: %w", err)
	}
	r := &Recital{PCM: make([]float64, len(out.Audio)/2), Rate: reciteRate}
	for i := range r.PCM {
		r.PCM[i] = float64(int16(binary.LittleEndian.Uint16(out.Audio[2*i:]))) / 32768 // #nosec G115 -- 采样本来就是有符号的
	}
	for _, w := range out.Words {
		r.Words = append(r.Words, Spoken{Text: w.Word, Start: w.Start, End: w.End})
	}
	if len(r.PCM) == 0 {
		return nil, usage, errNoSound
	}
	return r, usage, nil
}

// say 请求合成，how 是地址里音色之后的部分。
func (p *breeze) say(ctx context.Context, model, text, manner string, extra map[string]any, how string) (*http.Response, error) {
	voice, _ := extra["voice"].(string)
	if voice == "" {
		return nil, errors.New("还没有选择音色")
	}
	body := map[string]any{"model_id": model, "text": text}
	if manner != "" {
		body["instructions"] = manner
	}
	// 对方拒绝不认识的字段，音色已经写在地址里。
	body = withExtra(body, extra)
	delete(body, "voice")
	return post(ctx, p.cfg.BaseURL+"/text-to-speech/"+url.PathEscape(voice)+how, p.headers(), body)
}

// sound 读出合成结果，text 用于计费。
func (p *breeze) sound(text string, ask func() (*http.Response, error)) (*Sound, Usage, error) {
	resp, err := ask()
	if err != nil {
		return nil, Usage{}, err
	}
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(io.LimitReader(resp.Body, MaxSound+1))
	if err != nil {
		return nil, Usage{}, err
	}
	sound, err := newSound(data)
	return sound, Usage{Chars: billedChars(text)}, err
}

// billedChars 按它的规则计算计费字符：中日韩文字每个算两个。
func billedChars(text string) (n int) {
	for _, r := range text {
		n++
		if unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul) {
			n++
		}
	}
	return n
}
