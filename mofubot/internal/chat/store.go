package chat

import (
	"context"
	"database/sql"
	"slices"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

// keepMessages 是每个聊天室保留的消息数，digestMessages 是整理记忆和学说法时一次读取的消息数。
const keepMessages, digestMessages = 5000, 300

// Room 是一个聊天室及其设置。
type Room struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Direct bool   `json:"direct"`
	// Platform 是网站以外的平台名称，在网站上时为空。只在列出聊天室时填写。
	Platform string `json:"platform"`
	// Comments 表示评论区，每次只回一条。
	Comments bool `json:"comments"`
	// Listen 开启旁听，允许在没有被 @ 时插话。新的群聊默认开启。
	Listen bool `json:"listen"`
	// Learn 开启后从这个聊天室学习说法与词语，私聊和评论区不会学习。
	Learn bool `json:"learn"`
	// Remember 开启后记住这个聊天室里的事，只用在这里。默认开启，评论区没有记忆。
	Remember bool `json:"remember"`
	// Circle 相同的群聊互通：共用记住的事和说法，也知道彼此最近在聊什么。为空表示不互通，私聊和评论区不能互通。
	Circle string `json:"circle"`
	// Announce 开启后，网站或 MofuBot 更新时把更新日志发到这个群。默认关闭，私聊和评论区不能开启。
	Announce bool `json:"announce"`
	// Frequency 覆盖网站的积极程度，nil 表示沿用。
	Frequency   *float64  `json:"frequency"`
	PausedUntil time.Time `json:"paused_until"`
	ActiveAt    time.Time `json:"active_at"`
	// Last 是最近一条消息的开头，私聊为空。只在列出聊天室时填写。
	Last string `json:"last"`
}

// Message 是保存下来的一条聊天消息。
type Message struct {
	Seq     int64
	ID      string
	Sender  protocol.ChatSender
	Text    string
	Images  string
	ReplyTo string
	// Quote 是被引用的话，写成“名字：内容”，不知道时为空。
	Quote     string
	SentAt    time.Time
	Mentioned bool
}

func scanRoom(r *sql.Rows) (v Room, err error) {
	var paused, active int64
	err = r.Scan(&v.ID, &v.Name, &v.Direct, &v.Comments, &v.Listen, &v.Learn, &v.Remember, &v.Circle, &v.Announce, &v.Frequency, &paused, &active)
	v.PausedUntil, v.ActiveAt = time.Unix(paused, 0).UTC(), time.Unix(active, 0).UTC()
	return v, err
}

const roomColumns = `id, name, direct, comments, listen, learn, remember, circle, announce, frequency, paused_until, active_at`

// Rooms 列出网站的聊天室，不含评论区，最近活跃的在前。
func (s *Service) Rooms(ctx context.Context, siteID string) ([]Room, error) {
	list, err := store.Query(ctx, s.DB.Read, scanRoom, `SELECT `+roomColumns+` FROM chat_rooms WHERE site_id = ? AND comments = 0 ORDER BY active_at DESC LIMIT 200`, siteID)
	if err != nil {
		return nil, err
	}
	last := map[string]string{}
	if _, err := store.Query(ctx, s.DB.Read, func(r *sql.Rows) (struct{}, error) {
		var room, text string
		err := r.Scan(&room, &text)
		last[room] = clip(text, 60)
		return struct{}{}, err
	}, `SELECT room_id, text FROM chat_messages WHERE seq IN (SELECT max(m.seq) FROM chat_messages m JOIN chat_rooms r ON r.site_id = m.site_id AND r.id = m.room_id
		WHERE m.site_id = ? AND r.comments = 0 AND r.direct = 0 GROUP BY m.room_id)`, siteID); err != nil {
		return nil, err
	}
	for i := range list {
		list[i].Last = last[list[i].ID]
		if s.Outlet != nil && strings.HasPrefix(list[i].ID, ExternalPrefix) {
			list[i].Platform = s.Outlet.Reach(list[i].ID).Platform
		}
	}
	return list, nil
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

// SaveRoom 修改聊天室的旁听、学习、记忆、互通、更新通知、频率与暂停设置。开启之前的消息不会被学习或记住。
func (s *Service) SaveRoom(ctx context.Context, siteID string, v Room) (*Room, error) {
	if v.Frequency != nil && (*v.Frequency < 0 || *v.Frequency > 1) || len(v.Circle) > 200 {
		return nil, ErrInvalid
	}
	if err := store.MustAffect(s.DB.Write.ExecContext(ctx, `UPDATE chat_rooms SET listen = ?, frequency = ?,
		learned_seq = CASE WHEN learn = 0 THEN (SELECT COALESCE(MAX(seq), 0) FROM chat_messages) ELSE learned_seq END,
		remembered_seq = CASE WHEN remember = 0 THEN (SELECT COALESCE(MAX(seq), 0) FROM chat_messages) ELSE remembered_seq END,
		learn = ? AND direct = 0 AND comments = 0, remember = ? AND comments = 0, circle = CASE WHEN direct = 0 AND comments = 0 THEN ? ELSE '' END,
		announce = ? AND direct = 0 AND comments = 0, announced_version = CASE WHEN announce THEN announced_version ELSE '' END, paused_until = ? WHERE site_id = ? AND id = ?`, v.Listen, v.Frequency, v.Learn, v.Remember, v.Circle, v.Announce, max(v.PausedUntil.Unix(), 0), siteID, v.ID)); err != nil {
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
		// 内容改过之后，由它得出的记忆可能不再成立。原文已经清理的旧消息无从比较，同样处理。
		if _, err := tx.ExecContext(ctx, forgetSource+` AND NOT EXISTS (SELECT 1 FROM chat_messages WHERE site_id = ?1 AND room_id = ?2 AND id = ?3 AND text = ?4)`, siteID, room.ID, m.ID, m.Text); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO chat_messages (site_id, room_id, id, sender_id, sender_name, automated, self, admin, text, reply_to, quote, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (site_id, room_id, id) DO UPDATE SET text = excluded.text`,
			siteID, room.ID, m.ID, m.Sender.ID, m.Sender.Name, m.Sender.Automated, m.Sender.Self, m.Sender.Admin, m.Text, m.ReplyTo, quoted(m.Quote), m.SentAt.Unix()); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `DELETE FROM chat_messages WHERE site_id = ? AND room_id = ? AND seq <= (SELECT seq FROM chat_messages WHERE site_id = ? AND room_id = ? ORDER BY seq DESC LIMIT 1 OFFSET ?)`, siteID, room.ID, siteID, room.ID, keepMessages)
		return err
	})
	return fresh, toSelf, err
}

// forgetSource 删除依据某条消息得出的记忆。
const forgetSource = `DELETE FROM room_memories WHERE site_id = ?1 AND room_id = ?2 AND EXISTS (SELECT 1 FROM json_each(sources) WHERE value = ?3)`

// remove 删除撤回的消息，由它得出的记忆一并删除。
func (s *Service) remove(ctx context.Context, siteID, roomID, id string) error {
	return s.DB.Tx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, forgetSource, siteID, roomID, id); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE chat_messages SET quote = '' WHERE site_id = ? AND room_id = ? AND reply_to = ?`, siteID, roomID, id); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `DELETE FROM chat_messages WHERE site_id = ? AND room_id = ? AND id = ?`, siteID, roomID, id)
		return err
	})
}

func (s *Service) describe(ctx context.Context, siteID, roomID, id, text string) error {
	_, err := s.DB.Write.ExecContext(ctx, `UPDATE chat_messages SET images = ? WHERE site_id = ? AND room_id = ? AND id = ?`, text, siteID, roomID, id)
	return err
}

// heard 把语音说的内容接在消息文字后面。
func (s *Service) heard(ctx context.Context, siteID, roomID, id, text string) error {
	_, err := s.DB.Write.ExecContext(ctx, `UPDATE chat_messages SET text = text || ? WHERE site_id = ? AND room_id = ? AND id = ?`, "［语音内容："+text+"］", siteID, roomID, id)
	return err
}

// quoteLimit 是保存的引用内容长度。
const quoteLimit = 500

// quoted 把网站给出的引用写成一行。
func quoted(q *protocol.ChatQuote) string {
	if q == nil || strings.TrimSpace(q.Text) == "" {
		return ""
	}
	name := q.Name
	if q.Self {
		name = "你"
	}
	return clip(name, 100) + "：" + clip(strings.TrimSpace(q.Text), quoteLimit)
}

// recent 按先后顺序返回最近的消息。
func (s *Service) recent(ctx context.Context, siteID, roomID string, limit int) ([]Message, error) {
	list, err := store.Query(ctx, s.DB.Read, func(r *sql.Rows) (m Message, err error) {
		var sent int64
		err = r.Scan(&m.Seq, &m.ID, &m.Sender.ID, &m.Sender.Name, &m.Sender.Automated, &m.Sender.Self, &m.Sender.Admin, &m.Text, &m.Images, &m.ReplyTo, &m.Quote, &sent)
		m.SentAt = time.Unix(sent, 0)
		return m, err
	}, `SELECT seq, id, sender_id, sender_name, automated, self, admin, text, images, reply_to,
		COALESCE((SELECT CASE WHEN q.self THEN '你' ELSE q.sender_name END || '：' || q.text || CASE WHEN q.images = '' THEN '' ELSE '［图片：' || q.images || '］' END
			FROM chat_messages q WHERE q.site_id = m.site_id AND q.room_id = m.room_id AND q.id = m.reply_to), m.quote), sent_at
		FROM chat_messages m WHERE site_id = ? AND room_id = ? ORDER BY seq DESC LIMIT ?`, siteID, roomID, limit)
	slices.Reverse(list)
	return list, err
}

// Day 概括一段时间里的聊天，只含数量、心情和公开评论，不含聊天室里说了什么。
type Day struct {
	Rooms, Messages int
	Mood            string
	// Comments 是公开评论区里的对话。
	Comments []string
}

// Since 概括某个时刻之后的聊天。
func (s *Service) Since(ctx context.Context, siteID string, from time.Time) (d Day, err error) {
	if err = s.DB.Read.QueryRowContext(ctx, `SELECT count(DISTINCT m.room_id), count(*) FROM chat_messages m JOIN chat_rooms r ON r.site_id = m.site_id AND r.id = m.room_id
		WHERE m.site_id = ? AND r.comments = 0 AND m.self = 0 AND m.sent_at >= ?`, siteID, from.Unix()).Scan(&d.Rooms, &d.Messages); err != nil {
		return d, err
	}
	d.Comments, err = store.Query(ctx, s.DB.Read, func(r *sql.Rows) (string, error) {
		var room, name, text string
		var self bool
		err := r.Scan(&room, &name, &self, &text)
		if self {
			name = "你"
		}
		return room + "｜" + name + "：" + clip(text, 200), err
	}, `SELECT r.name, m.sender_name, m.self, m.text FROM chat_messages m JOIN chat_rooms r ON r.site_id = m.site_id AND r.id = m.room_id
		WHERE m.site_id = ? AND r.comments = 1 AND m.sent_at >= ? ORDER BY m.seq DESC LIMIT 20`, siteID, from.Unix())
	slices.Reverse(d.Comments)
	_, p, profileErr := s.profile(ctx, siteID, "")
	if err == nil {
		err = profileErr
	}
	if m := s.Assistant.Moods.Current(ctx, siteID, p); m.At.After(from) {
		d.Mood = m.Text
	}
	return d, err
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
