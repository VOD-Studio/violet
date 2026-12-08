package comment

import (
	"context"
	"strings"

	domain "violet-api/internal/domain/comment"
	domainmod "violet-api/internal/domain/moderation"
	"violet-api/internal/domain/shared"
)

// ModerationGuard 评论模块消费的内容风控只读判定端口。
type ModerationGuard interface {
	Check(ctx context.Context, in domainmod.CheckInput) (domainmod.Decision, error)
}

// BlacklistWriter 供评论审核工作台一键拉黑作者 IP / 邮箱的写入端口。
type BlacklistWriter interface {
	UpsertBlacklistEntry(ctx context.Context, kind domainmod.BlacklistKind, value, reason string) (domainmod.BlacklistEntry, error)
}

// WithModeration 为评论服务注入内容风控引擎与黑名单写入端口（未注入时退化为原有审核开关逻辑）。
func (s *Service) WithModeration(guard ModerationGuard, bl BlacklistWriter) *Service {
	s.guard = guard
	s.blacklist = bl
	return s
}

func (s *Service) evaluateModeration(ctx context.Context, in CreateInput, userID *shared.ID, actorExempt bool) (domainmod.Decision, error) {
	if s.guard == nil {
		return domainmod.Decision{Action: domainmod.ActionAllow}, nil
	}
	var approvedCount int64
	if userID != nil && !actorExempt && !in.IsAI {
		if n, err := s.commentRepo.CountApprovedByUser(ctx, *userID); err == nil {
			approvedCount = n
		}
	}
	var links []string
	if u := strings.TrimSpace(in.AuthorURL); u != "" {
		links = append(links, u)
	}
	return s.guard.Check(ctx, domainmod.CheckInput{
		Scene: domainmod.SceneComment,
		Fields: map[string]string{
			"body":        in.Body,
			"author_name": in.AuthorName,
		},
		Links: links,
		Actor: domainmod.ActorContext{
			UserID:        in.UserID,
			Exempt:        actorExempt,
			Email:         in.AuthorEmail,
			IPHash:        in.IPHash,
			ApprovedCount: approvedCount,
		},
	})
}

func toCommentHits(hits []domainmod.RuleHit) []domain.ModerationHit {
	if len(hits) == 0 {
		return nil
	}
	out := make([]domain.ModerationHit, 0, len(hits))
	for _, h := range hits {
		out = append(out, domain.ModerationHit{
			Source:   h.Source,
			RuleType: h.RuleType,
			Category: h.Category,
			Field:    h.Field,
			Label:    h.Label,
			Action:   string(h.Action),
		})
	}
	return out
}

// BlacklistAuthor 将指定评论作者的 IP Hash、邮箱或邮箱域名一键加入内容风控黑名单。
func (s *Service) BlacklistAuthor(ctx context.Context, commentID string, kind domainmod.BlacklistKind, reason string) (domainmod.BlacklistEntry, error) {
	if s.blacklist == nil {
		return domainmod.BlacklistEntry{}, shared.Internal("内容风控黑名单未启用", nil)
	}
	cid, err := shared.ParseID(commentID)
	if err != nil {
		return domainmod.BlacklistEntry{}, err
	}
	c, err := s.commentRepo.FindByID(ctx, cid)
	if err != nil {
		return domainmod.BlacklistEntry{}, err
	}
	var value string
	switch kind {
	case domainmod.BlacklistIPHash:
		value = strings.TrimSpace(c.IPHash())
		if value == "" {
			return domainmod.BlacklistEntry{}, shared.BadRequest("该评论未记录 IP 哈希，无法拉黑 IP")
		}
	case domainmod.BlacklistEmail:
		value = strings.TrimSpace(c.AuthorEmail())
		if value == "" {
			return domainmod.BlacklistEntry{}, shared.BadRequest("该评论未记录邮箱，无法拉黑邮箱")
		}
	case domainmod.BlacklistEmailDomain:
		_, domainPart, ok := strings.Cut(strings.TrimSpace(c.AuthorEmail()), "@")
		if !ok || domainPart == "" {
			return domainmod.BlacklistEntry{}, shared.BadRequest("该评论未记录有效邮箱域名")
		}
		value = domainPart
	default:
		return domainmod.BlacklistEntry{}, shared.BadRequest("仅支持按 ip_hash、email 或 email_domain 拉黑")
	}
	if strings.TrimSpace(reason) == "" {
		reason = "来自评论审核工作台一键拉黑"
	}
	return s.blacklist.UpsertBlacklistEntry(ctx, kind, value, reason)
}
