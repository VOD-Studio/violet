// Package voice 让 MofuBot 用语音说话和唱歌。
package voice

import (
	"context"
	"encoding/json"
	"log/slog"
	mathrand "math/rand/v2"
	"regexp"
	"slices"
	"strings"
	"sync/atomic"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/cover"
	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/songbook"
	"github.com/VOD-Studio/mofubot/protocol"
)

// maxSpeech 约合一分钟。更长的内容打字更合适。
const maxSpeech = 300

// Service 作为扩展提供说话和唱歌的工具。
type Service struct {
	Models   *models.Service
	Settings *settings.Service
	Quota    *models.Quota
	Songs    *songbook.Service
	// Covers 翻唱网站提供的歌，需要在开始服务之前设置。
	Covers *cover.Service
}

var _ assistant.Extension = (*Service)(nil)

var (
	// wantsVoice 匹配可能想听它声音的话。
	wantsVoice = regexp.MustCompile(`语音|声音|[说念读讲喊叫]|(?i:voice)|声|読んで`)
	// heartfelt 匹配说出来比打字更有感觉的场合，这时不看概率。
	heartfelt = regexp.MustCompile(`问好|问候|打(个|声)?招呼|早安|早上好|午安|晚安|晚上好|叫醒|起床|喊(大家|人|他|她)|生日快乐|新年快乐|加油|鼓励|安慰|哄|难过|想哭|想你|撒娇|夸夸|(?i:good ?(morning|night))|おはよう|おやすみ`)
	// posted 匹配用文字假装发了语音的写法。
	posted = regexp.MustCompile(`[（(\[［【]\s*(发送?了)?(一?[段条])?(语音|歌声|音频)[^）)\]］】]{0,12}[）)\]］】]`)
	// unspeakable 匹配念不出来的内容。
	unspeakable = regexp.MustCompile("```|https?://|[{}<>;=]{2}|\\w+\\(\\w*\\)")
)

// speaker 念一段话并放进这次的发言，返回给模型的说明。
type speaker func(ctx context.Context, text string) (string, error)

// Tools 实现 assistant.Extension。
func (s *Service) Tools(ctx context.Context, t assistant.Scope) []assistant.Tool {
	if t.AddVoice == nil {
		return nil
	}
	// 念和唱共用一条语音，每次最多一条。
	var used atomic.Bool
	add := t.AddVoice
	t.AddVoice = func(text, mime string, data []byte) {
		used.Store(true)
		add(text, mime, data)
	}
	once := func(tool assistant.Tool) assistant.Tool {
		run := tool.Run
		tool.Run = func(ctx context.Context, args json.RawMessage) (string, error) {
			if used.Load() {
				return "", failure("这次已经发过一条语音")
			}
			return run(ctx, args)
		}
		return tool
	}
	var tools []assistant.Tool
	var say speaker
	if s.Models.Ready(ctx, models.TaskSpeech) {
		say = func(ctx context.Context, text string) (string, error) { return s.speak(ctx, t, text) }
		tools = append(tools, once(assistant.Tool{
			Name: "mofu_say", Title: "发语音", Icon: protocol.IconVoice, Last: true, Commits: true, Hint: wantsVoice, Claim: posted, Settles: true, Alone: true, Regret: "语音发不出来，先打字",
			Description: "发一条说话的语音，每次最多一条。对方想听你的声音、让你读一段话，或者打招呼、道早晚安、喊人、安慰、撒娇、起哄这类说出来更有感觉的话时使用，不用等对方开口要；当前情况提示适合时也用。其余时候打字。要你唱歌时用 mofu_sing。代码、链接和长篇内容念不出来，一律打字。发完这次就说完了，还有别的事要办就先办完再发。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"text":{"type":"string","description":"要说出口的话。像平时发语音那样一两句就好，越长对方等得越久；对方要你读长一点的内容时才写长，最多 300 字。只写能念出来的内容，不要表情符号、链接和动作描写"}},"required":["text"]}`),
			Run: func(ctx context.Context, args json.RawMessage) (string, error) {
				var in struct {
					Text string `json:"text"`
				}
				text := ""
				if json.Unmarshal(args, &in) == nil {
					text = strings.TrimSpace(in.Text)
				}
				if n := len([]rune(text)); n == 0 || n > maxSpeech {
					return "", failure("text 需要 1 到 300 字")
				}
				if unspeakable.MatchString(text) {
					return "", failure("代码和链接念不出来，改成打字发出去")
				}
				return say(ctx, text)
			},
		}))
	}
	list, err := s.Songs.For(ctx, t.Persona.ID)
	if err != nil {
		slog.Warn("读取歌单失败", "site", t.SiteID, "error", err)
	}
	voiced, songs, orders := s.Models.CanSingAs(ctx), s.Models.Ready(ctx, models.TaskSong), t.RoomID != "" && s.Covers.Takes(ctx, t.SiteID)
	if voiced || songs || orders || say != nil || len(list) > 0 {
		return append(tools, once(s.sing(t, say, list, voiced, songs, orders)))
	}
	// 发不出声音时仍然核对，免得它说已经唱过了。
	return append(tools, assistant.Tool{
		Name: "mofu_sing", Title: "唱歌或发语音", Quiet: true, Claim: posted, Settles: true, Regret: "我现在还发不了语音", Missing: "管理员还没有配置语音合成的模型",
		Hint: wantsSinging, Description: "唱歌、发语音，对方能听到声音。", Parameters: json.RawMessage(`{"type":"object"}`),
	})
}

func (s *Service) speak(ctx context.Context, t assistant.Scope, text string) (string, error) {
	config, err := s.Settings.Get(ctx, t.SiteID)
	if err != nil {
		return "", err
	}
	if settings.Blocked(text, config.Chat.BlockedWords) {
		return "", failure("内容含有不能发送的词")
	}
	release, ok, err := s.Quota.Reserve(ctx, t.SiteID, models.TaskSpeech, config.Limits.Voices, config.Today())
	if err != nil {
		return "", err
	}
	if !ok {
		return "", failure("今天的语音次数已经用完，改成打字")
	}
	defer release()
	sound, err := s.Models.Speak(ctx, models.Call{Task: models.TaskSpeech, SiteID: t.SiteID}, text, Of(t.Persona))
	if err != nil {
		slog.Warn("合成语音失败", "site", t.SiteID, "error", err)
		return "", &assistant.ToolError{Status: "error", Message: "现在说不出话，改成打字", Cause: err}
	}
	t.AddVoice(text, sound.MIME, sound.Data)
	// 同时调用了别的工具时模型还会接着写。
	return "语音会发出去。没有别的要说就只输出 [语音]，不要把说过的话再打一遍", nil
}

// Of 返回人设的声线。
func Of(p persona.Persona) models.Timbre {
	hints := map[string]string{}
	for _, h := range slices.Backward(p.VoiceHints) {
		hints[h.Kind] = h.Voice
	}
	return models.Timbre{Voices: p.VoiceIDs, Hints: hints, Like: llm.LikenessOf(p.Name, p.Voice, p.Identity), Manner: strings.TrimSpace(p.Voice)}
}

// maxSample 限制试听的长度，语音按字数收费。
const maxSample = 60

// Sample 返回试听时说的话。
func Sample(p persona.Persona) string {
	text := []rune(strings.TrimSpace(p.Greeting))
	if len(text) == 0 {
		return "你好呀，今天想聊点什么？"
	}
	return string(text[:min(len(text), maxSample)])
}

func failure(message string) error { return &assistant.ToolError{Status: "error", Message: message} }

// Context 实现 assistant.Extension，按人设的概率提示这次可以用语音说。
func (s *Service) Context(ctx context.Context, t assistant.Scope) string {
	chance := t.Persona.Talkative()
	if t.AddVoice == nil || chance <= 0 || unspeakable.MatchString(t.Text) || !s.Models.Ready(ctx, models.TaskSpeech) {
		return ""
	}
	if !heartfelt.MatchString(t.Text) && mathrand.Float64() >= chance { // #nosec G404 -- 不涉及安全
		return ""
	}
	return "这次适合用语音：要说的是一两句能念出来的话时，用 mofu_say 说出来，不要再打一遍字。对方要的是资料、链接、代码、图片或唱歌时不用。"
}

// After 实现 assistant.Extension。
func (s *Service) After(context.Context, assistant.Scope, string) {}
