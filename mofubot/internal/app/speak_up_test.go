package app

import (
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/persona"
)

// 不用对方开口要，也会按人设的概率用语音说。
func TestChatSpeaksUp(t *testing.T) {
	const hint = "这次适合用语音"
	r := newChatRoom(t)
	r.site.Hello.Voice = true
	hinted := func(text string) bool {
		t.Helper()
		r.model.script(reply{text: "好"})
		r.say("小明", text, mention)
		r.next()
		r.quiet()
		return strings.Contains(r.model.lastMessages(), hint)
	}
	use := func(chance float64) {
		t.Helper()
		p := persona.Default()
		p.ID, p.VoiceChance = "p", &chance
		if _, err := r.app.Assistant.Personas.Save(t.Context(), p); err != nil {
			t.Fatal(err)
		}
		config, err := r.app.Assistant.Settings.Get(t.Context(), r.siteID)
		if err == nil {
			config.PersonaID = "p"
			err = r.app.Assistant.Settings.Save(t.Context(), r.siteID, config)
		}
		if err != nil {
			t.Fatal(err)
		}
	}

	use(1)
	if hinted("今天吃了火锅") {
		t.Fatal("没有语音模型时不应提示")
	}
	v := &vendor{fakeModel: r.model, models: []string{"acme-tts"}}
	if _, err := r.app.Assistant.Models.Detect(t.Context(), r.addVendor(v)); err != nil {
		t.Fatal(err)
	}
	if !hinted("今天吃了火锅") {
		t.Fatal("概率为 1 时应提示")
	}
	if hinted("帮我看看 https://a.example/x") {
		t.Fatal("要说的是链接和代码时不应提示")
	}
	use(0.000001)
	if !hinted("跟大家打个招呼吧") {
		t.Fatal("打招呼时不看概率")
	}
	if hinted("今天吃了火锅") {
		t.Fatal("概率很低时不应提示")
	}
	use(0)
	if hinted("跟大家打个招呼吧") {
		t.Fatal("设为 0 时只在对方要求时发")
	}
}

func TestVoiceChanceDefault(t *testing.T) {
	if p := persona.Default(); p.VoiceChance != nil || p.Talkative() != persona.DefaultVoiceChance {
		t.Fatal("没有设置过时应用默认概率")
	}
	high := 3.0
	if got := (persona.Persona{VoiceChance: &high}).Tidy().Talkative(); got != 1 {
		t.Fatalf("应限制在 0 到 1：%v", got)
	}
}
