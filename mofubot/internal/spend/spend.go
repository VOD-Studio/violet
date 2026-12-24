// Package spend 让网站管理员在聊天里询问余额和用量。
package spend

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/protocol"
)

const (
	defaultDays = 30
	maxDays     = 90
	// maxModels 是一段时间里最多列出的模型数。
	maxModels = 8
)

// wanted 匹配像是在问余额或用量的话。
var wanted = regexp.MustCompile(`余额|用量|额度|(花|用|烧|剩).{0,6}(钱|费|积分|[Tt]oken)|(?i)balance|usage|credits`)

// Service 提供查询余额和用量的工具。
type Service struct {
	Models   *models.Service
	Settings *settings.Service
	Sites    *site.Service
}

var _ assistant.Extension = (*Service)(nil)

// Tools 实现 assistant.Extension。余额和费用只告诉网站管理员。
func (s *Service) Tools(_ context.Context, t assistant.Scope) []assistant.Tool {
	if !t.Admin {
		return nil
	}
	return []assistant.Tool{{
		Name: "mofu_usage", Title: "查余额和用量", Icon: protocol.IconUsage, ReadOnly: true,
		Description: "查你自己用的模型还剩多少余额、花了多少钱、用了多少 Token，以及今天还剩多少额度。对方问起这些时使用，不要凭印象回答。",
		Parameters:  json.RawMessage(`{"type":"object","properties":{"days":{"type":"integer","minimum":1,"maximum":90,"description":"统计最近多少天，包括今天，默认 30。今天的用量总会列出"}}}`),
		Run: func(ctx context.Context, args json.RawMessage) (string, error) {
			var in struct {
				Days int `json:"days"`
			}
			if len(args) > 0 {
				if err := json.Unmarshal(args, &in); err != nil {
					return "", failure("days 要填整数")
				}
			}
			if in.Days <= 0 {
				in.Days = defaultDays
			}
			return s.report(ctx, t, min(in.Days, maxDays))
		},
	}}
}

func (s *Service) report(ctx context.Context, t assistant.Scope, days int) (string, error) {
	config, err := s.Settings.Get(ctx, t.SiteID)
	if err != nil {
		return "", err
	}
	var b strings.Builder
	if err := s.balances(ctx, &b); err != nil {
		return "", err
	}
	today := config.Today()
	if err := s.spent(ctx, &b, t.SiteID, "今天", today); err != nil {
		return "", err
	}
	if days > 1 {
		if err := s.spent(ctx, &b, t.SiteID, fmt.Sprintf("最近 %d 天", days), today.AddDate(0, 0, 1-days)); err != nil {
			return "", err
		}
	}
	if err := s.left(ctx, &b, t.SiteID, config.Limits, today); err != nil {
		return "", err
	}
	b.WriteString("费用按标价估算，单位是元，以服务商的账单为准。挑对方问的说，不用全部念一遍。")
	if t.Room {
		b.WriteString("这里的其他人也看得到。")
	}
	return b.String(), nil
}

func failure(message string) error { return &assistant.ToolError{Status: "error", Message: message} }

// balances 写出每个来源的余额。来源由全部网站共用，接入了几个网站时，其中一个的管理员不一定能看。
func (s *Service) balances(ctx context.Context, b *strings.Builder) error {
	b.WriteString("## 余额\n")
	sites, err := s.Sites.List(ctx)
	if err != nil {
		return err
	}
	if len(sites) > 1 {
		b.WriteString("几个网站共用模型，余额只能在 MofuBot 后台的“模型”页查看。\n\n")
		return nil
	}
	providers, err := s.Models.Providers(ctx)
	if err != nil {
		return err
	}
	lines := make([]string, len(providers))
	var wait sync.WaitGroup
	for i, p := range providers {
		if !p.Enabled || !p.HasKey {
			continue
		}
		wait.Go(func() { lines[i] = s.balance(ctx, p) })
	}
	wait.Wait()
	if all := strings.Join(lines, ""); all != "" {
		b.WriteString(all + "\n")
	} else {
		b.WriteString("没有填写了密钥的来源。\n\n")
	}
	return nil
}

func (s *Service) balance(ctx context.Context, p models.Provider) string {
	list, err := s.Models.Balances(ctx, p.ID)
	if err != nil {
		slog.Warn("查询余额失败", "provider", p.ID, "error", err)
		return "- " + p.Name + "：这次没有查到\n"
	}
	if len(list) == 0 {
		return "- " + p.Name + "：不提供余额查询，要到服务商的网站上看\n"
	}
	var b strings.Builder
	for i, k := range list {
		b.WriteString("- " + p.Name)
		if len(list) > 1 {
			fmt.Fprintf(&b, " 第 %d 个密钥（可能与其他密钥是同一个账号，不要相加）", i+1)
		}
		b.WriteString("：")
		if k.Error != "" {
			b.WriteString("这次没有查到\n")
			continue
		}
		for j, v := range k.Balances {
			if j > 0 {
				b.WriteString("、")
			}
			b.WriteString(amount(v))
		}
		b.WriteByte('\n')
	}
	return b.String()
}

func amount(v llm.Balance) string {
	n := strconv.FormatFloat(v.Amount, 'f', 2, 64)
	switch v.Unit {
	case llm.UnitYuan:
		return n + " 元"
	case llm.UnitDollar:
		return n + " 美元"
	case llm.UnitCredit:
		return strconv.FormatFloat(v.Amount, 'f', -1, 64) + " 积分"
	}
	return n + " " + v.Unit
}

func (s *Service) spent(ctx context.Context, b *strings.Builder, siteID, title string, since time.Time) error {
	list, err := s.Models.Spent(ctx, siteID, since)
	if err != nil {
		return err
	}
	fmt.Fprintf(b, "## %s\n", title)
	if len(list) == 0 {
		b.WriteString("没有调用过模型\n\n")
		return nil
	}
	var total models.Spent
	for _, v := range list {
		total.Calls += v.Calls
		total.Input += v.Input
		total.Output += v.Output
		total.Cost += v.Cost
	}
	total.Model = "合计"
	line(b, total)
	for _, v := range list[:min(len(list), maxModels)] {
		line(b, v)
	}
	if n := len(list) - maxModels; n > 0 {
		fmt.Fprintf(b, "- 还有 %d 个模型没有列出\n", n)
	}
	b.WriteByte('\n')
	return nil
}

func line(b *strings.Builder, v models.Spent) {
	fmt.Fprintf(b, "- %s：%d 次，%d Token（输入 %d、输出 %d），", v.Model, v.Calls, v.Input+v.Output, v.Input, v.Output)
	if v.Cost > 0 {
		fmt.Fprintf(b, "约 %s 元\n", strconv.FormatFloat(v.Cost, 'f', 4, 64))
	} else {
		b.WriteString("免费或不知道价格\n")
	}
}

// left 写出今天的每日上限还剩多少，没有设上限的不写。
func (s *Service) left(ctx context.Context, b *strings.Builder, siteID string, limits settings.Limits, today time.Time) error {
	var lines []string
	add := func(name string, limit, used int) {
		if limit > 0 {
			lines = append(lines, fmt.Sprintf("- %s：上限 %d，已用 %d，还剩 %d\n", name, limit, used, max(limit-used, 0)))
		}
	}
	tokens, err := s.Models.TokensSince(ctx, siteID, today)
	if err != nil {
		return err
	}
	pictures, err := s.Models.CountSince(ctx, siteID, models.TaskImage, today)
	if err != nil {
		return err
	}
	voices, err := s.Models.CountSince(ctx, siteID, models.TaskSpeech, today)
	if err != nil {
		return err
	}
	songs, err := s.Models.CountSince(ctx, siteID, models.TaskSong, today)
	if err != nil {
		return err
	}
	add("Token", limits.Tokens, tokens)
	add("画图", limits.Pictures, pictures)
	add("语音", limits.Voices, voices)
	add("唱歌", limits.Songs, songs)
	if len(lines) > 0 {
		b.WriteString("## 网站今天的额度\n" + strings.Join(lines, "") + "\n")
	}
	return nil
}

// Context 实现 assistant.Extension。没有工具时说清楚，否则模型会编一个数。
func (s *Service) Context(_ context.Context, t assistant.Scope) string {
	if t.Admin || !wanted.MatchString(t.Text) {
		return ""
	}
	return "如果在问你自己的余额、花费或用量：你现在查不到，不要编数字。只有网站管理员直接找你问时才能查。"
}

// After 实现 assistant.Extension。
func (s *Service) After(context.Context, assistant.Scope, string) {}
