// Package persona 管理人设。
package persona

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	mathrand "math/rand/v2"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/store"
)

// ErrInvalid 表示人设内容不合法。
var ErrInvalid = errors.New("人设无效")

// Persona 描述 MofuBot 以谁的身份说话。
type Persona struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Aliases 是别人可能用来称呼它的其他名字。
	Aliases []string `json:"aliases,omitempty"`
	// Avatar 是 data URL 或 https 地址，留空使用默认头像。
	Avatar string `json:"avatar,omitempty"`
	// Identity 是身份与性格。
	Identity string `json:"identity"`
	// Style 是说话方式。
	Style string `json:"style"`
	// States 是随机出现的临时状态，让表达不总是一个样。
	States []string `json:"states,omitempty"`
	// StateChance 是每次回复采用某个状态的概率，0 到 1。
	StateChance float64 `json:"state_chance,omitempty"`
	// StickerChance 是每次回答提示可以配表情的概率，0 到 1。
	StickerChance float64 `json:"sticker_chance,omitempty"`
	// Group 是只在群聊和评论区里适用的补充要求。
	Group string `json:"group,omitempty"`
	// Private 是只在一对一对话时适用的补充要求。
	Private string `json:"private,omitempty"`
	// Boundaries 是不谈论或不做的事。
	Boundaries  string    `json:"boundaries,omitempty"`
	Greeting    string    `json:"greeting"`
	Suggestions []string  `json:"suggestions,omitempty"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// Default 是没有配置时使用的人设。
func Default() Persona {
	return Persona{
		ID: "default", Name: "Mofu",
		Aliases:     []string{"mofu", "毛茸茸"},
		Identity:    "你是住在这个网站里的小助手，一只好奇心很重的毛茸茸小动物。你熟悉站里的内容，乐意帮忙，不懂的时候会直接说不懂。",
		Style:       "说话自然、简短，像熟悉的朋友。先回答问题，再补充必要的细节。可以偶尔俏皮一下，但不刷语气词，不用客服腔。",
		States:      []string{"刚睡醒，话比平时少一点", "心情很好，愿意多聊两句", "正在专心看站里的旧内容，容易联想到相关的文章"},
		StateChance: 0.15, StickerChance: 0.3,
		Greeting:    "你好呀，我是 Mofu。想找内容或者需要帮忙，直接说就好。",
		Suggestions: []string{"最近更新了什么？", "这个页面讲了什么？", "你能帮我做什么？"},
	}
}

// State 按概率抽取一个临时状态，没有抽中时返回空。
func (p Persona) State() string {
	if len(p.States) == 0 || mathrand.Float64() >= p.StateChance {
		return ""
	}
	return p.States[mathrand.IntN(len(p.States))]
}

// Tidy 整理模型写出的人设，去掉空项并把数值与条数收进允许的范围。
func (p Persona) Tidy() *Persona {
	keep := func(list []string, limit int) (out []string) {
		for _, v := range list {
			if v = strings.TrimSpace(v); v != "" && len(out) < limit {
				out = append(out, v)
			}
		}
		return out
	}
	p.Name = strings.TrimSpace(p.Name)
	p.Aliases, p.States, p.Suggestions = keep(p.Aliases, 20), keep(p.States, 50), keep(p.Suggestions, 6)
	p.StateChance, p.StickerChance = min(max(p.StateChance, 0), 1), min(max(p.StickerChance, 0), 1)
	return &p
}

// Validate 检查必填内容与长度。
func (p Persona) Validate() error {
	n := utf8.RuneCountInString
	switch {
	case strings.TrimSpace(p.Name) == "" || n(p.Name) > 40:
		return fmt.Errorf("%w: 名称必须为 1-40 字", ErrInvalid)
	case n(p.Identity) > 8000 || n(p.Style) > 4000 || n(p.Boundaries) > 4000 || n(p.Group) > 4000 || n(p.Private) > 4000:
		return fmt.Errorf("%w: 身份最多 8000 字，风格、边界与补充要求最多 4000 字", ErrInvalid)
	case p.StateChance < 0 || p.StateChance > 1 || p.StickerChance < 0 || p.StickerChance > 1:
		return fmt.Errorf("%w: 概率必须在 0 到 1 之间", ErrInvalid)
	case len(p.States) > 50 || len(p.Suggestions) > 6 || len(p.Aliases) > 20:
		return fmt.Errorf("%w: 状态最多 50 条，推荐问题最多 6 条，别名最多 20 个", ErrInvalid)
	case len(p.Avatar) > 700<<10:
		return fmt.Errorf("%w: 头像不能超过 500 KB", ErrInvalid)
	case p.Avatar != "" && !strings.HasPrefix(p.Avatar, "data:image/") && !strings.HasPrefix(p.Avatar, "https://"):
		return fmt.Errorf("%w: 头像必须是图片或 https 地址", ErrInvalid)
	}
	return nil
}

// Service 读写人设。
type Service struct{ db *store.DB }

// NewService 创建人设服务。
func NewService(db *store.DB) *Service { return &Service{db} }

func scan(r *sql.Rows) (p Persona, err error) {
	var id, data string
	var updated int64
	if err = r.Scan(&id, &data, &updated); err == nil {
		err = json.Unmarshal([]byte(data), &p)
	}
	p.ID, p.UpdatedAt = id, time.Unix(updated, 0).UTC()
	return p, err
}

// List 列出全部人设。
func (s *Service) List(ctx context.Context) ([]Persona, error) {
	return store.Query(ctx, s.db.Read, scan, `SELECT id, data, updated_at FROM personas ORDER BY created_at, id`)
}

// Get 读取内置或自己添加的人设，不存在时返回默认人设。
func (s *Service) Get(ctx context.Context, id string) (Persona, error) {
	for _, p := range Presets() {
		if p.ID == id {
			return p, nil
		}
	}
	list, err := store.Query(ctx, s.db.Read, scan, `SELECT id, data, updated_at FROM personas WHERE id = ?`, id)
	if err != nil || len(list) == 0 {
		return Default(), err
	}
	return list[0], nil
}

// Save 新增或修改人设。
func (s *Service) Save(ctx context.Context, p Persona) (*Persona, error) {
	if err := p.Validate(); err != nil {
		return nil, err
	}
	now := time.Now()
	if strings.HasPrefix(p.ID, presetPrefix) || p.ID == Default().ID {
		return nil, fmt.Errorf("%w: 内置人设不能修改，请复制一份", ErrInvalid)
	}
	if p.ID == "" {
		b := make([]byte, 8)
		_, _ = rand.Read(b)
		p.ID = hex.EncodeToString(b)
	}
	p.UpdatedAt = now.UTC().Truncate(time.Second)
	raw, err := json.Marshal(p)
	if err != nil {
		return nil, err
	}
	_, err = s.db.Write.ExecContext(ctx, `INSERT INTO personas (id, data, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`, p.ID, string(raw), now.Unix(), now.Unix())
	return &p, err
}

// Delete 删除人设，使用它的站点会回到默认人设。
func (s *Service) Delete(ctx context.Context, id string) error {
	return store.MustAffect(s.db.Write.ExecContext(ctx, `DELETE FROM personas WHERE id = ?`, id))
}
