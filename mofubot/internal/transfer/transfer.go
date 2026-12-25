// Package transfer 把一个网站的数据导出成文件，并合并到另一套部署。
package transfer

import (
	"bufio"
	"compress/gzip"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/chat"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/internal/songbook"
	"github.com/VOD-Studio/mofubot/internal/sticker"
	"github.com/VOD-Studio/mofubot/internal/store"
)

const (
	format = "mofubot-site/1"
	// maxUnpacked 限制解压后的大小，避免很小的文件占满磁盘。
	maxUnpacked = 4 << 30
)

// ErrInvalid 表示文件不能导入。
var ErrInvalid = errors.New("这个文件不能导入")

// 可以单独选择的内容。
const (
	KindPersonas      = "personas"
	KindSettings      = "settings"
	KindRooms         = "rooms"
	KindMemories      = "memories"
	KindConversations = "conversations"
	KindStickers      = "stickers"
	KindSongs         = "songs"
	KindVoices        = "voices"
	KindDocuments     = "documents"
)

// Kinds 是全部内容，按导入的先后排列。
var Kinds = []string{KindPersonas, KindSettings, KindRooms, KindMemories, KindConversations, KindStickers, KindSongs, KindVoices, KindDocuments}

// table 说明一张表怎样导出与合并。
type table struct {
	kind, name string
	columns    []string
	// key 相同的行视为已经存在，保留目标里的。
	key []string
	// global 表示不属于某个网站。
	global bool
	// binary 是二进制的列，在文件里用 base64 表示。
	binary string
	// where 与 order 限定导出的行与顺序，from 在需要关联其他表时替换表名。
	where, order, from string
	// added 是后来增加的列和它的默认值，早先导出的文件里没有。
	added map[string]any
	// uncounted 的行不单独计数。
	uncounted bool
}

// onSite 排除其他平台上的聊天室。平台账号不随数据搬家，它们到了新的部署没有对应的聊天室。
func onSite(column string) string { return column + " NOT LIKE '" + chat.ExternalPrefix + "%'" }

const ofConversation = "JOIN conversations c ON c.id = t.conversation_id"

var tables = []table{
	{kind: KindPersonas, name: "personas", columns: []string{"id", "data", "created_at", "updated_at"}, key: []string{"id"}, global: true},
	{kind: KindSettings, name: "site_settings", columns: []string{"data"}},
	{kind: KindRooms, name: "chat_rooms", columns: []string{"id", "name", "direct", "listen", "frequency", "active_at", "comments", "learn", "remember", "circle", "announce"}, added: map[string]any{"circle": "", "announce": json.Number("0")}, key: []string{"id"}, where: onSite("t.id")},
	{kind: KindRooms, name: "learned", columns: []string{"id", "room_id", "kind", "subject", "content", "status", "seen", "updated_at"}, key: []string{"room_id", "kind", "subject"}, where: onSite("t.room_id")},
	{kind: KindMemories, name: "forgotten_people", columns: []string{"person", "name", "resumed_seq"}, key: []string{"person"}, uncounted: true},
	{kind: KindMemories, name: "memory_owners", columns: []string{"owner", "enabled", "shared", "profile"}, added: map[string]any{"shared": json.Number("0")}, key: []string{"owner"}, uncounted: true},
	{kind: KindMemories, name: "memories", columns: []string{"id", "owner", "kind", "content", "importance", "entities", "created_at", "updated_at"}, key: []string{"owner", "content"}},
	{kind: KindMemories, name: "room_memories", columns: []string{"id", "room_id", "person", "person_name", "content", "importance", "sources", "authors", "things", "updated_at"}, key: []string{"room_id", "person", "content"}, where: onSite("t.room_id")},
	{kind: KindConversations, name: "conversations", columns: []string{"id", "owner", "title", "created_at", "updated_at", "summary", "summary_until", "unread"}, key: []string{"id"}},
	{kind: KindConversations, name: "messages", columns: []string{"id", "conversation_id", "role", "text", "data", "created_at"}, order: "t.id", from: ofConversation, uncounted: true},
	{kind: KindConversations, name: "pictures", columns: []string{"id", "conversation_id", "mime", "data", "created_at"}, key: []string{"id"}, binary: "data", from: ofConversation, uncounted: true},
	{kind: KindConversations, name: "reminders", columns: []string{"id", "owner", "conversation_id", "content", "repeat", "due_at", "created_at"}, key: []string{"owner", "content", "due_at"}, uncounted: true},
	{kind: KindConversations, name: "todos", columns: []string{"id", "owner", "content", "due", "done_at", "created_at"}, key: []string{"owner", "content", "due"}, uncounted: true},
	{kind: KindStickers, name: "stickers", columns: []string{"id", "hash", "mime", "data", "description", "emotions", "status", "source", "note", "uses", "used_at", "created_at"}, key: []string{"hash"}, global: true, binary: "data", where: "t.source = '" + sticker.SourceUpload + "'"},
	{kind: KindSongs, name: "songs", columns: []string{"id", "hash", "title", "version", "names", "persona", "enabled", "uses", "used_at", "created_at", "mime", "data"}, key: []string{"hash"}, global: true, binary: "data"},
	{kind: KindVoices, name: "voices", columns: []string{"id", "hash", "name", "note", "gender", "language", "created_at", "mime", "data"}, key: []string{"hash"}, global: true, binary: "data"},
	{kind: KindDocuments, name: "documents", columns: []string{"id", "data"}, where: "t.added = 1"},
}

type header struct {
	Format     string    `json:"format"`
	Site       string    `json:"site"`
	ExportedAt time.Time `json:"exported_at"`
}

type row struct {
	Table  string         `json:"t"`
	Values map[string]any `json:"v"`
}

// Service 导出与导入网站的数据。
type Service struct {
	DB    *store.DB
	Sites *site.Service
}

// Export 写出网站的数据：第一行说明来源，之后每行是一条记录，整体用 gzip 压缩。不含密钥与模型来源。
func (s *Service) Export(ctx context.Context, siteID, name string, w io.Writer) error {
	packed := gzip.NewWriter(w)
	out := json.NewEncoder(packed)
	if err := out.Encode(header{format, name, time.Now().UTC()}); err != nil {
		return err
	}
	// 同一个读事务里看到的是同一时刻的数据。
	tx, err := s.DB.Read.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	for _, t := range tables {
		if err := t.export(ctx, tx, siteID, out); err != nil {
			return fmt.Errorf("导出 %s: %w", t.name, err)
		}
	}
	return packed.Close()
}

func (t table) export(ctx context.Context, tx *sql.Tx, siteID string, out *json.Encoder) error {
	where, args := []string{"1"}, []any{}
	if !t.global {
		owner := "t"
		if t.from != "" {
			owner = "c"
		}
		where, args = append(where, owner+".site_id = ?"), append(args, siteID)
	}
	if t.where != "" {
		where = append(where, t.where)
	}
	// #nosec G202 -- 表名与列名都是上面的常量
	query := "SELECT t." + strings.Join(t.columns, ", t.") + " FROM " + t.name + " t " + t.from + " WHERE " + strings.Join(where, " AND ")
	if t.order != "" {
		query += " ORDER BY " + t.order
	}
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return err
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		values, targets := make([]any, len(t.columns)), make([]any, len(t.columns))
		for i := range values {
			targets[i] = &values[i]
		}
		if err := rows.Scan(targets...); err != nil {
			return err
		}
		v := row{Table: t.name, Values: map[string]any{}}
		for i, c := range t.columns {
			v.Values[c] = values[i] // []byte 编码为 base64
		}
		if err := out.Encode(v); err != nil {
			return err
		}
	}
	return rows.Err()
}

// Count 是一类内容的合并结果。
type Count struct {
	Kind string `json:"kind"`
	// Added 是会新增的数量，Existing 是目标里已经有、保持不变的数量。
	Added    int `json:"added"`
	Existing int `json:"existing"`
}

// Report 是一次导入的结果或预览。
type Report struct {
	// Site 与 ExportedAt 说明文件从哪个网站、什么时候导出。
	Site       string    `json:"site"`
	ExportedAt time.Time `json:"exported_at"`
	Counts     []Count   `json:"counts"`
}

var errPreview = errors.New("只是预览")

// Import 把文件合并到网站，只处理 kinds 里的内容。全部成功才会保存，重复导入不会产生重复的记录。apply 为 false 时只返回预览。
func (s *Service) Import(ctx context.Context, siteID string, file io.Reader, kinds []string, apply bool) (*Report, error) {
	packed, err := gzip.NewReader(file)
	if err != nil {
		return nil, ErrInvalid
	}
	limited := &io.LimitedReader{R: packed, N: maxUnpacked}
	in := json.NewDecoder(bufio.NewReader(limited))
	in.UseNumber()
	var head header
	if err := in.Decode(&head); err != nil || head.Format != format {
		return nil, fmt.Errorf("%w：它不是从 MofuBot 导出的网站数据", ErrInvalid)
	}
	m := &merge{siteID: siteID, kinds: kinds, counts: map[string]*Count{}, conversations: map[string]bool{}, untils: map[string]int64{}, owners: map[string]bool{}}
	err = s.DB.Tx(ctx, func(tx *sql.Tx) error {
		m.tx = tx
		var known bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM sites WHERE id = ?)`, siteID).Scan(&known); err != nil {
			return err
		}
		if !known {
			return store.ErrNotFound
		}
		for {
			var v row
			err := in.Decode(&v)
			if errors.Is(err, io.EOF) && limited.N > 0 {
				break
			}
			if err != nil {
				return fmt.Errorf("%w：内容不完整或太大", ErrInvalid)
			}
			if err := m.add(ctx, v); err != nil {
				return err
			}
		}
		if err := m.finish(ctx); err != nil {
			return err
		}
		if err := s.documents(ctx, m); err != nil {
			return err
		}
		if !apply {
			return errPreview
		}
		return nil
	})
	if err != nil && !errors.Is(err, errPreview) {
		return nil, err
	}
	report := &Report{Site: head.Site, ExportedAt: head.ExportedAt, Counts: []Count{}}
	for _, kind := range Kinds {
		if c := m.counts[kind]; c != nil {
			report.Counts = append(report.Counts, *c)
		}
	}
	return report, nil
}

// documents 保存补充资料。它们要同时更新检索索引，由网站服务写入。
func (s *Service) documents(ctx context.Context, m *merge) error {
	for _, d := range m.documents {
		var have bool
		if err := m.tx.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM documents WHERE site_id = ? AND added = 1 AND json_extract(data, '$.title') = ?)`, m.siteID, strings.TrimSpace(d.Title)).Scan(&have); err != nil {
			return err
		}
		m.count(KindDocuments, !have)
		if have {
			continue
		}
		if _, err := s.Sites.SaveAddedIn(ctx, m.tx, m.siteID, d); err != nil {
			return err
		}
	}
	return nil
}

// merge 是一次导入的进度。
type merge struct {
	tx     *sql.Tx
	siteID string
	kinds  []string
	counts map[string]*Count
	// conversations 是这次新增的对话，已有的对话不补充消息。
	conversations map[string]bool
	// old 与 now 是消息的旧编号和新编号，都从小到大。untils 是对话摘要对应的旧编号。
	old, now []int64
	untils   map[string]int64
	// owners 是新增了对话的人。
	owners    map[string]bool
	documents []site.Added
}

func (m *merge) count(kind string, added bool) {
	c := m.counts[kind]
	if c == nil {
		c = &Count{Kind: kind}
		m.counts[kind] = c
	}
	if added {
		c.Added++
	} else {
		c.Existing++
	}
}

func (m *merge) add(ctx context.Context, v row) error {
	i := slices.IndexFunc(tables, func(t table) bool { return t.name == v.Table })
	// 不认识的表来自更新的版本，跳过。
	if i < 0 || !slices.Contains(m.kinds, tables[i].kind) {
		return nil
	}
	t := tables[i]
	values, err := t.values(v)
	if err != nil {
		return err
	}
	if keep, err := m.accept(ctx, t, values); err != nil || !keep {
		return err
	}
	exists, err := m.exists(ctx, t, values)
	if err != nil {
		return err
	}
	if !t.uncounted {
		m.count(t.kind, !exists)
	}
	if exists {
		return nil
	}
	if t.name == "messages" {
		delete(values, "id")
	}
	id, err := m.insert(ctx, t, values)
	if err != nil {
		return err
	}
	switch t.name {
	case "conversations":
		name, _ := values["id"].(string)
		m.conversations[name] = true
		m.untils[name], _ = values["summary_until"].(int64)
		if owner, _ := values["owner"].(string); strings.HasPrefix(owner, "user:") {
			m.owners[owner] = true
		}
	case "messages":
		number, _ := v.Values["id"].(json.Number)
		old, _ := number.Int64()
		if n := len(m.old); n > 0 && old <= m.old[n-1] {
			return fmt.Errorf("%w：消息的顺序不正确", ErrInvalid)
		}
		m.old, m.now = append(m.old, old), append(m.now, id)
	}
	return nil
}

// encoded 是保存 JSON 的列。
var encoded = []string{"data", "entities", "sources", "authors", "things", "emotions"}

// values 按列转换成数据库的值，缺少的列报错。
func (t table) values(v row) (map[string]any, error) {
	out := map[string]any{}
	for _, c := range t.columns {
		raw, ok := v.Values[c]
		if !ok {
			raw, ok = t.added[c]
		}
		if !ok {
			return nil, fmt.Errorf("%w：%s 缺少 %s", ErrInvalid, t.name, c)
		}
		switch x := raw.(type) {
		case json.Number:
			if n, err := x.Int64(); err == nil {
				raw = n
			} else if raw, err = x.Float64(); err != nil {
				return nil, ErrInvalid
			}
		case string:
			if c != t.binary {
				break
			}
			data, err := base64.StdEncoding.DecodeString(x)
			if err != nil {
				return nil, ErrInvalid
			}
			raw = data
		case nil:
		default:
			return nil, ErrInvalid
		}
		if text, ok := raw.(string); ok && slices.Contains(encoded, c) && !json.Valid([]byte(text)) {
			return nil, fmt.Errorf("%w：%s 的 %s 格式不正确", ErrInvalid, t.name, c)
		}
		out[c] = raw
	}
	return out, nil
}

// accept 检查一行的内容并处理不能直接写入的，返回 false 时跳过。
func (m *merge) accept(ctx context.Context, t table, v map[string]any) (bool, error) {
	text := func(c string) string { s, _ := v[c].(string); return s }
	switch t.name {
	case "personas":
		var p persona.Persona
		if err := json.Unmarshal([]byte(text("data")), &p); err != nil {
			return false, ErrInvalid
		}
		return true, p.Validate()
	case "site_settings":
		config := settings.Default()
		if err := json.Unmarshal([]byte(text("data")), &config); err != nil {
			return false, ErrInvalid
		}
		if err := config.Validate(); err != nil {
			return false, err
		}
		_, err := m.tx.ExecContext(ctx, `INSERT INTO site_settings (site_id, data) VALUES (?, ?) ON CONFLICT (site_id) DO UPDATE SET data = excluded.data`, m.siteID, text("data"))
		m.count(t.kind, true)
		return false, err
	case "stickers", "pictures":
		data, _ := v["data"].([]byte)
		if !strings.HasPrefix(text("mime"), "image/") || !strings.HasPrefix(http.DetectContentType(data), "image/") {
			return false, fmt.Errorf("%w：含有不是图片的文件", ErrInvalid)
		}
		if t.name == "stickers" {
			// 其他来源的表情由各自的功能管理，不能借导入写入。
			v["source"] = sticker.SourceUpload
			return true, nil
		}
		return m.conversations[text("conversation_id")], nil
	case "songs":
		data, _ := v["data"].([]byte)
		mime, err := songbook.Check(data)
		if err != nil {
			return false, err
		}
		if json.Unmarshal([]byte(text("names")), &[]string{}) != nil {
			return false, ErrInvalid
		}
		v["mime"] = mime
	case "voices":
		data, _ := v["data"].([]byte)
		mime, err := models.CheckVoiceSample(data)
		if err != nil {
			return false, err
		}
		v["mime"] = mime
	case "messages":
		return m.conversations[text("conversation_id")], nil
	case "reminders":
		due, _ := v["due_at"].(int64)
		return due > time.Now().Unix(), nil
	case "forgotten_people":
		// 记录的是原来数据库里的位置，这里没有更早的消息。
		if v["resumed_seq"] != nil {
			v["resumed_seq"] = int64(0)
		}
	case "memories":
		return m.query(ctx, `SELECT NOT EXISTS (SELECT 1 FROM memory_owners WHERE site_id = ? AND owner = ? AND enabled = 0)`, m.siteID, v["owner"])
	case "room_memories":
		return m.query(ctx, `SELECT NOT EXISTS (SELECT 1 FROM forgotten_people WHERE site_id = ? AND resumed_seq IS NULL AND (person = ? OR person IN (SELECT value FROM json_each(?)) OR (length(name) > 1 AND instr(?, name) > 0)))`,
			m.siteID, v["person"], v["authors"], v["content"])
	case "documents":
		var d struct{ Title, Body, URL string }
		if err := json.Unmarshal([]byte(text("data")), &d); err != nil {
			return false, ErrInvalid
		}
		m.documents = append(m.documents, site.Added{Title: d.Title, Body: d.Body, URL: d.URL})
		return false, nil
	}
	return true, nil
}

func (m *merge) query(ctx context.Context, query string, args ...any) (ok bool, err error) {
	err = m.tx.QueryRowContext(ctx, query, args...).Scan(&ok)
	return ok, err
}

func (m *merge) exists(ctx context.Context, t table, v map[string]any) (bool, error) {
	if len(t.key) == 0 {
		return false, nil
	}
	where, args := []string{}, []any{}
	if !t.global && t.name != "pictures" {
		where, args = append(where, "site_id = ?"), append(args, m.siteID)
	}
	for _, c := range t.key {
		where, args = append(where, c+" IS ?"), append(args, v[c])
	}
	return m.query(ctx, "SELECT EXISTS (SELECT 1 FROM "+t.name+" WHERE "+strings.Join(where, " AND ")+")", args...) // #nosec G202 -- 只有常量
}

// identified 的编号在整个数据库里唯一，被别的网站占用时换一个新的。
var identified = map[string]string{"learned": "learned", "memories": "memory", "room_memories": "memory", "reminders": "reminder", "stickers": "sticker", "songs": "song", "voices": "voice", "todos": "todo"}

func (m *merge) insert(ctx context.Context, t table, v map[string]any) (int64, error) {
	if prefix, ok := identified[t.name]; ok {
		v["id"] = store.NewID(prefix)
	}
	if t.name == "conversations" {
		taken, err := m.query(ctx, `SELECT EXISTS (SELECT 1 FROM conversations WHERE id = ?)`, v["id"])
		if err != nil {
			return 0, err
		}
		if taken {
			return 0, fmt.Errorf("%w：里面的对话属于这里的另一个网站", ErrInvalid)
		}
	}
	columns, args := []string{}, []any{}
	if !t.global && t.from == "" {
		columns, args = append(columns, "site_id"), append(args, m.siteID)
	}
	for _, c := range t.columns {
		if value, ok := v[c]; ok {
			columns, args = append(columns, c), append(args, value)
		}
	}
	// #nosec G202 -- 表名与列名都是常量
	res, err := m.tx.ExecContext(ctx, "INSERT INTO "+t.name+" ("+strings.Join(columns, ", ")+") VALUES (?"+strings.Repeat(", ?", len(args)-1)+")", args...)
	if err != nil {
		return 0, fmt.Errorf("%w：%s 的内容不正确（%w）", ErrInvalid, t.name, err)
	}
	return res.LastInsertId()
}

// finish 更新引用消息编号的位置：新消息都视为整理过，不会再整理出一遍记忆。
func (m *merge) finish(ctx context.Context) error {
	for id, until := range m.untils {
		// 摘要覆盖到的消息可能已经删除，取它之前最近的一条。
		i, found := slices.BinarySearch(m.old, until)
		if !found {
			i--
		}
		mapped := int64(0)
		if i >= 0 {
			mapped = m.now[i]
		}
		if _, err := m.tx.ExecContext(ctx, `UPDATE conversations SET summary_until = ? WHERE id = ?`, mapped, id); err != nil {
			return err
		}
	}
	for owner := range m.owners {
		if _, err := m.tx.ExecContext(ctx, `INSERT INTO memory_owners (site_id, owner, learned) VALUES (?1, ?2, (SELECT COALESCE(MAX(id), 0) FROM messages))
			ON CONFLICT (site_id, owner) DO UPDATE SET learned = excluded.learned`, m.siteID, owner); err != nil {
			return err
		}
	}
	return nil
}
