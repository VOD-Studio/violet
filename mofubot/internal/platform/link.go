package platform

import (
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	"log/slog"
	"regexp"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

// Link 是平台上的人与网站用户的对应关系。
type Link struct {
	Person string `json:"person"`
	Name   string `json:"name"`
	// Owner 是网站用户，写法与长期记忆相同。
	Owner     string    `json:"owner"`
	CreatedAt time.Time `json:"created_at"`
}

// code 是一个还没有使用的验证码。
type code struct {
	siteID, owner string
	expires       time.Time
}

const codeLife = 10 * time.Minute

// Linkable 实现 chat.Outlet。
func (s *Service) Linkable(ctx context.Context, siteID string) (exists bool, err error) {
	err = s.DB.Read.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM platforms WHERE site_id = ? AND enabled = 1)`, siteID).Scan(&exists)
	return exists, err
}

// Code 见 chat.Outlet。person 是网站上的用户编号。
func (s *Service) Code(ctx context.Context, siteID, person string) (string, error) {
	if exists, err := s.Linkable(ctx, siteID); err != nil || !exists {
		return "", err
	}
	owner := "user:" + person
	v := rand.Text()[:8]
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.codes == nil {
		s.codes = map[string]code{}
	}
	for k, c := range s.codes {
		// 每个人只有最新的一个有效。
		if time.Now().After(c.expires) || (c.siteID == siteID && c.owner == owner) {
			delete(s.codes, k)
		}
	}
	s.codes[v] = code{siteID, owner, time.Now().Add(codeLife)}
	return v, nil
}

// redeem 使用一个验证码，返回对应的网站用户。
func (s *Service) redeem(siteID, v string) string {
	v = strings.ToUpper(v)
	s.mu.Lock()
	defer s.mu.Unlock()
	c, ok := s.codes[v]
	if !ok || c.siteID != siteID {
		return ""
	}
	delete(s.codes, v)
	if time.Now().After(c.expires) {
		return ""
	}
	return c.owner
}

var linkCommand = regexp.MustCompile(`^/(绑定|解绑|bind|unbind|start)(?:@\S+)?(?:\s+(\S+))?\s*$`)

// command 处理绑定命令。它们不进入聊天记录，模型看不到验证码。
func (s *Service) command(ctx context.Context, r *running, account Account, in protocol.ChatIncoming) (handled bool, err error) {
	match := linkCommand.FindStringSubmatch(strings.TrimSpace(in.Message.Text))
	if match == nil {
		return false, nil
	}
	name, value, person := match[1], match[2], in.Message.Sender.ID
	if !in.Room.Direct {
		if name != "绑定" && name != "bind" || value == "" {
			return false, nil
		}
		s.redeem(account.SiteID, value) // 群里的人都看到了，不能再用
		s.say(ctx, r, in, "绑定要私聊我，别人看到的验证码已经作废，去网站上重新拿一个吧")
		return true, nil
	}
	switch name {
	case "start":
		if value == "" {
			return false, nil // 第一次打开对话，当作打招呼
		}
		fallthrough
	case "绑定", "bind":
		owner := s.redeem(account.SiteID, value)
		if owner == "" {
			s.say(ctx, r, in, "验证码不对或者过期了。"+howToLink)
			return true, nil
		}
		if _, err := s.DB.Write.ExecContext(ctx, `INSERT INTO platform_links (platform_id, person, name, owner, created_at) VALUES (?, ?, ?, ?, ?)
			ON CONFLICT (platform_id, person) DO UPDATE SET name = excluded.name, owner = excluded.owner, created_at = excluded.created_at`,
			account.ID, person, clip(in.Message.Sender.Name, 80), owner, time.Now().Unix()); err != nil {
			return true, err
		}
		s.say(ctx, r, in, "绑好啦，我知道你是谁了。想解除就发 /unbind")
	default:
		if err := s.Unlink(ctx, account.SiteID, account.ID, person); err != nil && !errors.Is(err, store.ErrNotFound) {
			return true, err
		}
		s.say(ctx, r, in, "已经解绑")
	}
	return true, nil
}

const howToLink = "在网站上私聊我发送 /bind 就能拿到验证码，再回来发给我。"

// invite 提醒没有绑定的人，同一个人一天最多一次。
func (s *Service) invite(ctx context.Context, r *running, room, person string) {
	r.mu.Lock()
	again := time.Since(r.told[person]) < 24*time.Hour
	if len(r.told) > 10000 {
		clear(r.told)
	}
	r.told[person] = time.Now()
	r.mu.Unlock()
	if !again {
		s.say(ctx, r, protocol.ChatIncoming{Room: protocol.ChatRoom{ID: room}}, "这里要先绑定网站账号才能聊天。"+howToLink)
	}
}

// say 直接回复一句话，不经过模型，也不进入聊天记录。
func (s *Service) say(ctx context.Context, r *running, in protocol.ChatIncoming, text string) {
	if _, err := r.adapter.send(ctx, outgoing{ChatOutgoing: protocol.ChatOutgoing{ID: store.NewID("chat"), RoomID: in.Room.ID, Text: text, ReplyTo: in.Message.ID}}); err != nil {
		slog.Warn("平台消息没有送出", "error", err)
	}
}

// owner 返回平台上的人对应的网站用户，没有绑定时为空。
func (s *Service) owner(ctx context.Context, account, person string) (owner string, err error) {
	err = s.DB.Read.QueryRowContext(ctx, `SELECT owner FROM platform_links WHERE platform_id = ? AND person = ?`, account, person).Scan(&owner)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return owner, err
}

func (s *Service) links(ctx context.Context, account string) ([]Link, error) {
	return store.Query(ctx, s.DB.Read, func(rows *sql.Rows) (v Link, err error) {
		var created int64
		err = rows.Scan(&v.Person, &v.Name, &v.Owner, &created)
		v.CreatedAt = time.Unix(created, 0).UTC()
		return v, err
	}, `SELECT person, name, owner, created_at FROM platform_links WHERE platform_id = ? ORDER BY created_at DESC`, account)
}

// Unlink 解除一个人的绑定。
func (s *Service) Unlink(ctx context.Context, siteID, account, person string) error {
	return store.MustAffect(s.DB.Write.ExecContext(ctx, `DELETE FROM platform_links WHERE platform_id = (SELECT id FROM platforms WHERE id = ? AND site_id = ?) AND person = ?`, account, siteID, person))
}
