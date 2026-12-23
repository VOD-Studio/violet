package conformance

import (
	"context"
	"crypto/ed25519"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/examples/plant-shop/shop"
	"github.com/VOD-Studio/mofubot/internal/broker"
	"github.com/VOD-Studio/mofubot/internal/httpapi"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
	mofubot "github.com/VOD-Studio/mofubot/sdk/go"
)

const adminToken = "test-admin-token-0123456789"

type fixture struct {
	t      *testing.T
	url    string
	siteID string
	sites  *site.Service
	broker *broker.Broker
	key    string
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	db, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	var n atomic.Int64
	sites := site.NewService(db, nil)
	b := broker.New(db, func() string { return fmt.Sprint(n.Add(1)) })
	server := httptest.NewServer(httpapi.New(httpapi.Deps{Sites: sites, Broker: b, AdminToken: adminToken}))
	t.Cleanup(server.Close)
	created, key, err := sites.Create(t.Context(), "plants")
	if err != nil {
		t.Fatal(err)
	}
	return &fixture{t: t, url: server.URL, siteID: created.ID, sites: sites, broker: b, key: key}
}

func (f *fixture) connect(s *shop.Shop) *mofubot.Client {
	f.t.Helper()
	_, private, _ := ed25519.GenerateKey(nil)
	c, err := s.Connect(f.url, f.key, private)
	if err != nil {
		f.t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { c.Run(ctx); close(done) }()
	f.t.Cleanup(func() { cancel(); <-done })
	f.eventually("网站上线并同步内容", func() bool {
		counts, _ := f.sites.Counts(f.t.Context(), f.siteID)
		return f.broker.Online(f.siteID) && counts.Documents == 3
	})
	return c
}

func (f *fixture) eventually(what string, ok func() bool) {
	f.t.Helper()
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(5 * time.Millisecond) {
		if ok() {
			return
		}
	}
	f.t.Fatalf("等待超时：%s", what)
}

func (f *fixture) call(name, args, identity string) protocol.CallResult {
	f.t.Helper()
	c := client{Target: Target{Endpoint: f.url, AdminToken: adminToken}, http: httptest.NewServer(nil).Client()}
	var r protocol.CallResult
	in := map[string]any{"function": name, "arguments": json.RawMessage(args), "identity": identity}
	if err := c.call(f.t.Context(), "POST", "/v1/admin/sites/"+f.siteID+"/calls", in, &r); err != nil {
		f.t.Fatal(err)
	}
	return r
}

func TestExampleSiteConforms(t *testing.T) {
	f := newFixture(t)
	f.connect(shop.New("https://plants.example"))
	problems, err := Check(t.Context(), Target{Endpoint: f.url, AdminToken: adminToken, SiteName: "plants"})
	if err != nil {
		t.Fatal(err)
	}
	if len(problems) > 0 {
		t.Fatalf("示例网站不符合协议：%v", problems)
	}
}

// 故意接错的网站必须被检查出来，否则一致性测试没有意义。
func TestCheckFindsBrokenSites(t *testing.T) {
	f := newFixture(t)
	c, err := mofubot.New(mofubot.Options{Endpoint: f.url, SiteKey: f.key, Site: protocol.Hello{Name: "坏网站", URL: "nope"}})
	if err != nil {
		t.Fatal(err)
	}
	noop := func(context.Context, mofubot.Caller, json.RawMessage) (any, error) {
		return nil, &protocol.Error{Code: "x", Message: "坏了"}
	}
	if err := c.Handle(protocol.Function{Name: "broken_read", Description: "总是失败", Risk: protocol.RiskRead, Public: true}, noop); err != nil {
		t.Fatal(err)
	}
	if err := c.Handle(protocol.Function{Name: "secret_read", Description: "需要登录", Risk: protocol.RiskRead}, noop); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go c.Run(ctx)
	f.eventually("网站上线", func() bool { return f.broker.Online(f.siteID) })
	problems, err := Check(t.Context(), Target{Endpoint: f.url, AdminToken: adminToken, SiteName: "plants"})
	if err != nil {
		t.Fatal(err)
	}
	all := fmt.Sprint(problems)
	for _, want := range []string{"登记", "内容", "身份", "broken_read"} {
		if !strings.Contains(all, want) {
			t.Errorf("没有报告 %s 问题：%s", want, all)
		}
	}
}

func TestCallsRunAsTheUserAndConfirmOutsideMofuBot(t *testing.T) {
	f := newFixture(t)
	s := shop.New("https://plants.example")
	c := f.connect(s)
	alice, err := c.SignIdentity(protocol.Identity{Subject: "alice", Name: "爱丽丝"}, time.Minute)
	if err != nil {
		t.Fatal(err)
	}

	if r := f.call("add_to_cart", `{"sku":"snake","quantity":2}`, alice); r.Status != protocol.ResultOK || !strings.Contains(string(r.Content), `"snake":2`) {
		t.Fatalf("加入购物车：%+v", r)
	}
	if r := f.call("my_orders", `{}`, alice+"x"); r.Status != protocol.ResultError || r.Error.Code != "invalid_identity" {
		t.Fatalf("伪造身份应被网站拒绝：%+v", r)
	}

	r := f.call("place_order", `{"sku":"snake","quantity":2}`, alice)
	if r.Status != protocol.ResultConfirmation || len(s.Orders("alice")) != 0 {
		t.Fatalf("确认前不应下单：%+v", r)
	}
	if err := s.Decide(t.Context(), "bob", r.Confirmation.ID, true); err == nil {
		t.Fatal("其他用户不能替爱丽丝确认")
	}
}

func TestConfirmedCallReturnsFinalResult(t *testing.T) {
	f := newFixture(t)
	s := shop.New("https://plants.example")
	c := f.connect(s)
	alice, _ := c.SignIdentity(protocol.Identity{Subject: "alice", Name: "爱丽丝"}, time.Minute)
	fn, err := f.sites.Function(t.Context(), f.siteID, "place_order")
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		approve bool
		status  protocol.ResultStatus
		orders  int
	}{{false, protocol.ResultRejected, 0}, {true, protocol.ResultOK, 1}} {
		r, err := f.broker.Do(t.Context(), broker.Request{SiteID: f.siteID, Function: *fn, Identity: alice, UserID: "alice",
			Arguments: json.RawMessage(`{"sku":"monstera","quantity":1}`),
			OnConfirmation: func(cf protocol.Confirmation) {
				if err := s.Decide(t.Context(), "alice", cf.ID, tc.approve); err != nil {
					t.Error(err)
				}
				if err := s.Decide(t.Context(), "alice", cf.ID, true); err == nil {
					t.Error("同一次确认不能使用两次")
				}
			}})
		if err != nil || r.Status != tc.status || len(s.Orders("alice")) != tc.orders {
			t.Fatalf("approve=%v：%+v %v，订单 %d", tc.approve, r, err, len(s.Orders("alice")))
		}
	}
}

func TestContentFollowsTheSite(t *testing.T) {
	f := newFixture(t)
	s := shop.New("https://plants.example")
	c := f.connect(s)
	if err := s.Rename(t.Context(), "snake", "虎皮兰"); err != nil {
		t.Fatal(err)
	}
	d, err := f.sites.Document(t.Context(), f.siteID, "plant:snake")
	if err != nil || d.Title != "虎皮兰" {
		t.Fatalf("增量更新未生效：%+v %v", d, err)
	}

	// 模拟漏掉的删除：MofuBot 多出一份网站已经没有的内容，核对后应被清除。
	if err := c.Push(t.Context(), protocol.Document{ID: "plant:gone", Type: "plant", Title: "已下架", Body: "x", Revision: "1"}); err != nil {
		t.Fatal(err)
	}
	if err := c.Sync(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := f.sites.Document(t.Context(), f.siteID, "plant:gone"); err == nil {
		t.Fatal("下架内容仍然存在")
	}
	if _, err := f.sites.Reconcile(t.Context(), f.siteID, protocol.Manifest{}); err == nil {
		t.Fatal("未声明的空清单不应清空内容")
	}
}

func TestSitesAreIsolated(t *testing.T) {
	f := newFixture(t)
	f.connect(shop.New("https://plants.example"))
	other, key, err := f.sites.Create(t.Context(), "other")
	if err != nil {
		t.Fatal(err)
	}
	c, _ := mofubot.New(mofubot.Options{Endpoint: f.url, SiteKey: key})
	if err := c.Delete(t.Context(), "plant:snake"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.sites.Document(t.Context(), f.siteID, "plant:snake"); err != nil {
		t.Fatal("其他网站删掉了本站内容")
	}
	if err := f.sites.SetEnabled(t.Context(), other.ID, false); err != nil {
		t.Fatal(err)
	}
	if err := c.Connect(t.Context()); err == nil {
		t.Fatal("停用的网站不应能连接")
	}
}
