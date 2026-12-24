// Package reminder 让登录用户在对话中设置提醒、记下待办。提醒到时间后由 MofuBot 主动写入对话。
package reminder

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

const (
	maxPerOwner = 20
	maxContent  = 300
	layout      = "2006-01-02 15:04"
)

// 重复方式，空表示只提醒一次。
const (
	daily    = "daily"
	weekdays = "weekdays"
	weekly   = "weekly"
)

// Reminder 是一条尚未完成的提醒。
type Reminder struct {
	ID      string
	Content string
	Repeat  string
	DueAt   time.Time

	siteID, owner, conversationID string
}

// Service 保存提醒并在到时间后送达。
type Service struct {
	DB        *store.DB
	Assistant *assistant.Assistant
	Settings  *settings.Service
}

var _ assistant.Extension = (*Service)(nil)

func scan(r *sql.Rows) (v Reminder, err error) {
	var due int64
	err = r.Scan(&v.ID, &v.siteID, &v.owner, &v.conversationID, &v.Content, &v.Repeat, &due)
	v.DueAt = time.Unix(due, 0)
	return v, err
}

const columns = `id, site_id, owner, conversation_id, content, repeat, due_at`

func (s *Service) list(ctx context.Context, siteID, owner string) ([]Reminder, error) {
	return store.Query(ctx, s.DB.Read, scan, `SELECT `+columns+` FROM reminders WHERE site_id = ? AND owner = ? ORDER BY due_at`, siteID, owner)
}

// Next 返回用户最近一条提醒的时间，没有时为零值。
func (s *Service) Next(ctx context.Context, siteID, owner string) (time.Time, error) {
	list, err := s.list(ctx, siteID, owner)
	if err != nil || len(list) == 0 {
		return time.Time{}, err
	}
	return list[0].DueAt, nil
}

// Deliver 送达到时间的提醒。对应的对话正在回答时留到下一次，避免插进回答中间。
func (s *Service) Deliver(ctx context.Context) error {
	now := time.Now()
	due, err := store.Query(ctx, s.DB.Read, scan, `SELECT `+columns+` FROM reminders WHERE due_at <= ? ORDER BY due_at LIMIT 100`, now.Unix())
	if err != nil {
		return err
	}
	for _, v := range due {
		if s.Assistant.Active(v.conversationID) != nil {
			continue
		}
		config, err := s.Settings.Get(ctx, v.siteID)
		if err != nil {
			return err
		}
		// 先更新提醒再送达：中途退出时宁可少提醒一次，也不反复提醒。
		if v.Repeat == "" {
			_, err = s.DB.Write.ExecContext(ctx, `DELETE FROM reminders WHERE id = ?`, v.ID)
		} else {
			_, err = s.DB.Write.ExecContext(ctx, `UPDATE reminders SET due_at = ? WHERE id = ?`, following(v.DueAt.In(config.Location()), v.Repeat, now).Unix(), v.ID)
		}
		if err != nil {
			return err
		}
		id, err := s.Assistant.Notify(ctx, v.siteID, v.owner, v.conversationID, "提醒你："+v.Content)
		if err != nil {
			slog.Error("送达提醒失败", "reminder", v.ID, "error", err)
			continue
		}
		if id != v.conversationID {
			// 原对话已删除，之后的提醒都写进新开的这段。
			if _, err := s.DB.Write.ExecContext(ctx, `UPDATE reminders SET conversation_id = ? WHERE id = ?`, id, v.ID); err != nil {
				return err
			}
		}
	}
	return nil
}

// following 返回 now 之后的下一次时间。按日历推算，夏令时切换后钟点不变。
func following(due time.Time, repeat string, now time.Time) time.Time {
	days := 1
	if repeat == weekly {
		days = 7
	}
	for !due.After(now) || (repeat == weekdays && (due.Weekday() == time.Saturday || due.Weekday() == time.Sunday)) {
		due = due.AddDate(0, 0, days)
	}
	return due
}

// After 实现 assistant.Extension。
func (s *Service) After(context.Context, assistant.Scope, string) {}

type view struct {
	ID      string `json:"id"`
	Content string `json:"content"`
	Time    string `json:"time"`
	Repeat  string `json:"repeat,omitempty"`
}

// Tools 实现 assistant.Extension。只有登录用户能使用，访客换了浏览器就收不到了。
func (s *Service) Tools(_ context.Context, scope assistant.Scope) []assistant.Tool {
	if scope.Identity == nil || scope.ConversationID == "" {
		return nil
	}
	return append([]assistant.Tool{
		{
			Name: "mofu_set_reminder", Title: "设置提醒", Icon: protocol.IconTime, Write: true,
			Description: "到指定时间提醒用户。time 按当前情况里的时间推算，用户没有说清日期或时间时先问。content 写到时候要对他说的话。用户打开网站时才会看到提醒。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"time":{"type":"string","title":"时间","description":"格式为 2006-01-02 15:04"},"content":{"type":"string","title":"内容"},"repeat":{"type":"string","title":"重复","enum":["","daily","weekdays","weekly"],"description":"留空表示只提醒一次"}},"required":["time","content"]}`),
			Run: func(ctx context.Context, args json.RawMessage) (string, error) {
				var in struct{ Time, Content, Repeat string }
				if err := json.Unmarshal(args, &in); err != nil {
					return "", failure("参数不正确")
				}
				return s.create(ctx, scope, in.Time, strings.TrimSpace(in.Content), in.Repeat)
			},
		},
		{
			Name: "mofu_list_reminders", Title: "查看提醒", Icon: protocol.IconTime, ReadOnly: true,
			Description: "列出用户还没有到时间的提醒。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{}}`),
			Run: func(ctx context.Context, _ json.RawMessage) (string, error) {
				config, err := s.Settings.Get(ctx, scope.SiteID)
				if err != nil {
					return "", err
				}
				list, err := s.list(ctx, scope.SiteID, scope.Owner)
				if err != nil {
					return "", err
				}
				out := make([]view, len(list))
				for i, v := range list {
					out[i] = view{v.ID, v.Content, v.DueAt.In(config.Location()).Format(layout), v.Repeat}
				}
				raw, err := json.Marshal(out)
				return string(raw), err
			},
		},
		{
			Name: "mofu_cancel_reminder", Title: "取消提醒", Icon: protocol.IconTime, Write: true,
			Description: "取消一条提醒。id 来自查看提醒的结果。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"id":{"type":"string"}},"required":["id"]}`),
			Run: func(ctx context.Context, args json.RawMessage) (string, error) {
				var in struct{ ID string }
				if err := json.Unmarshal(args, &in); err != nil {
					return "", failure("参数不正确")
				}
				err := store.MustAffect(s.DB.Write.ExecContext(ctx, `DELETE FROM reminders WHERE id = ? AND site_id = ? AND owner = ?`, in.ID, scope.SiteID, scope.Owner))
				if errors.Is(err, store.ErrNotFound) {
					return "", failure("没有这条提醒")
				}
				return "已取消", err
			},
		},
	}, s.todoTools(scope)...)
}

func (s *Service) create(ctx context.Context, scope assistant.Scope, at, content, repeat string) (string, error) {
	if content == "" || utf8.RuneCountInString(content) > maxContent {
		return "", failure("内容需为 1-%d 字", maxContent)
	}
	if !slices.Contains([]string{"", daily, weekdays, weekly}, repeat) {
		return "", failure("重复方式不正确")
	}
	config, err := s.Settings.Get(ctx, scope.SiteID)
	if err != nil {
		return "", err
	}
	now := time.Now()
	due, err := time.ParseInLocation(layout, at, config.Location())
	if err != nil {
		return "", failure("时间格式应为 %s", layout)
	}
	if !due.After(now) || due.After(now.AddDate(1, 0, 0)) {
		return "", failure("时间必须在现在之后、一年之内，现在是 %s", now.In(config.Location()).Format(layout))
	}
	err = store.MustAffect(s.DB.Write.ExecContext(ctx, `INSERT INTO reminders (id, site_id, owner, conversation_id, content, repeat, due_at, created_at)
		SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM reminders WHERE site_id = ? AND owner = ?) < ?`,
		store.NewID("reminder"), scope.SiteID, scope.Owner, scope.ConversationID, content, repeat, due.Unix(), now.Unix(), scope.SiteID, scope.Owner, maxPerOwner))
	if errors.Is(err, store.ErrNotFound) {
		return "", failure("最多同时有 %d 条提醒，请先取消一些", maxPerOwner)
	}
	return fmt.Sprintf("已设置，%s 提醒", due.Format(layout)), err
}

func failure(format string, args ...any) error {
	return &assistant.ToolError{Status: "error", Message: fmt.Sprintf(format, args...)}
}
