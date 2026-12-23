// Package settings 管理每个站点的运行设置。
package settings

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"time"

	"github.com/VOD-Studio/mofubot/internal/store"
)

// ErrInvalid 表示设置内容不合法。
var ErrInvalid = errors.New("设置无效")

// Settings 是一个站点的设置，由后台修改，立即生效。
type Settings struct {
	PersonaID string `json:"persona_id"`
	Timezone  string `json:"timezone"`
	Widget    Widget `json:"widget"`
	Limits    Limits `json:"limits"`
	// DisabledFunctions 是网站登记了但不允许使用的功能。
	DisabledFunctions []string `json:"disabled_functions"`
	// GuestsAllowed 决定未登录访客能否对话。
	GuestsAllowed bool `json:"guests_allowed"`
	// RetentionDays 是对话保留天数，0 表示一直保留。
	RetentionDays int `json:"retention_days"`
	// Memory 决定是否为登录用户保存长期记忆，用户自己还可以单独关闭。
	Memory bool `json:"memory"`
}

// Widget 是聊天窗口的外观。
type Widget struct {
	Enabled  bool   `json:"enabled"`
	Color    string `json:"color"`
	Position string `json:"position"`
}

// Limits 是每天的用量上限，0 表示不限制。
type Limits struct {
	GuestMessages int `json:"guest_messages"`
	UserMessages  int `json:"user_messages"`
	Tokens        int `json:"tokens"`
}

// Default 返回新站点的设置。
func Default() Settings {
	return Settings{
		Timezone: "Asia/Shanghai", GuestsAllowed: true, RetentionDays: 90, Memory: true, DisabledFunctions: []string{},
		Widget: Widget{Enabled: true, Color: "#c2703d", Position: "right"},
		Limits: Limits{GuestMessages: 20, UserMessages: 200, Tokens: 5_000_000},
	}
}

var color = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func (s Settings) validate() error {
	if _, err := time.LoadLocation(s.Timezone); err != nil || s.Timezone == "" {
		return fmt.Errorf("%w: 时区 %q 不存在", ErrInvalid, s.Timezone)
	}
	if !color.MatchString(s.Widget.Color) || !slices.Contains([]string{"left", "right"}, s.Widget.Position) {
		return fmt.Errorf("%w: 窗口颜色需为 #rrggbb，位置需为 left 或 right", ErrInvalid)
	}
	if s.Limits.GuestMessages < 0 || s.Limits.UserMessages < 0 || s.Limits.Tokens < 0 || s.RetentionDays < 0 {
		return fmt.Errorf("%w: 数值不能为负", ErrInvalid)
	}
	return nil
}

// Location 返回站点时区。
func (s Settings) Location() *time.Location {
	loc, err := time.LoadLocation(s.Timezone)
	if err != nil {
		return time.UTC
	}
	return loc
}

// Service 读写站点设置。
type Service struct{ db *store.DB }

// NewService 创建设置服务。
func NewService(db *store.DB) *Service { return &Service{db} }

// Get 读取设置，未保存过的字段使用默认值。
func (s *Service) Get(ctx context.Context, siteID string) (Settings, error) {
	v := Default()
	var data string
	err := s.db.Read.QueryRowContext(ctx, `SELECT data FROM site_settings WHERE site_id = ?`, siteID).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return v, nil
	}
	if err != nil {
		return v, err
	}
	return v, json.Unmarshal([]byte(data), &v)
}

// Save 保存设置。
func (s *Service) Save(ctx context.Context, siteID string, v Settings) error {
	if err := v.validate(); err != nil {
		return err
	}
	if v.DisabledFunctions == nil {
		v.DisabledFunctions = []string{}
	}
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return store.MustAffect(s.db.Write.ExecContext(ctx, `INSERT INTO site_settings (site_id, data) SELECT id, ? FROM sites WHERE id = ? ON CONFLICT (site_id) DO UPDATE SET data = excluded.data`, string(raw), siteID))
}
