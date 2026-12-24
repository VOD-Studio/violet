// Package voice 让 MofuBot 用语音说话。
package voice

import (
	"context"
	"encoding/json"
	"log/slog"
	"regexp"
	"slices"
	"strings"
	"sync/atomic"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/internal/settings"
)

// maxSpeech 约合一分钟。更长的内容打字更合适。
const maxSpeech = 300

// Service 作为扩展提供说话工具。
type Service struct {
	Models   *models.Service
	Settings *settings.Service
	Quota    *models.Quota
}

var _ assistant.Extension = (*Service)(nil)

// ask 匹配想听它声音的话。
var ask = regexp.MustCompile(`(发|用|来)(个|[一几]?[条段]|点)?语音|[说念读讲唱][^，。！？\s]{0,6}给[^，。！？\s]{1,3}听|听[^，。！？\s]{0,4}声音|[唱来]一?首|唱(歌|个|一?[段句下]|给|来听)|(快|再|来|你|请|继续|赶紧)唱`)

// Tools 实现 assistant.Extension。
func (s *Service) Tools(ctx context.Context, t assistant.Scope) []assistant.Tool {
	if t.AddVoice == nil || !s.Models.Ready(ctx, models.TaskSpeech) {
		return nil
	}
	var spoken atomic.Bool
	return []assistant.Tool{{
		Name: "mofu_say", Title: "发语音", Quiet: true, Last: true, Commits: true, Ask: ask,
		Description: "发一条语音，每次最多一条。对方想听你的声音、让你读一段话或说晚安时使用，偶尔也可以用在撒娇、起哄这类说出来更有感觉的时候；平时打字就好。你只会说话，唱不出旋律：对方要你唱歌时，念几句自己现编的词，别背现成的歌词；想听原曲就分享歌曲。发完这次就说完了，还有别的事要办就先办完再发。",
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
			config, err := s.Settings.Get(ctx, t.SiteID)
			if err != nil {
				return "", err
			}
			if settings.Blocked(text, config.Chat.BlockedWords) {
				return "", failure("内容含有不能发送的词")
			}
			if !spoken.CompareAndSwap(false, true) {
				return "", failure("这次已经发过一条语音")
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
				spoken.Store(false)
				slog.Warn("合成语音失败", "site", t.SiteID, "error", err)
				return "", &assistant.ToolError{Status: "error", Message: "现在说不出话，改成打字", Cause: err}
			}
			t.AddVoice(text, sound.MIME, sound.Data)
			// 同时调用了别的工具时模型还会接着写。
			return "语音会发出去。没有别的要说就只输出 [语音]，不要把说过的话再打一遍", nil
		},
	}}
}

// Of 返回人设的声线。
func Of(p persona.Persona) models.Timbre {
	hints := map[string]string{}
	for _, h := range slices.Backward(p.VoiceHints) {
		hints[h.Kind] = h.Voice
	}
	return models.Timbre{Voices: p.VoiceIDs, Hints: hints, Manner: strings.TrimSpace(p.Voice)}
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

// Context 实现 assistant.Extension。
func (s *Service) Context(context.Context, assistant.Scope) string { return "" }

// After 实现 assistant.Extension。
func (s *Service) After(context.Context, assistant.Scope, string) {}
