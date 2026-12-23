// Package knowledge 索引网站推送的公开内容，并按关键词与语义检索。
package knowledge

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/binary"
	"encoding/json"
	"errors"
	"log/slog"
	"math"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

// Index 维护并查询内容索引。
type Index struct {
	db     *store.DB
	models *models.Service
	wake   chan struct{}
}

// New 创建索引。
func New(db *store.DB, m *models.Service) *Index {
	return &Index{db: db, models: m, wake: make(chan struct{}, 1)}
}

// DocumentSaved 重建一份内容的索引。
func (x *Index) DocumentSaved(ctx context.Context, tx *sql.Tx, siteID string, rowID int64, doc protocol.Document) error {
	if err := x.DocumentRemoved(ctx, tx, siteID, rowID); err != nil {
		return err
	}
	chunks := split(doc.Body)
	head := strings.Join(append([]string{doc.TypeLabel, doc.Summary, doc.Author}, doc.Tags...), " ")
	if len(chunks) == 0 {
		chunks = []string{cmp.Or(strings.TrimSpace(doc.Summary), doc.Title)}
	}
	title := indexTokens(doc.Title)
	for i, text := range chunks {
		res, err := tx.ExecContext(ctx, `INSERT INTO chunks (document, site_id, position, text) VALUES (?, ?, ?, ?)`, rowID, siteID, i, text)
		if err != nil {
			return err
		}
		id, err := res.LastInsertId()
		if err != nil {
			return err
		}
		// 类型、摘要与标签只跟随第一块，避免长文因块数多而重复计分。
		if i == 0 {
			text = head + "\n" + text
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO chunks_fts (rowid, title, body) VALUES (?, ?, ?)`, id, title, indexTokens(text)); err != nil {
			return err
		}
	}
	x.Wake()
	return nil
}

// DocumentRemoved 删除一份内容的索引，全文索引由触发器同步。
func (x *Index) DocumentRemoved(ctx context.Context, tx *sql.Tx, _ string, rowID int64) error {
	_, err := tx.ExecContext(ctx, `DELETE FROM chunks WHERE document = ?`, rowID)
	return err
}

// Wake 提醒后台任务补齐向量。
func (x *Index) Wake() {
	select {
	case x.wake <- struct{}{}:
	default:
	}
}

// 补齐向量失败后每次等待的时间加倍，有新内容或更换模型时重新开始。
const (
	retryMin = time.Minute
	retryMax = 6 * time.Hour
)

// Run 在后台为内容补齐向量，直到 ctx 取消。未配置向量模型时不做任何事。
func (x *Index) Run(ctx context.Context) {
	timer := time.NewTimer(0)
	defer timer.Stop()
	retry := retryMin
	for {
		select {
		case <-ctx.Done():
			return
		case <-x.wake:
			retry = retryMin
		case <-timer.C:
		}
		wait := 10 * time.Minute
		for {
			n, err := x.embedBatch(ctx)
			if err != nil {
				if ctx.Err() == nil {
					slog.Warn("计算内容向量失败", "error", err, "retry", retry.String())
				}
				wait, retry = retry, min(retry*2, retryMax)
			}
			if n == 0 || err != nil {
				break
			}
			retry = retryMin
		}
		timer.Reset(wait)
	}
}

func (x *Index) embedBatch(ctx context.Context) (int, error) {
	model := x.models.EmbeddingModel(ctx)
	if model == "" {
		return 0, nil
	}
	type item struct {
		id         int64
		site, text string
	}
	items, err := store.Query(ctx, x.db.Read, func(r *sql.Rows) (i item, err error) {
		var title string
		err = r.Scan(&i.id, &i.site, &title, &i.text)
		i.text = title + "\n" + i.text
		return i, err
	}, `SELECT c.id, c.site_id, json_extract(d.data, '$.title'), c.text FROM chunks c JOIN documents d ON d.rowid = c.document WHERE c.vector_model <> ? ORDER BY c.site_id, c.id LIMIT 32`, model)
	if err != nil || len(items) == 0 {
		return 0, err
	}
	// 同一批只含一个站点，用量才能归到对应站点。
	if i := slices.IndexFunc(items, func(i item) bool { return i.site != items[0].site }); i > 0 {
		items = items[:i]
	}
	texts := make([]string, len(items))
	for i, v := range items {
		texts[i] = v.text
	}
	vectors, used, err := x.models.Embed(ctx, items[0].site, texts)
	if err != nil {
		return 0, err
	}
	return len(items), x.db.Tx(ctx, func(tx *sql.Tx) error {
		for i, v := range items {
			if _, err := tx.ExecContext(ctx, `UPDATE chunks SET vector = ?, vector_model = ? WHERE id = ?`, EncodeVector(vectors[i]), used, v.id); err != nil {
				return err
			}
		}
		return nil
	})
}

// EncodeVector 归一化后编码，便于保存与比较。
func EncodeVector(v []float32) []byte {
	var sum float64
	for _, f := range v {
		sum += float64(f) * float64(f)
	}
	norm := float32(math.Sqrt(sum))
	if norm == 0 {
		norm = 1
	}
	out := make([]byte, 0, len(v)*4)
	for _, f := range v {
		out = binary.LittleEndian.AppendUint32(out, math.Float32bits(f/norm))
	}
	return out
}

// Similarity 返回两个 EncodeVector 结果的余弦相似度，维度不同时为 -1。
func Similarity(a, b []byte) float64 {
	if len(a) != len(b) {
		return -1
	}
	var sum float64
	for i := 0; i+4 <= len(a); i += 4 {
		sum += float64(math.Float32frombits(binary.LittleEndian.Uint32(a[i:]))) * float64(math.Float32frombits(binary.LittleEndian.Uint32(b[i:])))
	}
	return sum
}

// Query 是检索条件。Text 为空时按时间倒序列出。
type Query struct {
	Text  string
	Type  string
	Tag   string
	Limit int
}

// Hit 是一条检索结果。
type Hit struct {
	ID        string    `json:"id"`
	Type      string    `json:"type"`
	Title     string    `json:"title"`
	URL       string    `json:"url"`
	Author    string    `json:"author,omitempty"`
	UpdatedAt time.Time `json:"updated_at"`
	Excerpt   string    `json:"excerpt"`
}

// Search 检索站点的公开内容。
func (x *Index) Search(ctx context.Context, siteID string, q Query) ([]Hit, error) {
	if q.Limit <= 0 || q.Limit > 20 {
		q.Limit = 6
	}
	filter, args := `d.site_id = ?`, []any{siteID}
	if q.Type != "" {
		filter += ` AND json_extract(d.data, '$.type') = ?`
		args = append(args, q.Type)
	}
	if q.Tag != "" {
		filter += ` AND EXISTS (SELECT 1 FROM json_each(d.data, '$.tags') t WHERE t.value = ? COLLATE NOCASE)`
		args = append(args, q.Tag)
	}
	match := matchQuery(q.Text)
	if match == "" {
		return store.Query(ctx, x.db.Read, scanHit, `SELECT d.data, coalesce((SELECT text FROM chunks WHERE document = d.rowid AND position = 0), '') FROM documents d WHERE `+filter+` ORDER BY d.updated_at DESC, d.id LIMIT ?`, append(args, q.Limit)...)
	}

	ids := func(r *sql.Rows) (id int64, err error) { err = r.Scan(&id); return id, err }
	lexical, err := store.Query(ctx, x.db.Read, ids, `SELECT c.id FROM chunks_fts f JOIN chunks c ON c.id = f.rowid JOIN documents d ON d.rowid = c.document WHERE chunks_fts MATCH ? AND `+filter+` ORDER BY bm25(chunks_fts, 4.0, 1.0) LIMIT 60`, append([]any{match}, args...)...)
	if err != nil {
		return nil, err
	}
	semantic, err := x.semantic(ctx, siteID, q.Text, filter, args)
	if err != nil {
		// 向量服务故障时仍能用关键词回答。
		slog.Warn("语义检索失败，改用关键词检索", "error", err)
	}

	// 用倒数排名融合两种结果，不需要对齐两种分数的量纲。
	score := map[int64]float64{}
	for _, list := range [][]int64{lexical, semantic} {
		for rank, id := range list {
			score[id] += 1 / float64(60+rank)
		}
	}
	ranked := make([]int64, 0, len(score))
	for id := range score {
		ranked = append(ranked, id)
	}
	slices.SortFunc(ranked, func(a, b int64) int { return cmp.Or(cmp.Compare(score[b], score[a]), cmp.Compare(a, b)) })

	hits, seen := []Hit{}, map[string]int{}
	for _, id := range ranked {
		found, err := store.Query(ctx, x.db.Read, scanHit, `SELECT d.data, c.text FROM chunks c JOIN documents d ON d.rowid = c.document WHERE c.id = ?`, id)
		if err != nil {
			return nil, err
		}
		if len(found) == 0 {
			continue
		}
		h := found[0]
		if i, ok := seen[h.ID]; ok {
			if len(hits[i].Excerpt) < 4000 {
				hits[i].Excerpt += "\n……\n" + h.Excerpt
			}
			continue
		}
		if len(hits) == q.Limit {
			continue
		}
		seen[h.ID] = len(hits)
		hits = append(hits, h)
	}
	return hits, nil
}

// semantic 逐条比较向量。单站点数万块以内足够快，更大规模再换向量索引。
func (x *Index) semantic(ctx context.Context, siteID, text, filter string, args []any) ([]int64, error) {
	model := x.models.EmbeddingModel(ctx)
	if model == "" {
		return nil, nil
	}
	vectors, used, err := x.models.Embed(ctx, siteID, []string{text})
	if err != nil {
		return nil, err
	}
	query := EncodeVector(vectors[0])
	type scored struct {
		id    int64
		score float64
	}
	var buf sql.RawBytes
	list, err := store.Query(ctx, x.db.Read, func(r *sql.Rows) (s scored, err error) {
		err = r.Scan(&s.id, &buf)
		s.score = Similarity(query, buf)
		return s, err
	}, `SELECT c.id, c.vector FROM chunks c JOIN documents d ON d.rowid = c.document WHERE c.vector_model = ? AND `+filter, append([]any{used}, args...)...)
	if err != nil {
		return nil, err
	}
	slices.SortFunc(list, func(a, b scored) int { return cmp.Compare(b.score, a.score) })
	out := make([]int64, 0, 40)
	for _, s := range list[:min(len(list), 40)] {
		out = append(out, s.id)
	}
	return out, nil
}

func scanHit(r *sql.Rows) (Hit, error) {
	var data, text string
	if err := r.Scan(&data, &text); err != nil {
		return Hit{}, err
	}
	var d protocol.Document
	err := json.Unmarshal([]byte(data), &d)
	return Hit{ID: d.ID, Type: d.Type, Title: d.Title, URL: d.URL, Author: d.Author, UpdatedAt: d.UpdatedAt, Excerpt: text}, err
}

// TypeCount 是一种内容的数量。
type TypeCount struct {
	Type  string
	Label string
	Count int
}

// Overview 统计站点各类内容的数量。
func (x *Index) Overview(ctx context.Context, siteID string) ([]TypeCount, error) {
	return store.Query(ctx, x.db.Read, func(r *sql.Rows) (t TypeCount, err error) {
		err = r.Scan(&t.Type, &t.Label, &t.Count)
		return t, err
	}, `SELECT json_extract(data, '$.type') t, max(coalesce(json_extract(data, '$.type_label'), '')), count(*) FROM documents WHERE site_id = ? GROUP BY t ORDER BY count(*) DESC LIMIT 30`, siteID)
}

// ByURL 按页面地址查找内容，忽略查询参数、锚点与末尾斜杠。
func (x *Index) ByURL(ctx context.Context, siteID, address string) (*protocol.Document, error) {
	u, err := url.Parse(address)
	if err != nil || u.Host == "" {
		return nil, store.ErrNotFound
	}
	u.RawQuery, u.Fragment = "", ""
	// 网站可以用站内相对路径登记地址，因此同时比较完整地址与路径。
	clean, path := strings.TrimRight(u.String(), "/"), strings.TrimRight(u.EscapedPath(), "/")
	var data string
	err = x.db.Read.QueryRowContext(ctx, `SELECT data FROM documents WHERE site_id = ? AND rtrim(json_extract(data, '$.url'), '/') IN (?, nullif(?, '')) LIMIT 1`, siteID, clean, path).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, store.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	var d protocol.Document
	return &d, json.Unmarshal([]byte(data), &d)
}
