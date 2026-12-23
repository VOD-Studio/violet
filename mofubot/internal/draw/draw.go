// Package draw 让 MofuBot 按对方的要求画图。
package draw

import (
	"context"
	"encoding/json"
	"log/slog"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/settings"
)

const maxPrompt = 2000

// Service 作为扩展提供画图工具。
type Service struct {
	Models   *models.Service
	Settings *settings.Service

	mu sync.Mutex
	// drawing 是各网站正在生成的图片数，它们还没有写入用量记录。
	drawing map[string]int
}

// reserve 在每日上限内占用一个名额，release 在用量写入后归还。limit 为 0 时不限制。
func (s *Service) reserve(ctx context.Context, siteID string, limit int, since time.Time) (release func(), ok bool, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if limit > 0 {
		n, err := s.Models.PicturesSince(ctx, siteID, since)
		if err != nil {
			return nil, false, err
		}
		if n+s.drawing[siteID] >= limit {
			return nil, false, nil
		}
	}
	if s.drawing == nil {
		s.drawing = map[string]int{}
	}
	s.drawing[siteID]++
	return func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.drawing[siteID]--
	}, true, nil
}

var _ assistant.Extension = (*Service)(nil)

// Tools 实现 assistant.Extension。访客没有稳定的身份，在聊天窗口里不提供，避免被刷量。
func (s *Service) Tools(ctx context.Context, t assistant.Scope) []assistant.Tool {
	if (t.Identity == nil && !t.Room) || t.AddPicture == nil || !s.Models.Ready(ctx, models.TaskImage) {
		return nil
	}
	var drawn atomic.Bool
	return []assistant.Tool{{
		Name: "mofu_draw", Title: "画图",
		Description: "画一张图片随这条回答发出。只在对方想要一张新图时使用，每条回答最多一张。不能修改已有的图片。",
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
			now := time.Now().In(config.Location())
			release, ok, err := s.reserve(ctx, t.SiteID, config.Limits.Pictures, time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()))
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
				return "", failure("这次没有画出来，服务可能暂时不可用，也可能不允许画这个内容")
			}
			if err := t.AddPicture(ctx, picture.MIME, picture.Data); err != nil {
				return "", err
			}
			return "图已经画好，会随这条回答发出。用一句话带过即可，不要写图片链接", nil
		},
	}}
}

func failure(message string) error { return &assistant.ToolError{Status: "error", Message: message} }

// Context 实现 assistant.Extension。
func (s *Service) Context(context.Context, assistant.Scope) string { return "" }

// After 实现 assistant.Extension。
func (s *Service) After(context.Context, assistant.Scope, string) {}
