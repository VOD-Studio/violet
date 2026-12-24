package app

import (
	"encoding/base64"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/protocol"
)

func TestChatVoice(t *testing.T) {
	r := newChatRoom(t)
	r.site.Hello.Voice = true
	v := &vendor{fakeModel: r.model, models: []string{"acme-tts", "acme-asr"}}
	if _, err := r.app.Assistant.Models.Detect(t.Context(), r.addVendor(v)); err != nil {
		t.Fatal(err)
	}
	if got := r.routes(); got[models.TaskSpeech][0] != "acme-tts" || got[models.TaskHearing][0] != "acme-asr" {
		t.Fatalf("应自动选好语音模型：%v", got)
	}
	if v.voices[0] != "alloy" || v.voices[1] != "acme-tts:anna" {
		t.Fatalf("应找出能用的音色：%v", v.voices)
	}

	say := reply{tools: []toolUse{{"mofu_say", `{"text":"晚安呀"}`}}}
	r.model.script(say)
	r.say("小明", "说声晚安", mention)
	out := r.next()
	if !strings.HasPrefix(out.Voice, "data:audio/wav;base64,") || out.Text != "晚安呀" {
		t.Fatalf("应发出语音：%+v", out)
	}
	if got := v.voices[len(v.voices)-1]; got != "acme-tts:anna" {
		t.Fatalf("应使用选好的音色：%s", got)
	}
	r.quiet()

	// 还调用了别的工具时让模型接着写。
	r.model.script(reply{tools: []toolUse{{"mofu_time", `{}`}, say.tools[0]}}, reply{text: "[语音]"})
	r.say("小明", "现在几点，说给我听", mention)
	if out := r.next(); out.Voice == "" || out.Text != "晚安呀" {
		t.Fatalf("%+v", out)
	}
	r.quiet()

	sound := llm.Silence(1e9)
	r.model.script(reply{text: "听到了"})
	r.say("小明", "（发了语音）", func(m *protocol.ChatMessage) {
		m.Mentioned, m.Voice = true, "data:audio/wav;codecs=1;base64,"+base64.StdEncoding.EncodeToString(sound.Data)
	})
	if out := r.next(); out.Text != "听到了" {
		t.Fatalf("%+v", out)
	}
	if !strings.Contains(r.model.lastMessages(), "（发了语音）［语音内容：明天去钓鱼］") {
		t.Fatal("应听懂语音的内容")
	}
	if err := r.app.Chat.Receive(t.Context(), r.site, protocol.ChatIncoming{Room: r.room, Message: protocol.ChatMessage{ID: "bad", Sender: protocol.ChatSender{ID: "a"}, Voice: "data:audio/wav;base64,AAAA"}}); err == nil {
		t.Fatal("不是音频的内容应拒绝")
	}

	config, err := r.app.Assistant.Settings.Get(t.Context(), r.siteID)
	if err != nil {
		t.Fatal(err)
	}
	config.Limits.Voices = 1
	if err := r.app.Assistant.Settings.Save(t.Context(), r.siteID, config); err != nil {
		t.Fatal(err)
	}
	r.model.script(say, reply{text: "那我打字"})
	r.say("小明", "再说一次", mention)
	if out := r.next(); out.Text != "那我打字" || out.Voice != "" {
		t.Fatalf("超过每日上限后应改成打字：%+v", out)
	}
	r.quiet()

	// 没有声明能播放语音的网站收不到语音。
	r.site.Hello.Voice, config.Limits.Voices = false, settings.Default().Limits.Voices
	if err := r.app.Assistant.Settings.Save(t.Context(), r.siteID, config); err != nil {
		t.Fatal(err)
	}
	r.model.script(say, reply{text: "发不了语音"})
	r.say("小明", "说话", mention)
	if out := r.next(); out.Voice != "" {
		t.Fatal("不应发语音")
	}
}

func TestDetectedVoiceIsSavedOnExistingModel(t *testing.T) {
	h := newHarness(t)
	v := &vendor{fakeModel: h.model, models: []string{"acme-tts"}}
	provider := h.addVendor(v)
	service := h.app.Assistant.Models
	saved, err := service.SaveModel(t.Context(), models.Model{ProviderID: provider, Model: "acme-tts", Extra: map[string]any{"speed": 1.2, "voice": "gone"}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.Detect(t.Context(), provider); err != nil {
		t.Fatal(err)
	}
	list, err := service.Models(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	for _, m := range list {
		if m.ID == saved.ID && (m.Extra["voice"] != "acme-tts:anna" || m.Extra["speed"] != 1.2) {
			t.Fatalf("应存下能用的音色并保留其他参数：%v", m.Extra)
		}
	}
	if v.voices[0] != "gone" {
		t.Fatalf("应先试管理员填写的音色：%v", v.voices)
	}
}
