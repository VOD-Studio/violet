package chat

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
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
	// Version 是说过的 MofuBot 版本，为空表示刚打开，还没有起点。
	Version string
}

// Announcements 列出要在更新后发出更新日志的群。
func (s *Service) Announcements(ctx context.Context) ([]Announcement, error) {
	return store.Query(ctx, s.DB.Read, func(r *sql.Rows) (v Announcement, err error) {
		err = r.Scan(&v.SiteID, &v.RoomID, &v.Version)
		return v, err
	}, `SELECT site_id, id, announced_version FROM chat_rooms WHERE announce = 1 ORDER BY site_id, id`)
}

// Announced 记下说到了哪里。期间关掉开关的不记，再次打开时重新开始。
func (s *Service) Announced(ctx context.Context, v Announcement) error {
	_, err := s.DB.Write.ExecContext(ctx, `UPDATE chat_rooms SET announced_version = ? WHERE site_id = ? AND id = ? AND announce = 1`, v.Version, v.SiteID, v.RoomID)
	return err
}

// Post 把写好的文字原样发到聊天室。安静中、没有连接或关闭了聊天时返回 ErrAway，含有屏蔽词时返回 ErrBlocked。
func (s *Service) Post(ctx context.Context, current *site.Site, roomID, text string) error {
	return s.Tell(ctx, current, roomID, "", text, nil)
}

// Tell 和 Post 一样，另外可以引用一条消息，带上一段声音，这时 text 是声音的内容。
func (s *Service) Tell(ctx context.Context, current *site.Site, roomID, replyTo, text string, voice *llm.Sound) error {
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
	out := protocol.ChatOutgoing{RoomID: roomID, ReplyTo: replyTo, Text: clip(strings.TrimSpace(text), maxText)}
	if voice != nil {
		out.Voice = dataURL(voice.MIME, voice.Data)
	}
	if !s.send(current.ID, out) {
		return ErrAway
	}
	return nil
}
