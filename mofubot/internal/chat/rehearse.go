package chat

import (
	"context"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/protocol"
)

const (
	maxRehearsal = 40
	tester       = "对方"
)

// Line 是试聊里的一句话。
type Line struct {
	// Self 表示是 MofuBot 说的。
	Self bool   `json:"self"`
	Text string `json:"text"`
}

// Rehearsal 是试聊中的一次回复。
type Rehearsal struct {
	// Texts 是分开发送的几条消息。
	Texts    []string `json:"texts"`
	Sticker  string   `json:"sticker,omitempty"`
	Pictures []string `json:"pictures,omitempty"`
	// Voice 是语音，VoiceText 是它说的内容。
	Voice     string `json:"voice,omitempty"`
	VoiceText string `json:"voice_text,omitempty"`
}

// Rehearse 让管理员在后台用一个人设试着聊天，像真正的私聊那样回复，但不保存，也不发到网站。
func (s *Service) Rehearse(ctx context.Context, current *site.Site, p persona.Persona, lines []Line) (*Rehearsal, error) {
	if err := p.Validate(); err != nil {
		return nil, err
	}
	if len(lines) == 0 || len(lines) > maxRehearsal || lines[len(lines)-1].Self {
		return nil, fmt.Errorf("%w: 需要 1-%d 句话，最后一句由你来说", ErrInvalid, maxRehearsal)
	}
	config, err := s.Assistant.Settings.Get(ctx, current.ID)
	if err != nil {
		return nil, err
	}
	messages := make([]Message, len(lines))
	for i, v := range lines {
		if strings.TrimSpace(v.Text) == "" || utf8.RuneCountInString(v.Text) > 2000 {
			return nil, fmt.Errorf("%w: 每句话需要 1-2000 字", ErrInvalid)
		}
		messages[i] = Message{ID: fmt.Sprint(i + 1), Text: v.Text, SentAt: time.Now(), Sender: protocol.ChatSender{ID: "tester", Name: tester, Self: v.Self}}
	}
	t := newTranscript(messages, config.Location())
	room := Room{ID: "rehearsal", Direct: true}
	said, err := s.Assistant.Speak(ctx, assistant.Speech{
		Site: current, RoomID: room.ID, Persona: &p, Rules: rules(room, config.Widget.Enabled, false),
		Note:      func(p persona.Persona) string { return p.Private },
		Situation: s.situation(current.ID, room, config, t, len(messages), called, false), Text: lines[len(lines)-1].Text, Voice: true,
	})
	if err != nil {
		return nil, err
	}
	out := &Rehearsal{Texts: []string{}, Sticker: said.Sticker, Pictures: said.Pictures}
	if said.Voice != nil {
		out.Voice, out.VoiceText, said.Text = said.Voice.Data, said.Voice.Text, strings.ReplaceAll(said.Text, voiceOnly, "")
	}
	for _, v := range t.express(said.Text, config.Chat.Split) {
		out.Texts = append(out.Texts, strings.ReplaceAll(v.text, "<@tester>", "@"+tester))
	}
	return out, nil
}
