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
	// 打开模型列表时只短暂等待价目表，下载失败后隔一段时间再试。
	listingTimeout = 5 * time.Second
	listingRetry   = 10 * time.Minute
	// yuanPerDollar 是换算价目表用的固定汇率。费用只是估算，不值得为此再依赖一个汇率服务。
	yuanPerDollar = 7
)

// listing 是价目表里的一个模型。价格按每百万 token 计，单位为元，输入与输出都为 0 表示没有标价。
type listing struct {
	input, output, cached, written float64
	// use 是 llm.UseChat 等用途，价目表没有说明时为空。
	use    string
	vision bool
}

// priceTable 是下载好的价目表，键为厂商与模型标识。
type priceTable struct {
	at     time.Time
	models map[string]listing
}

// listedUses 把价目表的用途换算成自己的，没有列出的都不是 MofuBot 用得上的。
var listedUses = map[string]string{"chat": llm.UseChat, "embedding": llm.UseEmbedding, "image_generation": llm.UseImage,
	"audio_speech": llm.UseSpeech, "audio_transcription": llm.UseHearing, "": "", "responses": "", "completion": ""}

func priceKey(group, model string) string { return group + "/" + strings.ToLower(model) }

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
	for _, m := range list {
		if !m.PriceListed && (m.PriceInput > 0 || m.PriceOutput > 0) {
			continue
		}
		source := sources[m.ProviderID]
		if s.PriceTable != "" && llm.PriceGroup(source.Kind, source.BaseURL) != "" {
			if table := s.prices.Load(); table == nil || time.Since(table.at) > priceAge {
				if _, err := s.loadTable(ctx, priceTimeout); err != nil {
					return err
				}
			}
		}
		p := s.listed(source, m.Model)
		if p.input+p.output == 0 {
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

// loadTable 下载价目表，调用方持有 Service.pricing。
func (s *Service) loadTable(ctx context.Context, timeout time.Duration) (*priceTable, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	s.priceTried = time.Now()
	models, err := loadPrices(ctx, s.PriceTable)
	if err != nil {
		return nil, fmt.Errorf("读取价目表: %w", err)
	}
	table := &priceTable{time.Now(), models}
	s.prices.Store(table)
	return table, nil
}

// listings 返回查找价格的函数。还没有下载过价目表时短暂等待，查不到时返回零值。
func (s *Service) listings(ctx context.Context) func(p Provider, model string) listing {
	if s.prices.Load() == nil && s.PriceTable != "" && s.pricing.TryLock() {
		if s.prices.Load() == nil && time.Since(s.priceTried) > listingRetry {
			if _, err := s.loadTable(ctx, listingTimeout); err != nil {
				slog.Warn("读取模型用途失败", "error", err)
			}
		}
		s.pricing.Unlock()
	}
	return s.listed
}

// listed 查找来源自带的价格和已经下载好的价目表。
func (s *Service) listed(p Provider, model string) listing {
	if price := llm.KindOf(p.Kind).CharPrice; price > 0 {
		return listing{input: price * yuanPerDollar}
	}
	table, group := s.prices.Load(), llm.PriceGroup(p.Kind, p.BaseURL)
	if table == nil || group == "" {
		return listing{}
	}
	return table.models[priceKey(group, model)]
}

// settleUse 确定模型的用途：价目表有说明时以它为准。既能听又能说的模型价目表只记成对话，保留从标识判断的结果。
func settleUse(guessed string, listed listing) string {
	if listed.use == "" || guessed == llm.UseVoice {
		return guessed
	}
	return listed.use
}

func loadPrices(ctx context.Context, address string) (map[string]listing, error) {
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
	out := map[string]listing{}
	for id, item := range raw {
		var v struct {
			Group   string  `json:"litellm_provider"`
			Mode    string  `json:"mode"`
			Vision  bool    `json:"supports_vision"`
			Input   float64 `json:"input_cost_per_token"`
			Output  float64 `json:"output_cost_per_token"`
			Cached  float64 `json:"cache_read_input_token_cost"`
			Written float64 `json:"cache_creation_input_token_cost"`
		}
		// 个别条目格式不同，跳过它，不影响其他模型。
		if json.Unmarshal(item, &v) != nil || v.Group == "" || v.Input < 0 || v.Output < 0 || v.Cached < 0 || v.Written < 0 {
			continue
		}
		use, known := listedUses[v.Mode]
		if !known {
			use = llm.UseOther
		}
		out[priceKey(v.Group, strings.TrimPrefix(id, v.Group+"/"))] = listing{yuan(v.Input), yuan(v.Output), yuan(v.Cached), yuan(v.Written), use, v.Vision}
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

func (s *Service) updatePrices(ctx context.Context) {
	if err := s.fillPrices(ctx); err != nil && ctx.Err() == nil {
		slog.Warn("更新模型价格失败，明天再试", "error", err)
	}
}
