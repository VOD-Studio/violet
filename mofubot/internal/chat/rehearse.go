package chat

import (
	"context"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/internal/settings"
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
	// Silent 表示在群里决定不接话，Why 是理由。
	Silent bool   `json:"silent,omitempty"`
	Why    string `json:"why,omitempty"`
}

// Rehearse 让管理员在后台用一个人设试着聊天，像真正的私聊那样回复，但不保存，也不发到网站。
func (s *Service) Rehearse(ctx context.Context, current *site.Site, p persona.Persona, lines []Line) (*Rehearsal, error) {
	if err := p.Validate(); err != nil {
		return nil, err
	}
	if err := validateLines(lines); err != nil {
		return nil, err
	}
	config, err := s.Assistant.Settings.Get(ctx, current.ID)
	if err != nil {
		return nil, err
	}
	messages := testMessages(lines)
	t := newTranscript(messages, config.Location())
	room := Room{ID: "rehearsal", Direct: true}
	said, err := s.Assistant.Speak(ctx, assistant.Speech{
		Site: current, RoomID: room.ID, Persona: &p, Rules: rules(room, config, false),
		Note:      func(p persona.Persona) string { return p.Private },
		Situation: s.situation(current.ID, "", room, config, t, len(messages), called, occasion{}), Text: lines[len(lines)-1].Text, Voice: true,
	})
	if err != nil {
		return nil, err
	}
	return rehearsed(said, t, config.Chat), nil
}

// RehearseIn 让管理员试着在群里说几句，看 MofuBot 接不接、怎么接。它会参考群里最近的对话，但不保存，也不发到网站。
func (s *Service) RehearseIn(ctx context.Context, current *site.Site, roomID string, lines []Line) (*Rehearsal, error) {
	if err := validateLines(lines); err != nil {
		return nil, err
	}
	room, err := s.room(ctx, current.ID, roomID)
	if err != nil {
		return nil, err
	}
	if room.Direct || room.Comments {
		return nil, fmt.Errorf("%w: 只能在群聊里试", ErrInvalid)
	}
	config, p, err := s.profile(ctx, current.ID, roomID)
	if err != nil {
		return nil, err
	}
	messages, err := s.recent(ctx, current.ID, roomID, contextMessages)
	if err != nil {
		return nil, err
	}
	messages = append(messages, testMessages(lines)...)
	t := newTranscript(messages, config.Location(), s.formerNames(ctx, p.Name)...)
	target, level, why := len(messages), called, "有人叫它"
	if text := lines[len(lines)-1].Text; !named(text, append([]string{p.Name}, p.Aliases...)) {
		d, err := s.consider(ctx, current, *room, p, config, t, occasion{})
		if err != nil {
			return nil, err
		}
		if why = clip(d.Why, 40); !d.speaks(messages) {
			return &Rehearsal{Texts: []string{}, Silent: true, Why: why}, nil
		}
		target, level = d.Message, overheard
	}
	reach := s.reach(current, roomID)
	said, err := s.Assistant.Speak(ctx, assistant.Speech{
		Site: current, RoomID: room.ID, Rules: rules(*room, config, false),
		Note:      func(p persona.Persona) string { return p.Group },
		Situation: s.situation(current.ID, reach.Platform, *room, config, t, target, level, occasion{}) + s.elsewhere(ctx, current.ID, *room, config) + s.recall(ctx, current.ID, *room, config, messages, target) + s.lookBack(ctx, current.ID, *room, config, messages, target) + s.learned(ctx, current.ID, *room, config.Chat, messages),
		Text:      messages[target-1].Text, Voice: reach.Voice, NoPictures: !reach.Pictures,
	})
	if err != nil {
		return nil, err
	}
	out := rehearsed(said, t, config.Chat)
	out.Why = why
	return out, nil
}

// NamedLine 是一段假设的群聊里的一句话。
type NamedLine struct {
	Name string `json:"name"`
	Text string `json:"text"`
	// Self 表示是 MofuBot 说的。
	Self bool `json:"self"`
}

// Judgement 是看完一段群聊后的判断。
type Judgement struct {
	Speak bool   `json:"speak"`
	Why   string `json:"why"`
}

// Judge 判断看完一段群聊之后会不会接话，用网站现在的人设、提示词和模型。它不保存任何内容。
func (s *Service) Judge(ctx context.Context, current *site.Site, lines []NamedLine) (*Judgement, error) {
	if len(lines) == 0 || len(lines) > maxRehearsal {
		return nil, fmt.Errorf("%w: 需要 1-%d 句话", ErrInvalid, maxRehearsal)
	}
	config, p, err := s.profile(ctx, current.ID, "")
	if err != nil {
		return nil, err
	}
	messages := make([]Message, len(lines))
	for i, v := range lines {
		if strings.TrimSpace(v.Name) == "" || strings.TrimSpace(v.Text) == "" || utf8.RuneCountInString(v.Text) > 2000 {
			return nil, fmt.Errorf("%w: 每句话需要名字和 1-2000 字的内容", ErrInvalid)
		}
		messages[i] = Message{ID: fmt.Sprintf("judge-%d", i+1), Text: v.Text, SentAt: time.Now(), Sender: protocol.ChatSender{ID: v.Name, Name: v.Name, Self: v.Self}}
	}
	d, err := s.consider(ctx, current, Room{Name: "闲聊"}, p, config, newTranscript(messages, config.Location()), occasion{})
	if err != nil {
		return nil, err
	}
	return &Judgement{Speak: d.speaks(messages), Why: clip(d.Why, 40)}, nil
}

func validateLines(lines []Line) error {
	if len(lines) == 0 || len(lines) > maxRehearsal || lines[len(lines)-1].Self {
		return fmt.Errorf("%w: 需要 1-%d 句话，最后一句由你来说", ErrInvalid, maxRehearsal)
	}
	for _, v := range lines {
		if strings.TrimSpace(v.Text) == "" || utf8.RuneCountInString(v.Text) > 2000 {
			return fmt.Errorf("%w: 每句话需要 1-2000 字", ErrInvalid)
		}
	}
	return nil
}

func testMessages(lines []Line) []Message {
	out := make([]Message, len(lines))
	for i, v := range lines {
		out[i] = Message{ID: fmt.Sprintf("rehearsal-%d", i+1), Text: v.Text, SentAt: time.Now(), Sender: protocol.ChatSender{ID: "tester", Name: tester, Self: v.Self}}
	}
	return out
}

func rehearsed(said assistant.Spoken, t transcript, config settings.Chat) *Rehearsal {
	out := &Rehearsal{Texts: []string{}, Sticker: said.Sticker, Pictures: said.Pictures}
	if said.Voice != nil {
		out.Voice, out.VoiceText, said.Text = said.Voice.Data, said.Voice.Text, strings.ReplaceAll(said.Text, voiceOnly, "")
	}
	for _, v := range t.express(said.Text, config.Split) {
		out.Texts = append(out.Texts, strings.ReplaceAll(v.text, "<@tester>", "@"+tester))
	}
	return out
}
