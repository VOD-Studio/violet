package models

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"math"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/outbound"
)

const (
	priceAge = 24 * time.Hour
	// 价目表有几兆，经代理下载可能要一两分钟。
	priceTimeout = 5 * time.Minute
	// 打开模型列表时只短暂等待价目表，下载会在后台继续。下载失败后隔一段时间再试。
	listingTimeout = 3 * time.Second
	listingRetry   = 10 * time.Minute
	// yuanPerDollar 是换算价目表用的固定汇率。费用只是估算，不值得为此再依赖一个汇率服务。
	yuanPerDollar = 7
)

// listing 是价目表里的一个模型。价格按每百万 token 计，单位为元，输入与输出都为 0 表示没有标价。
type listing struct {
	Input   float64 `json:"i,omitempty"`
	Output  float64 `json:"o,omitempty"`
	Cached  float64 `json:"c,omitempty"`
	Written float64 `json:"w,omitempty"`
	// Use 是 llm.UseChat 等用途，价目表没有说明时为空。
	Use    string `json:"u,omitempty"`
	Vision bool   `json:"v,omitempty"`
	// Free 表示价目表写明不收费，与没有写价格不同。
	Free bool `json:"f,omitempty"`
	// Reference 表示不是这个来源自己的标价，而是其他服务对同一个模型最常见的价格。
	Reference bool `json:"r,omitempty"`
	// Retired 是服务商公布的下线日期，形如 2026-10-16，没有公布时为空。
	Retired string `json:"d,omitempty"`
	// Thinking 是能选的思考档位，由浅到深，用空格隔开。价目表没有说明时为空。
	Thinking string `json:"t,omitempty"`
}

// priceVersion 在 listing 的含义变化时增加，让旧版本保存的价目表重新下载。
const priceVersion = 2

func (l listing) priced() bool { return l.Input+l.Output > 0 }

// priceTable 是下载好的价目表，键为厂商与模型标识。
type priceTable struct {
	Version int                `json:"version"`
	At      time.Time          `json:"at"`
	Models  map[string]listing `json:"models"`
}

// errNoPrices 表示没有设置价目表，或者不久前刚失败过。
var errNoPrices = errors.New("价目表暂时不可用")

// listedUses 把价目表的用途换算成自己的，没有列出的都不是 MofuBot 用得上的。
var listedUses = map[string]string{"chat": llm.UseChat, "embedding": llm.UseEmbedding, "image_generation": llm.UseImage,
	"audio_speech": llm.UseSpeech, "audio_transcription": llm.UseHearing, "": "", "responses": "", "completion": ""}

func priceKey(group, model string) string { return group + "/" + strings.ToLower(model) }

// referenceKey 忽略模型标识里的开发者前缀，因为各家转售时写法不同。
func referenceKey(model string) string { return priceKey("", model[strings.LastIndex(model, "/")+1:]) }

// fillPrices 为没有填写价格的模型查公开价目表，已经来自价目表的随它更新。管理员填写的价格不动，查不到的留空。
func (s *Service) fillPrices(ctx context.Context) error {
	s.pricing.Lock()
	defer s.pricing.Unlock()
	providers, err := s.Providers(ctx)
	if err != nil {
		return err
	}
	sources := map[string]Provider{}
	for _, p := range providers {
		sources[p.ID] = p
	}
	list, err := s.Models(ctx)
	if err != nil {
		return err
	}
	var stale error
	for _, m := range list {
		if !m.PriceListed && (m.PriceInput > 0 || m.PriceOutput > 0) {
			continue
		}
		source := sources[m.ProviderID]
		if s.PriceTable != "" && !llm.Local(source.Kind, source.BaseURL) && stale == nil {
			if table := s.prices.Load(); table == nil || time.Since(table.At) > priceAge {
				// 下载失败时手上的旧价目表仍然可用。
				if stale = s.awaitTable(ctx, priceTimeout); stale != nil && ctx.Err() != nil {
					return stale
				}
			}
		}
		p := s.listed(source, m.Model)
		if !p.priced() {
			continue
		}
		// 查价期间管理员可能刚好填写了价格，以他填写的为准。
		if _, err := s.db.Write.ExecContext(ctx, `UPDATE models SET price_input = ?, price_output = ?, price_cached = ?, price_written = ?, price_listed = 1
			WHERE id = ? AND model = ? AND (price_listed = 1 OR (price_input = 0 AND price_output = 0))`, p.Input, p.Output, p.Cached, p.Written, m.ID, m.Model); err != nil {
			return err
		}
	}
	return stale
}

// OpenPrices 读取上次下载的价目表，之后把新下载的保存到同一个文件，重启后不必等它重新下载。
func (s *Service) OpenPrices(path string) {
	s.priceFile = path
	if s.PriceTable == "" {
		return
	}
	raw, err := os.ReadFile(path) // #nosec G304 -- 路径由部署配置决定
	if errors.Is(err, fs.ErrNotExist) {
		return
	}
	var table priceTable
	if err == nil {
		err = json.Unmarshal(raw, &table)
	}
	if err != nil || len(table.Models) == 0 {
		slog.Warn("读取保存的价目表失败，会重新下载", "error", err)
		return
	}
	if table.Version != priceVersion {
		table.At = time.Time{}
	}
	s.prices.Store(&table)
}

// awaitTable 下载价目表并最多等待 wait。同时只有一次下载，等待的人离开后仍会继续。
func (s *Service) awaitTable(ctx context.Context, wait time.Duration) error {
	s.loadMu.Lock()
	if s.loading == nil {
		if s.PriceTable == "" || time.Since(s.priceTried) < listingRetry {
			s.loadMu.Unlock()
			return errNoPrices
		}
		s.priceTried = time.Now()
		done := make(chan struct{})
		s.loading = done
		go func() {
			err := s.loadTable()
			s.loadMu.Lock()
			s.loading, s.loadErr = nil, err
			if err == nil {
				s.priceTried = time.Time{}
			}
			s.loadMu.Unlock()
			close(done)
			s.wake()
		}()
	}
	done := s.loading
	s.loadMu.Unlock()
	timer := time.NewTimer(wait)
	defer timer.Stop()
	select {
	case <-done:
		s.loadMu.Lock()
		defer s.loadMu.Unlock()
		return s.loadErr
	case <-timer.C:
		return errNoPrices
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (s *Service) loadTable() error {
	ctx, cancel := context.WithTimeout(context.Background(), priceTimeout)
	defer cancel()
	models, err := loadPrices(ctx, s.PriceTable)
	if err != nil {
		return fmt.Errorf("读取价目表: %w", err)
	}
	table := &priceTable{priceVersion, time.Now(), models}
	s.prices.Store(table)
	if s.priceFile == "" {
		return nil
	}
	raw, err := json.Marshal(table)
	if err == nil {
		// 先写到旁边再改名，中途退出时不会留下半份。
		if err = os.WriteFile(s.priceFile+".new", raw, 0o600); err == nil {
			err = os.Rename(s.priceFile+".new", s.priceFile)
		}
	}
	if err != nil {
		slog.Warn("保存价目表失败，重启后要重新下载", "error", err)
	}
	return nil
}

// Pricing 表示价目表还在下载，过一会儿再查才有价格。
func (s *Service) Pricing() bool {
	s.loadMu.Lock()
	defer s.loadMu.Unlock()
	return s.loading != nil && s.prices.Load() == nil
}

// listed 查找来源自带的价格和已经下载好的价目表。来源自己没有标价时用其他服务的价格作参考，本地服务除外。
func (s *Service) listed(p Provider, model string) listing {
	if price := llm.KindOf(p.Kind).CharPrice; price > 0 {
		return listing{Input: price * yuanPerDollar}
	}
	table := s.prices.Load()
	if table == nil || llm.Local(p.Kind, p.BaseURL) {
		return listing{}
	}
	var own listing
	if group := llm.PriceGroup(p.Kind, p.BaseURL); group != "" {
		own = table.Models[priceKey(group, model)]
	}
	if own.priced() || own.Free {
		return own
	}
	found := table.Models[referenceKey(model)]
	found.Use, found.Vision, found.Retired = own.Use, own.Vision, own.Retired
	return found
}

// settleUse 确定模型的用途：价目表有说明时以它为准。既能听又能说的模型价目表只记成对话，保留从标识判断的结果。
// kind 是来源的种类：翻唱服务的模型都是翻唱，不能唱歌的来源用不上歌曲模型。
func settleUse(guessed string, listed listing, kind string) string {
	if llm.Covers(kind) {
		return llm.UseCover
	}
	use := listed.Use
	if use == "" || guessed == llm.UseVoice || (use == llm.UseSong && guessed == llm.UseOther) {
		use = guessed
	}
	if use == llm.UseSong && !llm.Sings(kind) {
		return llm.UseOther
	}
	return use
}

func loadPrices(ctx context.Context, address string) (map[string]listing, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	resp, err := outbound.Do(outbound.Client, req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("服务返回 %d", resp.StatusCode)
	}
	var raw map[string]json.RawMessage
	if err := json.NewDecoder(io.LimitReader(resp.Body, 64<<20)).Decode(&raw); err != nil {
		return nil, err
	}
	yuan := func(perToken float64) float64 { return math.Round(perToken*1e6*yuanPerDollar*1e4) / 1e4 }
	out := map[string]listing{}
	// votes 统计同一个模型在各家的价格，同一家可能用几种写法重复列出。
	votes := map[string]map[listing]int{}
	// thinking 同样统计思考的档位。
	thinking := map[string]map[string]int{}
	for id, item := range raw {
		var v struct {
			Group   string   `json:"litellm_provider"`
			Mode    string   `json:"mode"`
			Vision  bool     `json:"supports_vision"`
			Input   *float64 `json:"input_cost_per_token"`
			Output  float64  `json:"output_cost_per_token"`
			Cached  float64  `json:"cache_read_input_token_cost"`
			Written float64  `json:"cache_creation_input_token_cost"`
			Retired string   `json:"deprecation_date"`
			// 歌曲按首收费，价目表借用了每张图的字段。
			Each    float64  `json:"output_cost_per_image"`
			Outputs []string `json:"supported_output_modalities"`
			efforts
		}
		// 个别条目格式不同，跳过它，不影响其他模型。
		if json.Unmarshal(item, &v) != nil || v.Group == "" || (v.Input != nil && *v.Input < 0) || v.Output < 0 || v.Cached < 0 || v.Written < 0 {
			continue
		}
		use, known := listedUses[v.Mode]
		if !known {
			use = llm.UseOther
		}
		input := 0.0
		if v.Input != nil {
			input = *v.Input
		}
		found := listing{Input: yuan(input), Output: yuan(v.Output), Cached: yuan(v.Cached), Written: yuan(v.Written), Use: use, Vision: v.Vision}
		if _, err := time.Parse(time.DateOnly, v.Retired); err == nil {
			found.Retired = v.Retired
		}
		if v.Each > 0 && !found.priced() && slices.Contains(v.Outputs, "audio") {
			found.Use, found.Input = llm.UseSong, yuan(v.Each)
		}
		found.Free = v.Input != nil && !found.priced()
		found.Thinking = v.levels()
		out[priceKey(v.Group, strings.TrimPrefix(id, v.Group+"/"))] = found
		if found.Thinking != "" {
			key := referenceKey(id)
			if thinking[key] == nil {
				thinking[key] = map[string]int{}
			}
			thinking[key][found.Thinking]++
		}
		if found.priced() {
			key := referenceKey(id)
			if votes[key] == nil {
				votes[key] = map[listing]int{}
			}
			votes[key][listing{Input: found.Input, Output: found.Output, Cached: found.Cached, Reference: true}]++
		}
	}
	for key, prices := range votes {
		best := listing{}
		for price, n := range prices {
			if d := cmp.Or(cmp.Compare(n, prices[best]), cmp.Compare(best.Input+best.Output, price.Input+price.Output), cmp.Compare(best.Cached, price.Cached), cmp.Compare(best.Input, price.Input)); d > 0 {
				best = price
			}
		}
		out[key] = best
	}
	for key, levels := range thinking {
		best := ""
		for level, n := range levels {
			if cmp.Or(cmp.Compare(n, levels[best]), cmp.Compare(len(level), len(best)), cmp.Compare(level, best)) > 0 {
				best = level
			}
		}
		found := out[key]
		found.Thinking = best
		out[key] = found
	}
	return out, nil
}

// cost 估算一次调用的费用，单位为元。
func (m Model) cost(u llm.Usage) float64 {
	hit := min(u.Cached, u.Input)
	written := min(u.Written, u.Input-hit)
	return (float64(u.Input-hit-written+u.Chars)*m.PriceInput +
		float64(hit)*cmp.Or(m.PriceCached, m.PriceInput) +
		float64(written)*cmp.Or(m.PriceWritten, m.PriceInput) +
		float64(u.Output)*m.PriceOutput) / 1e6
}

// updatePrices 更新价格，失败时返回 false。
func (s *Service) updatePrices(ctx context.Context) bool {
	err := s.fillPrices(ctx)
	if err != nil && ctx.Err() == nil {
		slog.Warn("更新模型价格失败，稍后再试", "error", err)
	}
	return err == nil
}
