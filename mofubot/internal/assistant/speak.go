package assistant

import (
	"context"
	"encoding/base64"
	"slices"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/protocol"
)

// Speech 是一次聊天窗口之外的发言，例如在网站的聊天室里。
type Speech struct {
	Site   *site.Site
	RoomID string
	// Rules 说明所处的场景与输出要求，对同一场景保持不变。
	Rules string
	// Situation 是这一次的情况，包含需要回应的内容。
	Situation string
	// Text 是触发发言的文本，供扩展判断相关性。
	Text string
	// Images 是需要直接给模型看的图片，使用 data URL。模型不能看图时不要提供。
	Images []string
	// NoPictures 表示这里不能发图片。
	NoPictures bool
}

// Spoken 是一次发言的结果。
type Spoken struct {
	Text string
	// Sticker 是附带的表情，格式同 Extra.Sticker。
	Sticker string
	// Pictures 是生成的图片，使用 data URL。
	Pictures []string
}

// Speak 以访客权限组织一次发言。
//
// 聊天室里的人不止一个，因此只使用公开内容，不读取任何人的记忆，
// 也不提供需要某个人确认或要在页面上执行的操作。
func (a *Assistant) Speak(ctx context.Context, s Speech) (Spoken, error) {
	config, err := a.Settings.Get(ctx, s.Site.ID)
	if err != nil {
		return Spoken{}, err
	}
	p, err := a.Personas.Get(ctx, config.PersonaID)
	if err != nil {
		return Spoken{}, err
	}
	overview, err := a.Knowledge.Overview(ctx, s.Site.ID)
	if err != nil {
		return Spoken{}, err
	}
	owner := "room:" + s.RoomID
	r := &run{Assistant: a, turn: newTurn("", func() {}), req: Request{Site: s.Site, Owner: owner, Text: s.Text}, settings: config, persona: p}
	r.scope = Scope{SiteID: s.Site.ID, Owner: owner, Persona: p, Text: s.Text,
		SetSticker: r.setSticker, Room: true}
	var pictures []string
	if !s.NoPictures {
		r.scope.AddPicture = func(_ context.Context, mime string, data []byte) error {
			r.mu.Lock()
			defer r.mu.Unlock()
			pictures = append(pictures, "data:"+mime+";base64,"+base64.StdEncoding.EncodeToString(data))
			return nil
		}
	}
	functions, err := r.functions(ctx)
	if err != nil {
		return Spoken{}, err
	}
	functions = slices.DeleteFunc(functions, func(f protocol.Function) bool { return f.Target == protocol.TargetPage || f.Risk != protocol.RiskRead })
	toolbox, searchable := r.toolbox(ctx, functions)
	toolbox = slices.DeleteFunc(toolbox, func(t Tool) bool { return t.Confirm })

	situation := s.Situation
	if state := p.State(); state != "" {
		situation = "你此刻的状态：" + state + "\n" + situation
	}
	if notes := r.notes(ctx); len(notes) > 0 {
		situation = strings.Join(notes, "\n") + "\n" + situation
	}
	system := PersonaPrompt(p) + sitePrompt(s.Site.Hello, overview, functions, searchable) + s.Rules
	message := llm.Message{Role: llm.RoleUser}
	for _, image := range s.Images {
		message.Parts = append(message.Parts, llm.Part{Image: image})
	}
	message.Parts = append(message.Parts, llm.Part{Text: situation})
	started := time.Now()
	text, err := r.converse(ctx, system, []llm.Message{message}, toolbox)
	r.saveTrace(ctx, started, text, err)
	return Spoken{Text: strings.TrimSpace(text), Sticker: r.extra.Sticker, Pictures: pictures}, err
}
