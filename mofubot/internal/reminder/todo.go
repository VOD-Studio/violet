package reminder

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

const (
	maxTodos = 100
	// keepDone 之后清除已经完成的待办。
	keepDone  = 30 * 24 * time.Hour
	shownDone = 10
)

// todo 是一件待办，没有提醒时间，由用户自己决定何时完成。
type todo struct {
	ID      string `json:"id"`
	Content string `json:"content"`
	Due     string `json:"due,omitempty"`
	Done    bool   `json:"done,omitempty"`
}

func scanTodo(r *sql.Rows) (v todo, err error) {
	err = r.Scan(&v.ID, &v.Content, &v.Due, &v.Done)
	return v, err
}

// open 按截止日期列出没有完成的待办，没有日期的排在最后。
func (s *Service) open(ctx context.Context, siteID, owner string) ([]todo, error) {
	return store.Query(ctx, s.DB.Read, scanTodo, `SELECT id, content, due, FALSE FROM todos WHERE site_id = ? AND owner = ? AND done_at IS NULL ORDER BY due = '', due, created_at`, siteID, owner)
}

func (s *Service) today(ctx context.Context, siteID string) (string, error) {
	config, err := s.Settings.Get(ctx, siteID)
	return time.Now().In(config.Location()).Format(time.DateOnly), err
}

// Context 实现 assistant.Extension，让 MofuBot 知道对方有事要办，不逐条列出。
func (s *Service) Context(ctx context.Context, scope assistant.Scope) string {
	if scope.Identity == nil || scope.ConversationID == "" {
		return ""
	}
	list, err := s.open(ctx, scope.SiteID, scope.Owner)
	if err != nil || len(list) == 0 {
		return ""
	}
	note := fmt.Sprintf("对方记着 %d 件待办", len(list))
	if today, err := s.today(ctx, scope.SiteID); err == nil && list[0].Due != "" && list[0].Due <= today {
		note += "，其中有今天到期或已经过期的"
	}
	return note
}

func (s *Service) todoTools(scope assistant.Scope) []assistant.Tool {
	return []assistant.Tool{
		{
			Name: "mofu_list_todos", Title: "查看待办", Icon: protocol.IconList, ReadOnly: true,
			Description: "列出用户没有完成的待办，以及最近完成的几件。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{}}`),
			Run: func(ctx context.Context, _ json.RawMessage) (string, error) {
				list, err := s.open(ctx, scope.SiteID, scope.Owner)
				if err != nil {
					return "", err
				}
				done, err := store.Query(ctx, s.DB.Read, scanTodo, `SELECT id, content, due, TRUE FROM todos WHERE site_id = ? AND owner = ? AND done_at IS NOT NULL ORDER BY done_at DESC LIMIT ?`, scope.SiteID, scope.Owner, shownDone)
				if err != nil {
					return "", err
				}
				raw, err := json.Marshal(append(append([]todo{}, list...), done...))
				return string(raw), err
			},
		},
		{
			Name: "mofu_update_todos", Title: "更新待办", Icon: protocol.IconList, Write: true,
			Description: "增加、完成或删除用户的待办，可以一次处理多件。用户要记下以后做的事、但没有说几点提醒时用它；说了具体时间用设置提醒。done 与 remove 填查看待办得到的 id。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"add":{"type":"array","title":"增加","items":{"type":"object","properties":{"content":{"type":"string"},"due":{"type":"string","description":"截止日期，格式为 2006-01-02，没有就省略"}},"required":["content"]}},"done":{"type":"array","title":"完成","items":{"type":"string"}},"remove":{"type":"array","title":"删除","items":{"type":"string"}}}}`),
			Run: func(ctx context.Context, args json.RawMessage) (string, error) {
				var in struct {
					Add          []todo
					Done, Remove []string
				}
				if err := json.Unmarshal(args, &in); err != nil {
					return "", failure("参数不正确")
				}
				if len(in.Add)+len(in.Done)+len(in.Remove) == 0 {
					return "", failure("没有要更新的内容")
				}
				if err := s.updateTodos(ctx, scope, in.Add, in.Done, in.Remove); err != nil {
					return "", err
				}
				return fmt.Sprintf("增加 %d 件，完成 %d 件，删除 %d 件", len(in.Add), len(in.Done), len(in.Remove)), nil
			},
		},
	}
}

func (s *Service) updateTodos(ctx context.Context, scope assistant.Scope, add []todo, done, remove []string) error {
	now := time.Now()
	return s.DB.Tx(ctx, func(tx *sql.Tx) error {
		each := func(ids []string, query string, args ...any) error {
			for _, id := range ids {
				err := store.MustAffect(tx.ExecContext(ctx, query, append(args, id, scope.SiteID, scope.Owner)...))
				if errors.Is(err, store.ErrNotFound) {
					return failure("没有编号为 %s 的待办，或者它已经完成，这次没有更新", id)
				}
				if err != nil {
					return err
				}
			}
			return nil
		}
		if err := each(done, `UPDATE todos SET done_at = ? WHERE id = ? AND site_id = ? AND owner = ? AND done_at IS NULL`, now.Unix()); err != nil {
			return err
		}
		if err := each(remove, `DELETE FROM todos WHERE id = ? AND site_id = ? AND owner = ?`); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM todos WHERE done_at < ?`, now.Add(-keepDone).Unix()); err != nil {
			return err
		}
		for _, v := range add {
			v.Content = strings.TrimSpace(v.Content)
			if v.Content == "" || utf8.RuneCountInString(v.Content) > maxContent {
				return failure("每件待办需为 1-%d 字", maxContent)
			}
			if _, err := time.Parse(time.DateOnly, v.Due); v.Due != "" && err != nil {
				return failure("截止日期格式应为 %s", time.DateOnly)
			}
			err := store.MustAffect(tx.ExecContext(ctx, `INSERT INTO todos (id, site_id, owner, content, due, created_at)
				SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE (SELECT count(*) FROM todos WHERE site_id = ?2 AND owner = ?3 AND done_at IS NULL) < ?7`,
				store.NewID("todo"), scope.SiteID, scope.Owner, v.Content, v.Due, now.Unix(), maxTodos))
			if errors.Is(err, store.ErrNotFound) {
				return failure("最多同时有 %d 件待办，请先完成或删除一些", maxTodos)
			}
			if err != nil {
				return err
			}
		}
		return nil
	})
}
