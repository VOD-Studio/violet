package models

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
)

const (
	priceAge     = 24 * time.Hour
	priceTimeout = time.Minute
	// yuanPerDollar 是换算价目表用的固定汇率。费用只是估算，不值得为此再依赖一个汇率服务。
	yuanPerDollar = 7
)

// price 按每百万 token 计，单位为元。
type price struct{ input, output, cached, written float64 }

// priceTable 是下载好的价目表，键为厂商与模型标识。只由 fillPrices 使用，调用方持有 Service.pricing。
type priceTable struct {
	at     time.Time
	prices map[string]price
}

func priceKey(group, model string) string { return group + "/" + strings.ToLower(model) }

// fillPrices 为没有填写价格的模型查公开价目表，已经来自价目表的随它更新。管理员填写的价格不动，查不到的留空。
func (s *Service) fillPrices(ctx context.Context) error {
	if s.PriceTable == "" {
		return nil
	}
	s.pricing.Lock()
	defer s.pricing.Unlock()
	providers, err := s.Providers(ctx)
	if err != nil {
		return err
	}
	groups := map[string]string{}
	for _, p := range providers {
		groups[p.ID] = llm.PriceGroup(p.Kind, p.BaseURL)
	}
	list, err := s.Models(ctx)
	if err != nil {
		return err
	}
	for _, m := range list {
		group := groups[m.ProviderID]
		if group == "" || (!m.PriceListed && (m.PriceInput > 0 || m.PriceOutput > 0)) {
			continue
		}
		if s.prices.prices == nil || time.Since(s.prices.at) > priceAge {
			if s.prices.prices, err = loadPrices(ctx, s.PriceTable); err != nil {
				return fmt.Errorf("读取价目表: %w", err)
			}
			s.prices.at = time.Now()
		}
		p, ok := s.prices.prices[priceKey(group, m.Model)]
		if !ok {
			continue
		}
		// 查价期间管理员可能刚好填写了价格，以他填写的为准。
		if _, err := s.db.Write.ExecContext(ctx, `UPDATE models SET price_input = ?, price_output = ?, price_cached = ?, price_written = ?, price_listed = 1
			WHERE id = ? AND model = ? AND (price_listed = 1 OR (price_input = 0 AND price_output = 0))`, p.input, p.output, p.cached, p.written, m.ID, m.Model); err != nil {
			return err
		}
	}
	return nil
}

func loadPrices(ctx context.Context, address string) (map[string]price, error) {
	ctx, cancel := context.WithTimeout(ctx, priceTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	resp, err := http.DefaultClient.Do(req)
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
	out := map[string]price{}
	for id, item := range raw {
		var v struct {
			Group   string  `json:"litellm_provider"`
			Input   float64 `json:"input_cost_per_token"`
			Output  float64 `json:"output_cost_per_token"`
			Cached  float64 `json:"cache_read_input_token_cost"`
			Written float64 `json:"cache_creation_input_token_cost"`
		}
		// 个别条目格式不同，跳过它，不影响其他模型。
		if json.Unmarshal(item, &v) != nil || v.Group == "" || v.Input < 0 || v.Output < 0 || v.Cached < 0 || v.Written < 0 || v.Input+v.Output == 0 {
			continue
		}
		out[priceKey(v.Group, strings.TrimPrefix(id, v.Group+"/"))] = price{yuan(v.Input), yuan(v.Output), yuan(v.Cached), yuan(v.Written)}
	}
	return out, nil
}

// cost 估算一次调用的费用，单位为元。
func (m Model) cost(u llm.Usage) float64 {
	hit := min(u.Cached, u.Input)
	written := min(u.Written, u.Input-hit)
	return (float64(u.Input-hit-written)*m.PriceInput +
		float64(hit)*cmp.Or(m.PriceCached, m.PriceInput) +
		float64(written)*cmp.Or(m.PriceWritten, m.PriceInput) +
		float64(u.Output)*m.PriceOutput) / 1e6
}

func (s *Service) updatePrices(ctx context.Context) {
	if err := s.fillPrices(ctx); err != nil && ctx.Err() == nil {
		slog.Warn("更新模型价格失败，明天再试", "error", err)
	}
}
