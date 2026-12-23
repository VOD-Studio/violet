package chat

import (
	"context"
	"database/sql"
	"slices"
	"time"

	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

// keepMessages 是每个聊天室保留的消息数。
const keepMessages = 300

// Room 是一个聊天室及其设置。
type Room struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Direct bool   `json:"direct"`
	// Comments 表示评论区，每次只回一条。
	Comments bool `json:"comments"`
	// Listen 开启旁听，允许在没有被 @ 时插话。新的群聊默认开启。
	Listen bool `json:"listen"`
	// Learn 开启后从这个聊天室学习说法与词语，私聊和评论区不会学习。
	Learn bool `json:"learn"`
	// Frequency 覆盖网站的积极程度，nil 表示沿用。
	Frequency   *float64  `json:"frequency"`
	PausedUntil time.Time `json:"paused_until"`
	ActiveAt    time.Time `json:"active_at"`
}

// Message 是保存下来的一条聊天消息。
type Message struct {
	Seq       int64
	ID        string
	Sender    protocol.ChatSender
	Text      string
	Images    string
	ReplyTo   string
	SentAt    time.Time
	Mentioned bool
}

func scanRoom(r *sql.Rows) (v Room, err error) {
	var paused, active int64
	err = r.Scan(&v.ID, &v.Name, &v.Direct, &v.Comments, &v.Listen, &v.Learn, &v.Frequency, &paused, &active)
	v.PausedUntil, v.ActiveAt = time.Unix(paused, 0).UTC(), time.Unix(active, 0).UTC()
	return v, err
}

const roomColumns = `id, name, direct, comments, listen, learn, frequency, paused_until, active_at`

// Rooms 列出网站的聊天室，不含评论区，最近活跃的在前。
func (s *Service) Rooms(ctx context.Context, siteID string) ([]Room, error) {
	return store.Query(ctx, s.DB.Read, scanRoom, `SELECT `+roomColumns+` FROM chat_rooms WHERE site_id = ? AND comments = 0 ORDER BY active_at DESC LIMIT 200`, siteID)
}

func (s *Service) room(ctx context.Context, siteID, id string) (*Room, error) {
	list, err := store.Query(ctx, s.DB.Read, scanRoom, `SELECT `+roomColumns+` FROM chat_rooms WHERE site_id = ? AND id = ?`, siteID, id)
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, store.ErrNotFound
	}
	return &list[0], nil
}

// SaveRoom 修改聊天室的旁听、学习、频率与暂停设置。开启学习之前的消息不会被学习。
func (s *Service) SaveRoom(ctx context.Context, siteID string, v Room) (*Room, error) {
	if v.Frequency != nil && (*v.Frequency < 0 || *v.Frequency > 1) {
		return nil, ErrInvalid
	}
	if err := store.MustAffect(s.DB.Write.ExecContext(ctx, `UPDATE chat_rooms SET listen = ?, frequency = ?,
		learned_seq = CASE WHEN learn = 0 THEN (SELECT COALESCE(MAX(seq), 0) FROM chat_messages) ELSE learned_seq END,
		learn = ? AND direct = 0 AND comments = 0, paused_until = ? WHERE site_id = ? AND id = ?`, v.Listen, v.Frequency, v.Learn, max(v.PausedUntil.Unix(), 0), siteID, v.ID)); err != nil {
		return nil, err
	}
	return s.room(ctx, siteID, v.ID)
}

func (s *Service) pause(ctx context.Context, siteID, id string, until time.Time) error {
	_, err := s.DB.Write.ExecContext(ctx, `UPDATE chat_rooms SET paused_until = ? WHERE site_id = ? AND id = ?`, max(until.Unix(), 0), siteID, id)
	return err
}

func (s *Service) save(ctx context.Context, siteID string, room protocol.ChatRoom, m protocol.ChatMessage) (fresh, toSelf bool, err error) {
	err = s.DB.Tx(ctx, func(tx *sql.Tx) error {
		if err := tx.QueryRowContext(ctx, `SELECT NOT EXISTS (SELECT 1 FROM chat_messages WHERE site_id = ?1 AND room_id = ?2 AND id = ?3),
			EXISTS (SELECT 1 FROM chat_messages WHERE site_id = ?1 AND room_id = ?2 AND id = ?4 AND self = 1)`, siteID, room.ID, m.ID, m.ReplyTo).Scan(&fresh, &toSelf); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO chat_rooms (site_id, id, name, direct, comments, listen, active_at) VALUES (?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (site_id, id) DO UPDATE SET name = COALESCE(NULLIF(excluded.name, ''), name), direct = excluded.direct, comments = excluded.comments, active_at = excluded.active_at`, siteID, room.ID, room.Name, room.Direct, room.Comments, !room.Direct && !room.Comments, time.Now().Unix()); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO chat_messages (site_id, room_id, id, sender_id, sender_name, automated, self, text, reply_to, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (site_id, room_id, id) DO UPDATE SET text = excluded.text`,
			siteID, room.ID, m.ID, m.Sender.ID, m.Sender.Name, m.Sender.Automated, m.Sender.Self, m.Text, m.ReplyTo, m.SentAt.Unix()); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `DELETE FROM chat_messages WHERE site_id = ? AND room_id = ? AND seq <= (SELECT seq FROM chat_messages WHERE site_id = ? AND room_id = ? ORDER BY seq DESC LIMIT 1 OFFSET ?)`, siteID, room.ID, siteID, room.ID, keepMessages)
		return err
	})
	return fresh, toSelf, err
}

func (s *Service) remove(ctx context.Context, siteID, roomID, id string) error {
	_, err := s.DB.Write.ExecContext(ctx, `DELETE FROM chat_messages WHERE site_id = ? AND room_id = ? AND id = ?`, siteID, roomID, id)
	return err
}

func (s *Service) describe(ctx context.Context, siteID, roomID, id, text string) error {
	_, err := s.DB.Write.ExecContext(ctx, `UPDATE chat_messages SET images = ? WHERE site_id = ? AND room_id = ? AND id = ?`, text, siteID, roomID, id)
	return err
}

// recent 按先后顺序返回最近的消息。
func (s *Service) recent(ctx context.Context, siteID, roomID string, limit int) ([]Message, error) {
	list, err := store.Query(ctx, s.DB.Read, func(r *sql.Rows) (m Message, err error) {
		var sent int64
		err = r.Scan(&m.Seq, &m.ID, &m.Sender.ID, &m.Sender.Name, &m.Sender.Automated, &m.Sender.Self, &m.Text, &m.Images, &m.ReplyTo, &sent)
		m.SentAt = time.Unix(sent, 0)
		return m, err
	}, `SELECT seq, id, sender_id, sender_name, automated, self, text, images, reply_to, sent_at FROM chat_messages WHERE site_id = ? AND room_id = ? ORDER BY seq DESC LIMIT ?`, siteID, roomID, limit)
	slices.Reverse(list)
	return list, err
}

// Cleanup 删除两周前的消息和两周没有动静的评论区。聊天室的设置保留。
func (s *Service) Cleanup(ctx context.Context) error {
	before := time.Now().AddDate(0, 0, -14).Unix()
	if _, err := s.DB.Write.ExecContext(ctx, `DELETE FROM chat_rooms WHERE comments = 1 AND active_at < ?`, before); err != nil {
		return err
	}
	_, err := s.DB.Write.ExecContext(ctx, `DELETE FROM chat_messages WHERE sent_at < ?`, before)
	return err
}
