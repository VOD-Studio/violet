package site_test

import (
	"errors"
	"path/filepath"
	"testing"

	"github.com/VOD-Studio/mofubot/internal/knowledge"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/secret"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

func TestAdded(t *testing.T) {
	ctx := t.Context()
	db, err := store.Open(ctx, filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	box, _ := secret.NewBox(make([]byte, 32))
	index := knowledge.New(db, models.NewService(db, box))
	sites := site.NewService(db, index)
	a, _, err := sites.Create(ctx, "a")
	if err != nil {
		t.Fatal(err)
	}
	b, _, err := sites.Create(ctx, "b")
	if err != nil {
		t.Fatal(err)
	}
	find := func(siteID, text string) int {
		t.Helper()
		hits, err := index.Search(ctx, siteID, knowledge.Query{Text: text})
		if err != nil {
			t.Fatal(err)
		}
		return len(hits)
	}

	v, err := sites.SaveAdded(ctx, a.ID, site.Added{Title: "营业时间", Body: "周末上午十点开门。"})
	if err != nil {
		t.Fatal(err)
	}
	if find(a.ID, "十点开门") != 1 || find(b.ID, "十点开门") != 0 {
		t.Error("补充的资料应只在所属网站里检索到")
	}

	// 网站的核对、删除和推送都不影响补充的资料。
	resp, err := sites.Reconcile(ctx, a.ID, protocol.Manifest{AllowEmpty: true})
	if err != nil || resp.Removed != 0 {
		t.Fatalf("核对清单：%+v %v", resp, err)
	}
	if err := sites.DeleteDocuments(ctx, a.ID, []string{v.ID}); err != nil {
		t.Fatal(err)
	}
	push := protocol.Document{ID: v.ID, Type: "article", Title: "冒名", Body: "冒名", Revision: "1"}
	if err := sites.PushDocuments(ctx, a.ID, []protocol.Document{push}); !errors.Is(err, site.ErrInvalid) {
		t.Errorf("网站不应覆盖补充的资料：%v", err)
	}
	if find(a.ID, "十点开门") != 1 {
		t.Error("补充的资料不见了")
	}

	v.Body = "周末中午开门。"
	if _, err := sites.SaveAdded(ctx, b.ID, *v); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("不应修改其他网站的资料：%v", err)
	}
	if _, err := sites.SaveAdded(ctx, a.ID, *v); err != nil {
		t.Fatal(err)
	}
	if find(a.ID, "十点") != 0 || find(a.ID, "中午开门") != 1 {
		t.Error("修改后应按新的正文检索")
	}
	if got, err := sites.Added(ctx, a.ID, v.ID); err != nil || got.Body != v.Body {
		t.Errorf("读取：%+v %v", got, err)
	}
	if err := sites.DeleteAdded(ctx, a.ID, v.ID); err != nil {
		t.Fatal(err)
	}
	if list, err := sites.AddedList(ctx, a.ID); err != nil || len(list) != 0 || find(a.ID, "中午开门") != 0 {
		t.Errorf("删除后仍能找到：%v %v", list, err)
	}

	for _, bad := range []site.Added{{Title: "无正文"}, {Body: "无标题"}, {Title: "a", Body: "a", URL: "javascript:alert(1)"}} {
		if _, err := sites.SaveAdded(ctx, a.ID, bad); !errors.Is(err, site.ErrInvalid) {
			t.Errorf("%+v 应被拒绝：%v", bad, err)
		}
	}
	if _, err := sites.SaveAdded(ctx, "nobody", site.Added{Title: "a", Body: "a"}); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("不存在的网站：%v", err)
	}
}
