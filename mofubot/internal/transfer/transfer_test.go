package transfer

import (
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"errors"
	"io"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/internal/songbook"
	"github.com/VOD-Studio/mofubot/internal/store"
)

func open(t *testing.T) (*Service, string) {
	t.Helper()
	db, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "mofubot.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	sites := site.NewService(db, nil)
	created, _, err := sites.Create(t.Context(), "花店")
	if err != nil {
		t.Fatal(err)
	}
	return &Service{DB: db, Sites: sites}, created.ID
}

func (s *Service) exec(t *testing.T, query string, args ...any) {
	t.Helper()
	if _, err := s.DB.Write.ExecContext(t.Context(), query, args...); err != nil {
		t.Fatal(err)
	}
}

func (s *Service) one(t *testing.T, query string, args ...any) (out string) {
	t.Helper()
	if err := s.DB.Read.QueryRowContext(t.Context(), query, args...).Scan(&out); err != nil {
		t.Fatal(err)
	}
	return out
}

const png = "\x89PNG\r\n\x1a\n0000"

func source(t *testing.T) (*Service, []byte) {
	t.Helper()
	s, id := open(t)
	s.exec(t, `INSERT INTO personas VALUES ('persona_1', '{"id":"persona_1","name":"小满","identity":"花店精灵"}', 1, 1)`)
	s.exec(t, `INSERT INTO site_settings VALUES (?, '{"persona_id":"persona_1","timezone":"Asia/Tokyo"}')`, id)
	s.exec(t, `INSERT INTO chat_rooms (site_id, id, name, active_at, frequency) VALUES (?, 'r1', '园艺闲聊', 5, 0.25)`, id)
	s.exec(t, `INSERT INTO forgotten_people VALUES (?, 'u9', '小暗', NULL)`, id)
	s.exec(t, `INSERT INTO room_memories (id, site_id, room_id, person, person_name, content, importance, things, updated_at) VALUES ('m1', ?, 'r1', 'u1', '阿禾', '养了龟背竹', 3, '["龟背竹"]', 5)`, id)
	s.exec(t, `INSERT INTO memory_owners (site_id, owner, shared) VALUES (?, 'user:1', 1)`, id)
	s.exec(t, `INSERT INTO memories (id, site_id, owner, kind, content, importance, created_at, updated_at) VALUES ('m2', ?, 'user:1', 'fact', '花粉过敏', 3, 5, 5)`, id)
	s.exec(t, `INSERT INTO conversations (id, site_id, owner, created_at, updated_at, summary, summary_until) VALUES ('c1', ?, 'user:1', 5, 5, '聊过龟背竹', 11)`, id)
	s.exec(t, `INSERT INTO messages (id, conversation_id, role, text, data, created_at) VALUES (10, 'c1', 'user', '在吗', '{}', 5), (11, 'c1', 'assistant', '在', '{"pictures":["/v1/pictures/p1"]}', 6), (12, 'c1', 'user', '龟背竹怎么养', '{}', 7)`)
	s.exec(t, `INSERT INTO pictures VALUES ('p1', 'c1', 'image/png', ?, 6)`, []byte(png))
	s.exec(t, `INSERT INTO stickers (id, hash, mime, data, status, source, created_at) VALUES ('s1', 'h1', 'image/png', ?, 'approved', 'upload', 5), ('s2', 'h2', 'image/png', ?, 'approved', 'kit', 5)`, []byte(png), []byte(png))
	s.exec(t, `INSERT INTO songs (id, hash, title, version, names, created_at, mime, data) VALUES ('g1', 'h3', '晴天', '抖音版', '["Sunny"]', 5, 'audio/mpeg', ?)`, []byte("ID3\x04song"))
	s.exec(t, `INSERT INTO voices VALUES ('v1', 'h4', '小满的声音', '', 'female', 'zh', 5, 'audio/mpeg', ?)`, []byte("ID3\x04voice"))
	if _, err := s.Sites.SaveAdded(t.Context(), id, site.Added{Title: "营业时间", Body: "九点到六点"}); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if err := s.Export(t.Context(), id, "花店", &out); err != nil {
		t.Fatal(err)
	}
	return s, out.Bytes()
}

func totals(r *Report) (added, existing int) {
	for _, c := range r.Counts {
		added, existing = added+c.Added, existing+c.Existing
	}
	return added, existing
}

func TestImport(t *testing.T) {
	_, file := source(t)
	s, id := open(t)
	// 目标里先有别的对话，消息的编号对不上。
	s.exec(t, `INSERT INTO conversations (id, site_id, owner, created_at, updated_at) VALUES ('c0', ?, 'user:2', 5, 5)`, id)
	s.exec(t, `INSERT INTO messages (id, conversation_id, role, text, created_at) VALUES (100, 'c0', 'user', '你好', 5)`)

	preview, err := s.Import(t.Context(), id, bytes.NewReader(file), Kinds, false)
	if err != nil {
		t.Fatal(err)
	}
	if n := s.one(t, `SELECT (SELECT count(*) FROM memories) + (SELECT count(*) FROM personas) + (SELECT count(*) FROM documents)`); n != "0" || preview.Site != "花店" {
		t.Fatalf("预览不应保存：%s %+v", n, preview)
	}
	done, err := s.Import(t.Context(), id, bytes.NewReader(file), Kinds, true)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(preview.Counts, done.Counts) {
		t.Fatalf("预览与结果不同：%v %v", preview.Counts, done.Counts)
	}
	if added, existing := totals(done); added != 10 || existing != 0 {
		t.Fatalf("应新增 10 项：%+v", done.Counts)
	}
	for query, want := range map[string]string{
		`SELECT json_extract(data, '$.timezone') FROM site_settings`: "Asia/Tokyo",
		`SELECT frequency FROM chat_rooms`:                           "0.25",
		`SELECT text FROM messages m JOIN conversations c ON m.id > c.summary_until AND c.id = m.conversation_id WHERE c.id = 'c1'`: "龟背竹怎么养",
		`SELECT learned = (SELECT MAX(id) FROM messages) FROM memory_owners WHERE owner = 'user:1'`:                                 "1",
		`SELECT shared FROM memory_owners WHERE owner = 'user:1'`:                                                                   "1",
		`SELECT data FROM pictures`:                           png,
		`SELECT group_concat(hash) FROM stickers`:             "h1",
		`SELECT title || version || names || data FROM songs`: "晴天抖音版[\"Sunny\"]ID3\x04song",
		`SELECT name || gender || data FROM voices`:           "小满的声音femaleID3\x04voice",
		`SELECT things FROM room_memories`:                    `["龟背竹"]`,
		`SELECT name FROM forgotten_people`:                   "小暗",
		`SELECT json_extract(data, '$.body') FROM documents`:  "九点到六点",
	} {
		if got := s.one(t, query); got != want {
			t.Errorf("%s = %q，应为 %q", query, got, want)
		}
	}

	again, err := s.Import(t.Context(), id, bytes.NewReader(file), Kinds, true)
	if err != nil {
		t.Fatal(err)
	}
	// 设置每次都会覆盖，其余已经存在。
	if added, existing := totals(again); added != 1 || existing != 9 {
		t.Fatalf("重复导入不应新增：%+v", again.Counts)
	}
	if n := s.one(t, `SELECT count(*) FROM messages`); n != "4" {
		t.Fatalf("消息重复了：%s", n)
	}
}

func TestImportRespectsPrivacy(t *testing.T) {
	_, file := source(t)
	s, id := open(t)
	s.exec(t, `INSERT INTO forgotten_people VALUES (?, 'u1', '阿禾', NULL)`, id)
	s.exec(t, `INSERT INTO memory_owners (site_id, owner, enabled) VALUES (?, 'user:1', 0)`, id)
	if _, err := s.Import(t.Context(), id, bytes.NewReader(file), []string{KindMemories}, true); err != nil {
		t.Fatal(err)
	}
	if n := s.one(t, `SELECT (SELECT count(*) FROM memories) + (SELECT count(*) FROM room_memories) + (SELECT count(*) FROM personas)`); n != "0" {
		t.Fatalf("要求忘记的人不应重新记住，没选的内容不应导入：%s", n)
	}
}

// 后来增加的列不影响导入早先导出的文件。
func TestImportOlderFile(t *testing.T) {
	_, file := source(t)
	r, err := gzip.NewReader(bytes.NewReader(file))
	if err != nil {
		t.Fatal(err)
	}
	text, err := io.ReadAll(r)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(text, []byte(`,"shared":1`)) {
		t.Fatal("文件里没有共用记忆的同意")
	}
	older := bytes.ReplaceAll(bytes.ReplaceAll(text, []byte(`"circle":"",`), nil), []byte(`,"shared":1`), nil)
	if bytes.Equal(older, text) {
		t.Fatal("文件里没有要去掉的列")
	}
	var b bytes.Buffer
	w := gzip.NewWriter(&b)
	_, _ = w.Write(older)
	_ = w.Close()
	s, id := open(t)
	if _, err := s.Import(t.Context(), id, &b, []string{KindRooms, KindMemories}, true); err != nil {
		t.Fatal(err)
	}
	if n := s.one(t, `SELECT count(*) FROM chat_rooms WHERE circle = ''`); n != "1" {
		t.Fatalf("聊天室没有导入：%s", n)
	}
	if n := s.one(t, `SELECT shared FROM memory_owners WHERE owner = 'user:1'`); n != "0" {
		t.Fatalf("没有同意共用时应当关闭：%s", n)
	}
}

func TestImportRejects(t *testing.T) {
	_, file := source(t)
	pack := func(text string) []byte {
		var b bytes.Buffer
		w := gzip.NewWriter(&b)
		_, _ = w.Write([]byte(text))
		_ = w.Close()
		return b.Bytes()
	}
	r, err := gzip.NewReader(bytes.NewReader(file))
	if err != nil {
		t.Fatal(err)
	}
	plain, _ := io.ReadAll(r)
	for name, data := range map[string][]byte{
		"不是压缩文件": []byte("{}"),
		"别的格式":   pack(`{"format":"other"}`),
		"中途截断":   file[:len(file)-40],
		"缺少字段":   pack(`{"format":"mofubot-site/1"}{"t":"memories","v":{"id":"1"}}`),
		"资料无效":   pack(strings.ReplaceAll(string(plain), "九点到六点", " ")),
		"歌曲太大":   pack(strings.ReplaceAll(string(plain), "SUQzBHNvbmc=", base64.StdEncoding.EncodeToString(append([]byte("ID3"), make([]byte, songbook.MaxSize)...)))),
		"不是歌曲":   pack(strings.ReplaceAll(string(plain), "SUQzBHNvbmc", "PGh0bWw+PGg")),
		"不是图片":   pack(strings.ReplaceAll(string(plain), "iVBORw0KGgo", "PGh0bWw+PGg")),
	} {
		s, id := open(t)
		if _, err := s.Import(t.Context(), id, bytes.NewReader(data), Kinds, true); !errors.Is(err, ErrInvalid) && !errors.Is(err, site.ErrInvalid) && !errors.Is(err, songbook.ErrInvalid) {
			t.Errorf("%s：%v", name, err)
		}
		if n := s.one(t, `SELECT (SELECT count(*) FROM memories) + (SELECT count(*) FROM personas)`); n != "0" {
			t.Errorf("%s：失败时不应留下内容", name)
		}
	}
}
