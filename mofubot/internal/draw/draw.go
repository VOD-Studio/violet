// Package draw 让 MofuBot 按对方的要求画图。
package draw

import (
	"context"
	"encoding/json"
	"log/slog"
	"regexp"
	"strings"
	"sync/atomic"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/protocol"
)

const maxPrompt = 2000

var (
	claim = regexp.MustCompile(`画(好|完|出来|成|进去|上去)(了|啦|咯|咧)|(连|把).{0,20}画(得|进|上)|画了(一|张|幅|个|只|你|给)|(图|画)(片)?(来|好)(了|啦|咯)|(已经|刚|给你|帮你)画了`)
	// wanted 匹配可能想要图的话。
	wanted = regexp.MustCompile(`画|图|照片|壁纸|头像|海报|插画|(?i:draw|paint|picture|image|illustrat)|描|絵|イラスト`)
)

// Service 作为扩展提供画图工具。
type Service struct {
	Models   *models.Service
	Settings *settings.Service
	Quota    *models.Quota
}

var _ assistant.Extension = (*Service)(nil)

// Tools 实现 assistant.Extension。访客没有稳定的身份，在聊天窗口里不提供，避免被刷量。
func (s *Service) Tools(ctx context.Context, t assistant.Scope) []assistant.Tool {
	if (t.Identity == nil && !t.Room) || t.AddPicture == nil {
		return nil
	}
	regret, missing := "图没画出来，等会儿再试试", ""
	if !s.Models.Ready(ctx, models.TaskImage) {
		if !t.Room {
			return nil
		}
		regret, missing = "我现在还画不了图", "管理员还没有配置画图的模型"
	}
	var drawn atomic.Bool
	return []assistant.Tool{{
		Name: "mofu_draw", Title: "画图", Icon: protocol.IconImage, Commits: true, Claim: claim, Hint: wanted, Settles: true, Alone: true, Regret: regret, Missing: missing,
		Description: "画一张图片随这条回答发出。只在对方想要一张新图时使用，每条回答最多一张。不能修改已有的图片。不用它就没有图，成功之前不要说已经画好。",
		Parameters:  json.RawMessage(`{"type":"object","properties":{"prompt":{"type":"string","description":"画面的完整描述：主体、动作、场景、风格、构图。对方没说的细节由你补充"}},"required":["prompt"]}`),
		Run: func(ctx context.Context, args json.RawMessage) (string, error) {
			var in struct {
				Prompt string `json:"prompt"`
			}
			if err := json.Unmarshal(args, &in); err != nil || strings.TrimSpace(in.Prompt) == "" {
				return "", failure("请填写 prompt")
			}
			config, err := s.Settings.Get(ctx, t.SiteID)
			if err != nil {
				return "", err
			}
			if !drawn.CompareAndSwap(false, true) {
				return "", failure("这条回答已经画过一张")
			}
			release, ok, err := s.Quota.Reserve(ctx, t.SiteID, models.TaskImage, config.Limits.Pictures, config.Today())
			if err != nil {
				return "", err
			}
			if !ok {
				return "", failure("今天能画的数量已经用完，明天再画")
			}
			defer release()
			prompt := []rune(strings.TrimSpace(in.Prompt))
			picture, err := s.Models.Paint(ctx, models.Call{Task: models.TaskImage, SiteID: t.SiteID}, string(prompt[:min(len(prompt), maxPrompt)]))
			if err != nil {
				drawn.Store(false)
				slog.Warn("生成图片失败", "site", t.SiteID, "error", err)
				return "", &assistant.ToolError{Status: "error", Message: "这次没有画出来，对方收不到图，如实告诉他。服务可能暂时不可用，也可能不允许画这个内容", Cause: err}
			}
			if err := t.AddPicture(ctx, picture.MIME, picture.Data); err != nil {
				return "", err
			}
			return "图已经画好，会随这条回答发出。用一句话带过即可，不要写图片链接", nil
		},
	}}
}

func failure(message string) error { return &assistant.ToolError{Status: "error", Message: message} }

// Context 实现 assistant.Extension。没有画图工具时说清楚，否则模型会装作已经画好。
func (s *Service) Context(ctx context.Context, t assistant.Scope) string {
	if !wanted.MatchString(t.Text) || s.Models.Ready(ctx, models.TaskImage) {
		return ""
	}
	return "你现在画不了图，管理员还没有给你配置画图的模型。对方要图时直说画不了，不要说已经画好，也不要用动作或表情假装画了。"
}

// After 实现 assistant.Extension。
func (s *Service) After(context.Context, assistant.Scope, string) {}
