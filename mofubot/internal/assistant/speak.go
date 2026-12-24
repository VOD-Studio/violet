package assistant

import (
	"cmp"
	"context"
	"encoding/base64"
	"encoding/json"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/protocol"
)

// Speech 是一次聊天窗口之外的发言，例如在网站的聊天室里。
type Speech struct {
	Site   *site.Site
	RoomID string
	// Speaker 是要回应的人，没有具体的人时为空。
	Speaker Speaker
	// Persona 替换网站选用的人设，用于试聊还没有保存的人设，通常为空。
	Persona *persona.Persona
	// Mood 是心情属于谁，见 mood.Key，留空时用网站的。
	Mood string
	// Watch 在回答有进展时调用，steps 是到目前为止的过程，text 是已经写出的部分。通常为空。
	Watch func(steps []protocol.Step, text string)
	// Rules 说明所处的场景与输出要求，对同一场景保持不变。
	Rules string
	// Note 从人设里取出这个场合的补充要求，为空时不使用。
	Note func(persona.Persona) string
	// Situation 是这一次的情况，包含需要回应的内容。
	Situation string
	// Text 是触发发言的文本，供扩展判断相关性。
	Text string
	// Called 表示对方在叫它，而不是它主动接话。
	Called bool
	// Images 是需要直接给模型看的图片，使用 data URL。模型不能看图时不要提供。
	Images []string
	// NoPictures 表示这里不能发图片。
	NoPictures bool
	// Voice 表示这里可以发语音。
	Voice bool
	// Cards 表示这里可以用卡片分享网站的内容。
	Cards bool
	// Own 决定能使用哪些以 MofuBot 账号执行的功能，为空时都不能使用。
	Own func(protocol.Function) bool
	// MessageID 是正在回应的消息，过后才有结果的事用它引用原话，没有明确回应谁时为空。
	MessageID string
	// Asker 指向提出要求的消息，为空时不能代办任何事情。
	Asker *protocol.ChatAsker
	// Admin 表示提出要求的人是网站管理员。
	Admin bool
	// Commit 在发布或请人确认之前调用，返回 false 时不再继续。在那之后不应再打断这次发言。
	Commit func() bool
	// Once 表示最多成功发布一次，网站拒绝后可以修改再试。
	Once bool
}

// Publication 是一次以 MofuBot 账号执行的发布。
type Publication struct {
	Function  string
	Arguments json.RawMessage
	// Status 是 ok、error 或 unknown。
	Status string
}

// Spoken 是一次发言的结果。
type Spoken struct {
	Text string
	// Sticker 是附带的表情，格式同 Extra.Sticker。
	Sticker string
	// Pictures 是生成的图片，使用 data URL。
	Pictures []string
	// Voice 是要说的一段话，没有时为 nil。
	Voice *Voice
	// Cards 是要分享的内容。
	Cards []protocol.ChatCard
	// Steps 是展示给对方看的过程。
	Steps []protocol.Step
	// Published 是这次用 MofuBot 的账号发布的内容。
	Published []Publication

	finished func(ctx context.Context, reply string)
}

// Delivered 在这次发言真正发出之后调用一次，让扩展做后续处理。
func (s Spoken) Delivered(ctx context.Context) {
	if s.finished != nil {
		s.finished(ctx, s.Text)
	}
}

// Voice 是一段语音与它说的内容。
type Voice struct {
	Text string
	// Data 使用 data URL。
	Data string
}

const maxCards = 3

// Speak 以访客权限组织一次发言。
//
// 聊天室里的人不止一个，因此只使用公开内容，不读取任何人的记忆，
// 也不提供要在页面上执行的操作。提出要求的人要办的事由网站在聊天室里请本人确认。
func (a *Assistant) Speak(ctx context.Context, s Speech) (Spoken, error) {
	config, err := a.Settings.Get(ctx, s.Site.ID)
	if err != nil {
		return Spoken{}, err
	}
	var p persona.Persona
	if s.Persona != nil {
		p = *s.Persona
	} else if p, err = a.Personas.Get(ctx, config.PersonaID); err != nil {
		return Spoken{}, err
	}
	overview, err := a.Knowledge.Overview(ctx, s.Site.ID)
	if err != nil {
		return Spoken{}, err
	}
	owner := "room:" + s.RoomID
	r := &run{Assistant: a, turn: newTurn("", func() {}), req: Request{Site: s.Site, Owner: owner, Text: s.Text}, settings: config, persona: p, own: s.Own, asker: s.Asker, askerAdmin: s.Admin, commit: s.Commit, once: s.Once, called: s.Called, watch: s.Watch}
	r.scope = Scope{SiteID: s.Site.ID, Owner: owner, Admin: s.Admin, Persona: p, Text: s.Text,
		SetSticker: r.setSticker, Room: true, RoomID: s.RoomID, MessageID: s.MessageID, Speaker: s.Speaker}
	if !s.NoPictures {
		r.scope.AddPicture = func(_ context.Context, mime string, data []byte) error {
			r.mu.Lock()
			defer r.mu.Unlock()
			r.drawn = append(r.drawn, dataURL(mime, data))
			return nil
		}
	}
	var voice *Voice
	if s.Voice {
		r.scope.AddVoice = func(text, mime string, data []byte) { voice = &Voice{Text: text, Data: dataURL(mime, data)} }
	}
	situation := s.Situation
	if s.Called {
		// 只在有人找它时介入，旁听到的话不是对它说的。
		if reply := r.intercept(ctx); reply != "" {
			return Spoken{Text: strings.TrimSpace(reply), Sticker: r.extra.Sticker, finished: r.finished}, nil
		}
		if r.scope.Text != s.Text {
			situation += "\n要回应的话请按这样理解：" + r.scope.Text
		}
	}
	functions, err := r.functions(ctx)
	if err != nil {
		return Spoken{}, err
	}
	functions = slices.DeleteFunc(functions, func(f protocol.Function) bool {
		return f.Target == protocol.TargetPage || (f.Risk != protocol.RiskRead && !f.Own && r.asker == nil)
	})
	toolbox := r.toolbox(ctx, functions)
	if s.Cards && len(s.Site.Hello.Cards) > 0 {
		toolbox = append(toolbox, r.cardTool())
	}

	if line := a.Moods.Line(ctx, cmp.Or(s.Mood, s.Site.ID), p); line != "" {
		situation = line + "\n" + situation
	}
	if notes := r.notes(ctx); len(notes) > 0 {
		situation = strings.Join(notes, "\n") + "\n" + situation
	}
	note := ""
	if s.Note != nil {
		note = sceneNote(s.Note(p))
	}
	system := PersonaPrompt(p) + note + sitePrompt(s.Site.Hello, overview, r.hidden) + s.Rules
	message := llm.Message{Role: llm.RoleUser}
	for _, image := range s.Images {
		message.Parts = append(message.Parts, llm.Part{Image: image})
	}
	message.Parts = append(message.Parts, llm.Part{Text: situation})
	started := time.Now()
	text, err := r.converse(ctx, system, []llm.Message{message}, toolbox)
	r.saveTrace(ctx, started, text, err)
	text = r.linked(text)
	r.mu.Lock()
	defer r.mu.Unlock()
	if err == nil && s.Called && r.made != "" && !strings.Contains(text, r.made) {
		// 对方等着看刚写好的东西，没有给地址时补上。
		text = strings.TrimSpace(text) + "\n" + r.made
	}
	var steps []protocol.Step
	if config.Process != settings.ProcessOff {
		steps = r.process.steps
	}
	return Spoken{Steps: steps, Text: strings.TrimSpace(text), Sticker: r.extra.Sticker, Pictures: r.drawn, Voice: voice, Cards: r.cards, Published: r.published, finished: r.finished}, err
}

// wantsSong 匹配可能想听歌的话。
var wantsSong = regexp.MustCompile(`歌|音乐|曲|(?i:song|music)`)

// cardTool 用网站自己的卡片分享内容，在说完话之后发出。
func (r *run) cardTool() Tool {
	kinds := r.req.Site.Hello.Cards
	types := make([]string, len(kinds))
	var help strings.Builder
	for i, k := range kinds {
		types[i] = k.Type
		help.WriteString("\n- " + k.Type + "（" + k.Title + "）：" + k.Description)
	}
	parameters, _ := json.Marshal(map[string]any{"type": "object", "required": []string{"type", "id"}, "properties": map[string]any{
		"type": map[string]any{"type": "string", "enum": types}, "id": map[string]any{"type": "string"},
	}})
	var hint *regexp.Regexp
	if slices.Contains(types, "song") {
		hint = wantsSong
	}
	return Tool{
		Name: "mofu_share_card", Title: "分享卡片", Quiet: true, Parameters: parameters, Hint: hint,
		Description: "把网站的内容以卡片形式发到聊天室，会跟在你的话后面。分享下面这些内容时都用它，不要在话里写编号或地址：" + help.String(),
		Run: func(_ context.Context, args json.RawMessage) (string, error) {
			var card protocol.ChatCard
			if err := parse(args, &card); err != nil {
				return "", err
			}
			if !slices.Contains(types, card.Type) || strings.TrimSpace(card.ID) == "" || len(card.ID) > 200 {
				return "", toolError("type 或 id 不正确")
			}
			r.mu.Lock()
			defer r.mu.Unlock()
			if len(r.cards) >= maxCards {
				return "", toolError("一次最多分享 %d 张卡片", maxCards)
			}
			if !slices.Contains(r.cards, card) {
				r.cards = append(r.cards, card)
			}
			return "卡片会跟在你的话后面发出", nil
		},
	}
}

func dataURL(mime string, data []byte) string {
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)
}

// OverBudget 判断网站今天的用量是否已经到上限。
func (a *Assistant) OverBudget(ctx context.Context, siteID string, config settings.Settings) (bool, error) {
	if config.Limits.Tokens <= 0 {
		return false, nil
	}
	used, err := a.Models.TokensSince(ctx, siteID, config.Today())
	return used >= config.Limits.Tokens, err
}
