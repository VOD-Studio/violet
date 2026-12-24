package assistant

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"time"

	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

// Conversation 是一段对话。Owner 决定谁能看到它。
type Conversation struct {
	ID        string    `json:"id"`
	SiteID    string    `json:"-"`
	Owner     string    `json:"-"`
	Title     string    `json:"title"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`

	// summary 概括编号不大于 summaryUntil 的消息，它们不再以原文交给模型。
	summary      string
	summaryUntil int64
}

// StoredMessage 是保存下来的一条消息。
type StoredMessage struct {
	ID        int64     `json:"id"`
	Role      string    `json:"role"`
	Text      string    `json:"text"`
	Data      Extra     `json:"data"`
	CreatedAt time.Time `json:"created_at"`
}

// Extra 是消息的附加内容。
type Extra struct {
	Sources []Source `json:"sources,omitempty"`
	Actions []Action `json:"actions,omitempty"`
	// Steps 是展示给对方看的回答过程。
	Steps   []protocol.Step `json:"steps,omitempty"`
	Sticker string          `json:"sticker,omitempty"`
	// StickerCredit 是表情的作者与主页。
	StickerCredit *Source `json:"sticker_credit,omitempty"`
	// Pictures 是图片在本服务上的路径，用户消息里是他发来的，回答里是生成的。
	Pictures []string `json:"pictures,omitempty"`
	// Seen 是用户发来的图片的文字描述。
	Seen string `json:"seen,omitempty"`
}

// withoutThoughts 返回用来保存的副本：思考只在回答时展示，内容不写入历史。
func (e Extra) withoutThoughts() Extra {
	e.Steps = slices.Clone(e.Steps)
	for i := range e.Steps {
		if e.Steps[i].Kind == protocol.StepThink {
			e.Steps[i].Text = ""
		}
	}
	return e
}

// Source 是回答引用的站内内容。
type Source = protocol.Source

// Action 是回答过程中使用的功能。
type Action struct {
	Title  string `json:"title"`
	Status string `json:"status"`
	// Write 标记会修改数据的操作，后续对话需要让模型知道它已经发生。
	Write bool `json:"write,omitempty"`
}

func newID() string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func scanConversation(r *sql.Rows) (c Conversation, err error) {
	var created, updated int64
	err = r.Scan(&c.ID, &c.SiteID, &c.Owner, &c.Title, &created, &updated, &c.summary, &c.summaryUntil)
	c.CreatedAt, c.UpdatedAt = time.Unix(created, 0).UTC(), time.Unix(updated, 0).UTC()
	return c, err
}

const conversationColumns = `id, site_id, owner, title, created_at, updated_at, summary, summary_until`

// Conversations 列出所有者最近的对话。
func (a *Assistant) Conversations(ctx context.Context, siteID, owner string) ([]Conversation, error) {
	return store.Query(ctx, a.DB.Read, scanConversation, `SELECT `+conversationColumns+` FROM conversations WHERE site_id = ? AND owner = ? ORDER BY updated_at DESC LIMIT 50`, siteID, owner)
}

// Conversation 读取所有者的一段对话，不属于该所有者时视为不存在。
func (a *Assistant) Conversation(ctx context.Context, siteID, owner, id string) (*Conversation, error) {
	list, err := store.Query(ctx, a.DB.Read, scanConversation, `SELECT `+conversationColumns+` FROM conversations WHERE id = ? AND site_id = ? AND owner = ?`, id, siteID, owner)
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, store.ErrNotFound
	}
	return &list[0], nil
}

// DeleteConversation 删除所有者的一段对话。
func (a *Assistant) DeleteConversation(ctx context.Context, siteID, owner, id string) error {
	return store.MustAffect(a.DB.Write.ExecContext(ctx, `DELETE FROM conversations WHERE id = ? AND site_id = ? AND owner = ?`, id, siteID, owner))
}

// Messages 按时间顺序返回对话最近的消息。
func (a *Assistant) Messages(ctx context.Context, conversationID string, limit int) ([]StoredMessage, error) {
	return store.Query(ctx, a.DB.Read, func(r *sql.Rows) (m StoredMessage, err error) {
		var data string
		var created int64
		if err = r.Scan(&m.ID, &m.Role, &m.Text, &data, &created); err == nil {
			err = json.Unmarshal([]byte(data), &m.Data)
		}
		m.CreatedAt = time.Unix(created, 0).UTC()
		return m, err
	}, `SELECT * FROM (SELECT id, role, text, data, created_at FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id`, conversationID, limit)
}

func (a *Assistant) createConversation(ctx context.Context, siteID, owner, title string) (*Conversation, error) {
	now := time.Now().UTC().Truncate(time.Second)
	c := &Conversation{ID: newID(), SiteID: siteID, Owner: owner, Title: clip(title, 40), CreatedAt: now, UpdatedAt: now}
	_, err := a.DB.Write.ExecContext(ctx, `INSERT INTO conversations (id, site_id, owner, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`, c.ID, siteID, owner, c.Title, now.Unix(), now.Unix())
	return c, err
}

func (a *Assistant) saveMessage(ctx context.Context, conversationID, role, text string, extra Extra) (id int64, err error) {
	raw, err := json.Marshal(extra)
	if err != nil {
		return 0, err
	}
	now := time.Now().Unix()
	err = a.DB.Tx(ctx, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, `INSERT INTO messages (conversation_id, role, text, data, created_at) VALUES (?, ?, ?, ?, ?)`, conversationID, role, text, string(raw), now)
		if err != nil {
			return err
		}
		if id, err = res.LastInsertId(); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `UPDATE conversations SET updated_at = ? WHERE id = ?`, now, conversationID)
		return err
	})
	return id, err
}

// picturePath 是图片在消息里的写法，窗口取出编号后带着身份读取，不能直接打开。
const picturePath = "/v1/pictures/"

func (a *Assistant) savePicture(ctx context.Context, conversationID, mime string, data []byte) (string, error) {
	id := newID()
	_, err := a.DB.Write.ExecContext(ctx, `INSERT INTO pictures (id, conversation_id, mime, data, created_at) VALUES (?, ?, ?, ?, ?)`, id, conversationID, mime, data, time.Now().Unix())
	return picturePath + id, err
}

// Picture 读取对话里的图片，只有对话的所有者能读到。
func (a *Assistant) Picture(ctx context.Context, siteID, owner, id string) (data []byte, mime string, err error) {
	err = a.DB.Read.QueryRowContext(ctx, `SELECT p.data, p.mime FROM pictures p JOIN conversations c ON c.id = p.conversation_id WHERE p.id = ? AND c.site_id = ? AND c.owner = ?`, id, siteID, owner).Scan(&data, &mime)
	if errors.Is(err, sql.ErrNoRows) {
		err = store.ErrNotFound
	}
	return data, mime, err
}

// Notify 主动写入一条消息并标记未读，对话已经不存在时另开一段。返回实际写入的对话。
func (a *Assistant) Notify(ctx context.Context, siteID, owner, conversationID, text string) (string, error) {
	c, err := a.Conversation(ctx, siteID, owner, conversationID)
	if errors.Is(err, store.ErrNotFound) {
		c, err = a.createConversation(ctx, siteID, owner, text)
	}
	if err != nil {
		return "", err
	}
	if _, err := a.saveMessage(ctx, c.ID, "assistant", text, Extra{}); err != nil {
		return "", err
	}
	_, err = a.DB.Write.ExecContext(ctx, `UPDATE conversations SET unread = 1 WHERE id = ?`, c.ID)
	return c.ID, err
}

// Unread 返回最近一段有未读消息的对话，没有时为空。
func (a *Assistant) Unread(ctx context.Context, siteID, owner string) (id string, err error) {
	err = a.DB.Read.QueryRowContext(ctx, `SELECT id FROM conversations WHERE site_id = ? AND owner = ? AND unread = 1 ORDER BY updated_at DESC LIMIT 1`, siteID, owner).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return id, err
}

// MarkRead 把对话标为已读。
func (a *Assistant) MarkRead(ctx context.Context, siteID, owner, id string) error {
	return store.MustAffect(a.DB.Write.ExecContext(ctx, `UPDATE conversations SET unread = 0 WHERE id = ? AND site_id = ? AND owner = ?`, id, siteID, owner))
}

// Cleanup 删除超过保留期限的对话与回答过程。
func (a *Assistant) Cleanup(ctx context.Context) error {
	if _, err := a.DB.Write.ExecContext(ctx, `DELETE FROM traces WHERE created_at < ?`, time.Now().AddDate(0, 0, -traceDays).Unix()); err != nil {
		return err
	}
	sites, err := a.Sites.List(ctx)
	if err != nil {
		return err
	}
	for _, s := range sites {
		v, err := a.Settings.Get(ctx, s.ID)
		if err != nil {
			return err
		}
		if v.RetentionDays == 0 {
			continue
		}
		if _, err := a.DB.Write.ExecContext(ctx, `DELETE FROM conversations WHERE site_id = ? AND updated_at < ?`, s.ID, time.Now().AddDate(0, 0, -v.RetentionDays).Unix()); err != nil {
			return err
		}
	}
	return nil
}

func clip(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n]) + "…"
	}
	return s
}
