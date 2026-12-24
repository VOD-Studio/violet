package models

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/secret"
	"github.com/VOD-Studio/mofubot/internal/store"
)

func TestPricesFollowThePublicTableUntilAnAdministratorEditsThem(t *testing.T) {
	db, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	box, err := secret.NewBox(make([]byte, 32))
	if err != nil {
		t.Fatal(err)
	}
	input := "1e-06"
	reads := 0
	table := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		reads++
		_, _ = w.Write([]byte(`{"another/dev/Listed":{"litellm_provider":"another","input_cost_per_token":9e-06,"output_cost_per_token":9e-06},"sample_spec":"说明","deepseek/free":{"litellm_provider":"deepseek","input_cost_per_token":0,"output_cost_per_token":0},"another/free":{"litellm_provider":"another","input_cost_per_token":1e-06},"deepseek/tiered":{"litellm_provider":"deepseek"},"another/tiered":{"litellm_provider":"another","input_cost_per_token":1e-06},"deepseek/Listed":{"litellm_provider":"deepseek","input_cost_per_token":` + input + `,"output_cost_per_token":2e-06,"cache_read_input_token_cost":1e-07,"cache_creation_input_token_cost":3e-06},
			"other/listed":{"litellm_provider":"other","input_cost_per_token":9e-06,"output_cost_per_token":9e-06}}`))
	}))
	t.Cleanup(table.Close)
	s := NewService(db, box)
	s.PriceTable = table.URL
	known, err := s.SaveProvider(t.Context(), Provider{Kind: "openai", BaseURL: "https://api.deepseek.com/v1", Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	reseller, err := s.SaveProvider(t.Context(), Provider{Kind: "openai", BaseURL: "https://llm.test/v1", Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	add := func(provider, model string) *Model {
		t.Helper()
		m, err := s.SaveModel(t.Context(), Model{ProviderID: provider, Model: model, PriceListed: true})
		if err != nil || (m.PriceListed && m.PriceInput == 0) {
			t.Fatalf("新模型不能自称价格来自价目表：%+v %v", m, err)
		}
		return m
	}
	want := func(id string, input, output, cached float64, listed bool, why string) *Model {
		t.Helper()
		if err := s.fillPrices(t.Context()); err != nil {
			t.Fatal(err)
		}
		m, err := s.model(t.Context(), id)
		if err != nil || m.PriceInput != input || m.PriceOutput != output || m.PriceCached != cached || m.PriceListed != listed {
			t.Fatalf("%s：得到 %+v %v", why, m, err)
		}
		return m
	}
	elsewhere, absent := add(reseller.ID, "listed"), add(known.ID, "absent")
	want(elsewhere.ID, 63, 63, 0, true, "不认识的来源参考最多服务采用的价格")
	want(add(known.ID, "team/dev/listed").ID, 63, 63, 0, true, "来源自己没有标价时也参考其他服务")
	want(add(known.ID, "tiered").ID, 7, 0, 0, true, "收录了但没有写价格时参考其他服务")
	want(add(known.ID, "free").ID, 0, 0, 0, false, "写明不收费的不参考其他服务")
	home, err := s.SaveProvider(t.Context(), Provider{Kind: "openai", BaseURL: "http://192.168.1.2:11434/v1", Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	want(add(home.ID, "listed").ID, 0, 0, 0, false, "自己运行的模型不收费")
	m := want(add(known.ID, "listed").ID, 7, 14, 0.7, true, "按厂商和标识查到，换算成元")
	want(absent.ID, 0, 0, 0, false, "价目表没有收录")
	if reads != 1 {
		t.Fatalf("一天只应下载一次价目表，下载了 %d 次", reads)
	}
	if got := m.cost(llm.Usage{Input: 1_000_000, Cached: 500_000, Output: 1_000_000}); got != 3.5+0.35+14 {
		t.Fatalf("命中缓存的部分应按缓存价格计算，得到 %v", got)
	}
	if got := m.cost(llm.Usage{Input: 1_000_000, Cached: 250_000, Written: 250_000}); got != 3.5+0.175+5.25 {
		t.Fatalf("写入缓存的部分应按写入价格计算，得到 %v", got)
	}

	input = "2e-06"
	s.prices.Load().At = time.Now().Add(-priceAge - time.Minute)
	m = want(m.ID, 14, 14, 0.7, true, "随价目表更新")
	m.Name = "改个名字"
	if saved, err := s.SaveModel(t.Context(), *m); err != nil || !saved.PriceListed || saved.PriceWritten != 21 {
		t.Fatalf("没有动价格时仍跟随价目表：%+v %v", saved, err)
	}
	m.PriceInput = 5
	if _, err := s.SaveModel(t.Context(), *m); err != nil {
		t.Fatal(err)
	}
	m = want(m.ID, 5, 14, 0.7, false, "管理员填写的价格不再改动")
	if m.PriceWritten != 0 {
		t.Fatalf("改过价格后不应再用价目表的写入价格：%v", m.PriceWritten)
	}
	m.PriceInput, m.PriceOutput = 0, 0
	if _, err := s.SaveModel(t.Context(), *m); err != nil {
		t.Fatal(err)
	}
	m = want(m.ID, 14, 14, 0.7, true, "清空后恢复价目表的价格")
	m.Model = "absent"
	if _, err := s.SaveModel(t.Context(), *m); err != nil {
		t.Fatal(err)
	}
	want(m.ID, 0, 0, 0, false, "换成别的模型后，旧价格不再适用")
}

func TestPricesSurviveRestartsAndSlowDownloads(t *testing.T) {
	release := make(chan struct{})
	table := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		<-release
		_, _ = w.Write([]byte(`{"deepseek/listed":{"litellm_provider":"deepseek","input_cost_per_token":1e-06}}`))
	}))
	t.Cleanup(table.Close)
	file := filepath.Join(t.TempDir(), "prices.json")
	s := newService(t)
	s.PriceTable = table.URL
	s.OpenPrices(file)
	if err := s.awaitTable(t.Context(), time.Millisecond); err == nil || !s.Pricing() {
		t.Fatal("没下载完时应说明还在下载")
	}
	close(release)
	if err := s.awaitTable(t.Context(), time.Minute); err != nil || s.Pricing() {
		t.Fatalf("等的人离开后应继续下载：%v", err)
	}
	table.Close()

	s = newService(t)
	s.PriceTable = table.URL
	s.OpenPrices(file)
	if got := s.listed(Provider{Kind: "openai", BaseURL: "https://api.deepseek.com/v1"}, "listed"); got.Input != 7 {
		t.Fatalf("重启后应直接使用保存的价目表：%+v", got)
	}
}

func TestSpeechIsPricedByCharacters(t *testing.T) {
	s := newService(t)
	p, err := s.SaveProvider(t.Context(), Provider{Kind: "breeze", Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	m, err := s.SaveModel(t.Context(), Model{ProviderID: p.ID, Model: "acme-tts"})
	if err != nil {
		t.Fatal(err)
	}
	if !m.PriceListed || m.PriceInput != 210 {
		t.Fatalf("没有带出价格：%+v", m)
	}
	if got := m.cost(llm.Usage{Chars: 20_000}); got != 4.2 {
		t.Errorf("一万个汉字应为 4.2 元，得到 %v", got)
	}
}
