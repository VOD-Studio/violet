package chat

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

var (
	// ErrAway 表示现在不能在这个聊天室说话，可以稍后再试。
	ErrAway = errors.New("现在不能在这个聊天室说话")
	// ErrBlocked 表示文字含有屏蔽词，再试也不会发出。
	ErrBlocked = errors.New("文字含有屏蔽词")
)

// Announcement 是一个打开了“更新后告诉大家”的群，以及已经说到哪里。
type Announcement struct {
	SiteID, RoomID string
	// At 是说过的网站版本的发布时间，Version 是说过的 MofuBot 版本。Version 为空表示刚打开，还没有起点。
	At      time.Time
	Version string
}

// Announcements 列出要在更新后发出更新日志的群。
func (s *Service) Announcements(ctx context.Context) ([]Announcement, error) {
	return store.Query(ctx, s.DB.Read, func(r *sql.Rows) (v Announcement, err error) {
		var at int64
		err = r.Scan(&v.SiteID, &v.RoomID, &at, &v.Version)
		v.At = time.Unix(at, 0)
		return v, err
	}, `SELECT site_id, id, announced_at, announced_version FROM chat_rooms WHERE announce = 1 ORDER BY site_id, id`)
}

// Announced 记下说到了哪里。期间关掉开关的不记，再次打开时重新开始。
func (s *Service) Announced(ctx context.Context, v Announcement) error {
	_, err := s.DB.Write.ExecContext(ctx, `UPDATE chat_rooms SET announced_at = ?, announced_version = ? WHERE site_id = ? AND id = ? AND announce = 1`, v.At.Unix(), v.Version, v.SiteID, v.RoomID)
	return err
}

// Post 把写好的文字原样发到聊天室。安静中、没有连接或关闭了聊天时返回 ErrAway，含有屏蔽词时返回 ErrBlocked。
func (s *Service) Post(ctx context.Context, current *site.Site, roomID, text string) error {
	config, _, err := s.profile(ctx, current.ID, roomID)
	if err != nil {
		return err
	}
	room, err := s.room(ctx, current.ID, roomID)
	if err != nil {
		return err
	}
	if settings.Blocked(text, config.Chat.BlockedWords) {
		return ErrBlocked
	}
	if !config.Chat.Enabled || time.Now().Before(room.PausedUntil) || !s.reach(current, roomID).Online {
		return ErrAway
	}
	if !s.send(current.ID, protocol.ChatOutgoing{RoomID: roomID, Text: clip(strings.TrimSpace(text), maxText)}) {
		return ErrAway
	}
	return nil
}
