package knowledge

import (
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/secret"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

func newIndex(t *testing.T) (*Index, *site.Service, string) {
	t.Helper()
	db, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	box, _ := secret.NewBox(make([]byte, 32))
	x := New(db, models.NewService(db, box))
	sites := site.NewService(db, x)
	created, _, err := sites.Create(t.Context(), "s")
	if err != nil {
		t.Fatal(err)
	}
	return x, sites, created.ID
}

func doc(id, title, body string, day int, tags ...string) protocol.Document {
	return protocol.Document{ID: id, Type: "article", TypeLabel: "文章", Title: title, Body: body, URL: "https://e.com/" + id, Tags: tags, Revision: title + body,
		UpdatedAt: time.Date(2026, 1, day, 0, 0, 0, 0, time.UTC)}
}

func titles(hits []Hit) string {
	out := make([]string, 0, len(hits))
	for _, h := range hits {
		out = append(out, h.Title)
	}
	return strings.Join(out, ",")
}

func TestSearch(t *testing.T) {
	x, sites, id := newIndex(t)
	docs := []protocol.Document{
		doc("a", "用 Go 写并发爬虫", "goroutine 与 channel 的取舍。", 1, "Go"),
		doc("b", "橘猫减肥记", "它一天要睡十六个小时。", 2, "日常"),
		doc("c", "数据库索引原理", "B+ 树为什么适合磁盘。"+strings.Repeat("页分裂。", 400), 3, "数据库"),
	}
	if err := sites.PushDocuments(t.Context(), id, docs); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name string
		q    Query
		want string
	}{
		{"中文词", Query{Text: "并发爬虫怎么写"}, "用 Go 写并发爬虫"},
		{"单个字", Query{Text: "猫"}, "橘猫减肥记"},
		{"英文忽略大小写", Query{Text: "GOROUTINE"}, "用 Go 写并发爬虫"},
		{"特殊符号不破坏查询", Query{Text: `"索引" OR (NEAR*`}, "数据库索引原理"},
		{"标签", Query{Tag: "go"}, "用 Go 写并发爬虫"},
		{"最新", Query{Limit: 2}, "数据库索引原理,橘猫减肥记"},
		{"没有结果", Query{Text: "量子纠缠"}, ""},
	} {
		hits, err := x.Search(t.Context(), id, c.q)
		if err != nil || titles(hits) != c.want {
			t.Errorf("%s：得到 %q，期望 %q，错误 %v", c.name, titles(hits), c.want, err)
		}
	}

	if err := sites.DeleteDocuments(t.Context(), id, []string{"b"}); err != nil {
		t.Fatal(err)
	}
	if hits, _ := x.Search(t.Context(), id, Query{Text: "橘猫"}); len(hits) != 0 {
		t.Fatalf("下架后仍能检索到：%v", titles(hits))
	}
	if hits, _ := x.Search(t.Context(), "other", Query{Text: "索引"}); len(hits) != 0 {
		t.Fatal("不能检索到其他站点的内容")
	}
	if d, err := x.ByURL(t.Context(), id, "https://e.com/a/?from=home#top"); err != nil || d.ID != "a" {
		t.Fatalf("应能按页面地址找到内容：%v %v", d, err)
	}
	if err := sites.PushDocuments(t.Context(), id, []protocol.Document{{ID: "relative", Type: "post", Title: "站内地址", Body: "正文", URL: "/blog/x", Revision: "1"}}); err != nil {
		t.Fatal(err)
	}
	if d, err := x.ByURL(t.Context(), id, "https://e.com/blog/x"); err != nil || d.ID != "relative" {
		t.Fatalf("站内路径应能匹配完整地址：%v %v", d, err)
	}
}

func TestSemanticSearchFindsDifferentWording(t *testing.T) {
	x, sites, id := newIndex(t)
	// 假的向量服务：谈到动物的文本落在同一方向。
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Input []string }
		_ = json.NewDecoder(r.Body).Decode(&in)
		type item struct {
			Index     int       `json:"index"`
			Embedding []float32 `json:"embedding"`
		}
		out := make([]item, 0, len(in.Input))
		for i, s := range in.Input {
			v := []float32{0.1, 3}
			if strings.Contains(s, "猫") || strings.Contains(s, "宠物") {
				v = []float32{5, 0.1}
			}
			out = append(out, item{i, v})
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"data": out})
	}))
	defer server.Close()
	p, err := x.models.SaveProvider(t.Context(), models.Provider{Kind: "openai", Name: "v", BaseURL: server.URL, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	m, err := x.models.SaveModel(t.Context(), models.Model{ProviderID: p.ID, Model: "embed"})
	if err != nil {
		t.Fatal(err)
	}
	if err := x.models.SetRoute(t.Context(), models.TaskEmbedding, []string{m.ID}); err != nil {
		t.Fatal(err)
	}
	if err := sites.PushDocuments(t.Context(), id, []protocol.Document{doc("a", "并发爬虫", "协程", 1), doc("b", "橘猫减肥记", "它很能睡", 2)}); err != nil {
		t.Fatal(err)
	}
	if n, err := x.embedBatch(t.Context()); n != 2 || err != nil {
		t.Fatalf("应计算 2 个向量：%d %v", n, err)
	}
	hits, err := x.Search(t.Context(), id, Query{Text: "宠物", Limit: 1})
	if err != nil || titles(hits) != "橘猫减肥记" {
		t.Fatalf("语义检索结果不正确：%s %v", titles(hits), err)
	}
}

func TestSplitKeepsEveryCharacter(t *testing.T) {
	body := strings.Repeat("一二三四五六七八九。", 300) + "\n\n短段落"
	joined := strings.Join(split(body), "")
	if strings.ReplaceAll(body, "\n", "") != strings.ReplaceAll(joined, "\n", "") {
		t.Fatal("切分丢失了内容")
	}
	for _, c := range split(body) {
		if len([]rune(c)) > chunkSize {
			t.Fatalf("片段过长：%d", len([]rune(c)))
		}
	}
	if v := EncodeVector([]float32{3, 4}); math.Abs(Similarity(v, v)-1) > 1e-6 {
		t.Fatal("向量没有归一化")
	}
}
