package chat

import (
	"context"
	"database/sql"
	"slices"
	"time"

	"github.com/VOD-Studio/mofubot/internal/store"
)

const (
	keepLooks    = 30
	observeLimit = 60
)

// Look 是旁听时的一次考虑：开不开口，为什么。只保存在内存里，重启后清空。
type Look struct {
	At    time.Time `json:"at"`
	Spoke bool      `json:"spoke"`
	Why   string    `json:"why"`
}

func (l *live) look(v Look) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.looks = append(l.looks, v)
	l.looks = slices.Clone(l.looks[max(len(l.looks)-keepLooks, 0):])
}

// Heard 是后台看到的一条消息。
type Heard struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Self 表示是 MofuBot 说的，Automated 表示来自其他自动账号。
	Self      bool   `json:"self"`
	Automated bool   `json:"automated"`
	Text      string `json:"text"`
	// Images 是对图片内容的描述。
	Images string    `json:"images"`
	At     time.Time `json:"at"`
}

// Observation 是一个聊天室最近的情况。
type Observation struct {
	Messages []Heard `json:"messages"`
	Looks    []Look  `json:"looks"`
	// Thinking 表示正在考虑或组织回复。
	Thinking bool `json:"thinking"`
	// Private 表示这是私聊，不给管理员看内容。
	Private bool `json:"private"`
}

// Observe 让管理员查看一个群聊最近的对话和 MofuBot 的判断，消息从旧到新。私聊只属于对方，不返回内容。
func (s *Service) Observe(ctx context.Context, siteID, roomID string) (*Observation, error) {
	room, err := s.room(ctx, siteID, roomID)
	if err != nil {
		return nil, err
	}
	out := &Observation{Messages: []Heard{}, Looks: []Look{}, Private: room.Direct}
	if room.Direct {
		return out, nil
	}
	list, err := store.Query(ctx, s.DB.Read, func(r *sql.Rows) (v Heard, err error) {
		var sent int64
		err = r.Scan(&v.ID, &v.Name, &v.Self, &v.Automated, &v.Text, &v.Images, &sent)
		v.At = time.Unix(sent, 0).UTC()
		return v, err
	}, `SELECT id, sender_name, self, automated, text, images, sent_at FROM chat_messages WHERE site_id = ? AND room_id = ? ORDER BY seq DESC LIMIT ?`, siteID, roomID, observeLimit)
	if err != nil {
		return nil, err
	}
	slices.Reverse(list)
	out.Messages = append(out.Messages, list...)
	l := s.live(siteID, roomID)
	l.mu.Lock()
	defer l.mu.Unlock()
	out.Looks, out.Thinking = append(out.Looks, l.looks...), l.busy
	return out, nil
}
