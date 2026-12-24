package llm

import (
	"cmp"
	"context"
	"errors"
	"io"
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"unicode"
)

func init() {
	Register(Kind{ID: "breeze", Label: "Breeze Blue", DefaultBaseURL: "https://api.breeze.blue/v1", SpeechOnly: true, Vocal: true, CharPrice: 30,
		Help: "只提供语音合成。商用需要付费套餐，免费版以它的条款为准。", New: func(cfg ProviderConfig) (Provider, error) { return &breeze{cfg}, nil }})
}

// breeze 只会语音合成，音色是音色库里的编号。
type breeze struct{ cfg ProviderConfig }

var (
	_ Speaker     = (*breeze)(nil)
	_ Vocalist    = (*breeze)(nil)
	_ VoiceLister = (*breeze)(nil)
	_ Lister      = (*breeze)(nil)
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
	var list []Voice
	for _, from := range []struct {
		group string
		query url.Values
	}{
		{group: "自己的音色", query: url.Values{"voice_type": {"personal"}}},
		{group: "常用的公共音色", query: url.Values{"voice_type": {"default"}, "sort": {"trend"}, "language_code": {cmp.Or(language, "zh")}}},
	} {
		from.query.Set("page_size", "100")
		var out struct {
			Voices []struct {
				ID          string `json:"voice_id"`
				Name        string `json:"name"`
				Description string `json:"description"`
			} `json:"voices"`
		}
		if err := getJSON(ctx, p.cfg.BaseURL+"/voices?"+from.query.Encode(), p.headers(), &out); err != nil {
			return nil, err
		}
		for _, v := range out.Voices {
			list = append(list, Voice{ID: v.ID, Name: v.Name, Note: strings.TrimSpace(v.Description), Group: from.group})
		}
	}
	return list, nil
}

// Speak 实现 Speaker。
func (p *breeze) Speak(ctx context.Context, model, text, manner string, extra map[string]any) (*Sound, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, voiceTimeout)
	defer cancel()
	return p.sound(text, func() (*http.Response, error) {
		return withManner(manner, func(manner string) (*http.Response, error) { return p.say(ctx, model, text, manner, extra) })
	})
}

// chant 是一种语言的唱歌标记和演唱说明，说明要和歌词用同一种语言。
type chant struct {
	script          *unicode.RangeTable
	tag, how, style string
}

// chants 按顺序匹配，最后一种用于其余的语言。
var chants = []chant{
	{unicode.Hiragana, "[歌う]", "歌として歌う。はっきりしたメロディーをつけ、語尾を長く伸ばし、朗読にしない。", "曲調："},
	{unicode.Han, "[唱歌]", "用唱歌的方式唱出来，有明显的旋律起伏，尾音拖长，不要念白。", "曲风："},
	{nil, "(singing)", "Sing it as a song with a clear melody and long held notes, not as speech.", " Style: "},
}

// SingAs 实现 Vocalist。只写标记不写说明时，常常整段拖在一个音上，所以说明被拒绝时不去掉重试。
func (p *breeze) SingAs(ctx context.Context, model string, song Song, extra map[string]any) (*Sound, Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, voiceTimeout)
	defer cancel()
	how := chants[slices.IndexFunc(chants, func(c chant) bool {
		return c.script == nil || strings.ContainsFunc(song.Lyrics, func(r rune) bool { return unicode.Is(c.script, r) })
	})]
	text, manner := how.tag+" "+song.Lyrics, how.how
	if song.Style != "" {
		manner += how.style + song.Style
	}
	settings := map[string]any{"guidance_scale": 3}
	own, _ := extra["voice_settings"].(map[string]any)
	maps.Copy(settings, own)
	with := map[string]any{}
	maps.Copy(with, extra)
	with["voice_settings"] = settings
	return p.sound(text, func() (*http.Response, error) { return p.say(ctx, model, text, manner, with) })
}

func (p *breeze) say(ctx context.Context, model, text, manner string, extra map[string]any) (*http.Response, error) {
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
	return post(ctx, p.cfg.BaseURL+"/text-to-speech/"+url.PathEscape(voice)+"?output_format=mp3", p.headers(), body)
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
