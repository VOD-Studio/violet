package site

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

const maxAdded = 500

// Added 是管理员在后台补充的资料，与网站推送的内容一起检索，对所有访客公开。
type Added struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	// Body 是正文，列出时不返回。
	Body string `json:"body,omitempty"`
	// URL 是可选的出处，为空时回答不附链接。
	URL       string    `json:"url"`
	UpdatedAt time.Time `json:"updated_at"`
}

// AddedList 按更新时间列出补充的资料，不含正文。
func (s *Service) AddedList(ctx context.Context, siteID string) ([]Added, error) {
	return store.Query(ctx, s.db.Read, func(r *sql.Rows) (v Added, err error) {
		var updated int64
		err = r.Scan(&v.ID, &v.Title, &v.URL, &updated)
		v.UpdatedAt = time.Unix(updated, 0).UTC()
		return v, err
	}, `SELECT id, json_extract(data, '$.title'), json_extract(data, '$.url'), updated_at FROM documents WHERE site_id = ? AND added = 1 ORDER BY updated_at DESC, rowid DESC`, siteID)
}

// Added 返回一份补充的资料。
func (s *Service) Added(ctx context.Context, siteID, id string) (*Added, error) {
	d, err := scanJSON[protocol.Document](s.db.Read.QueryRowContext(ctx, `SELECT data FROM documents WHERE site_id = ? AND id = ? AND added = 1`, siteID, id))
	if err != nil {
		return nil, err
	}
	return &Added{ID: d.ID, Title: d.Title, Body: d.Body, URL: d.URL, UpdatedAt: d.UpdatedAt}, nil
}

// SaveAdded 新增或修改补充的资料，ID 为空时新增。
func (s *Service) SaveAdded(ctx context.Context, siteID string, v Added) (*Added, error) {
	var saved *Added
	err := s.db.Tx(ctx, func(tx *sql.Tx) (err error) {
		saved, err = s.SaveAddedIn(ctx, tx, siteID, v)
		return err
	})
	return saved, err
}

// SaveAddedIn 与 SaveAdded 相同，在调用方的事务里保存。
func (s *Service) SaveAddedIn(ctx context.Context, tx *sql.Tx, siteID string, v Added) (*Added, error) {
	v.Title, v.Body, v.URL = strings.TrimSpace(v.Title), strings.TrimSpace(v.Body), strings.TrimSpace(v.URL)
	if v.Title == "" || len(v.Title) > 500 || v.Body == "" {
		return nil, fmt.Errorf("%w: 需要标题（最多 500 字节）和正文", ErrInvalid)
	}
	if v.URL != "" {
		if u, err := url.Parse(v.URL); err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
			return nil, fmt.Errorf("%w: 出处应为 http 或 https 地址", ErrInvalid)
		}
	}
	created := v.ID == ""
	if created {
		v.ID = store.NewID("added")
	}
	v.UpdatedAt = s.now().UTC().Truncate(time.Second)
	sum := sha256.Sum256([]byte(v.Title + "\n" + v.URL + "\n" + v.Body))
	doc := protocol.Document{
		ID: v.ID, Type: "mofubot_added", TypeLabel: "补充资料", Title: v.Title, Body: v.Body, URL: v.URL,
		UpdatedAt: v.UpdatedAt, Revision: hex.EncodeToString(sum[:]),
	}
	if err := doc.Validate(); err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalid, err)
	}
	if created {
		var known bool
		var count int
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM sites WHERE id = ?1), (SELECT count(*) FROM documents WHERE site_id = ?1 AND added = 1)`, siteID).Scan(&known, &count); err != nil {
			return nil, err
		}
		if !known {
			return nil, store.ErrNotFound
		}
		if count >= maxAdded {
			return nil, fmt.Errorf("%w: 最多补充 %d 份资料", ErrInvalid, maxAdded)
		}
	} else {
		var exists bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM documents WHERE site_id = ? AND id = ? AND added = 1)`, siteID, v.ID).Scan(&exists); err != nil {
			return nil, err
		}
		if !exists {
			return nil, store.ErrNotFound
		}
	}
	if err := s.saveDocument(ctx, tx, siteID, doc, true); err != nil {
		return nil, err
	}
	return &v, nil
}

// DeleteAdded 删除补充的资料。
func (s *Service) DeleteAdded(ctx context.Context, siteID, id string) error {
	return s.db.Tx(ctx, func(tx *sql.Tx) error {
		return s.removeDocuments(ctx, tx, siteID, `SELECT rowid FROM documents WHERE site_id = ? AND id = ? AND added = 1`, siteID, id)
	})
}
