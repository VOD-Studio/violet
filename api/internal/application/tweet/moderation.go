package tweet

import (
	"context"
	"errors"
	"strings"
	"time"

	"violet-api/internal/domain/shared"
	domaintweet "violet-api/internal/domain/tweet"
	"violet-api/internal/middleware"
)

// 后台推文管理的权限码（migration 196）。
const (
	PermView = "tweet:view"
	PermPin  = "tweet:pin"
	PermHide = "tweet:hide"
)

// maxBulkTweets 一次批量操作的上限，避免一次请求锁住过多行。
const maxBulkTweets = 100

var errModerationUnsupported = shared.Internal("推文仓储不支持置顶与隐藏", nil)

// AdminTweetPage 后台推文列表的一页。
type AdminTweetPage struct {
	Items []TweetDTO `json:"items"`
	Total int64      `json:"total"`
	Page  int        `json:"page"`
	Limit int        `json:"limit"`
}

// can 判断操作者是否有某个权限码（内置超管通配）。
func (s *Service) can(ctx context.Context, code string) bool {
	root := middleware.GetUserIsRoot(ctx)
	if root {
		return true
	}
	if s.perm == nil || middleware.GetUserID(ctx) == "" {
		return false
	}
	return s.perm.HasPermission(middleware.GetUserRole(ctx), root, code)
}

func (s *Service) moderation() (domaintweet.ModerationRepository, error) {
	repo, ok := s.repo.(domaintweet.ModerationRepository)
	if !ok {
		return nil, errModerationUnsupported
	}
	return repo, nil
}

// hiddenQuotes 找出引用目标里因隐藏而未读到的推文；查询失败时按已删除处理。
func (s *Service) hiddenQuotes(ctx context.Context, quoteIDs []shared.ID, found map[string]*domaintweet.Tweet) map[string]bool {
	missing := make([]shared.ID, 0, len(quoteIDs))
	for _, id := range quoteIDs {
		if _, ok := found[id.String()]; !ok {
			missing = append(missing, id)
		}
	}
	repo, ok := s.repo.(domaintweet.ModerationRepository)
	if !ok || len(missing) == 0 {
		return map[string]bool{}
	}
	hidden, err := repo.FindHiddenIDs(ctx, missing)
	if err != nil {
		return map[string]bool{}
	}
	return hidden
}

// ensureTweetVisible 隐藏的推文只对作者本人与有隐藏权限的管理员开放评论区与互动；
// 推文不存在时沿用各接口原有行为，其它查询错误直接返回，不在查不到时放行。
func (s *Service) ensureTweetVisible(ctx context.Context, id shared.ID) error {
	tw, err := s.repo.FindByID(ctx, id)
	if errors.Is(err, domaintweet.ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	if !tw.VisibleTo(middleware.GetUserID(ctx), s.can(ctx, PermHide)) {
		return domaintweet.ErrNotFound
	}
	return nil
}

// FindVisibleByID 按当前查看者读取推文：隐藏的推文只有作者本人与有隐藏权限的管理员能读到，
// 其他人得到 ErrNotFound。供评论回应等相邻用例复用同一可见性规则。
func (s *Service) FindVisibleByID(ctx context.Context, id shared.ID) (*domaintweet.Tweet, error) {
	tw, err := s.repo.FindByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if !tw.VisibleTo(middleware.GetUserID(ctx), s.can(ctx, PermHide)) {
		return nil, domaintweet.ErrNotFound
	}
	return tw, nil
}

// Pinned 当前置顶推文；没有时返回 nil。
func (s *Service) Pinned(ctx context.Context) (*TweetDTO, error) {
	repo, err := s.moderation()
	if err != nil {
		return nil, err
	}
	tw, err := repo.FindPinned(ctx)
	if err != nil || tw == nil {
		return nil, err
	}
	dto := s.toDTOs(ctx, []*domaintweet.Tweet{tw})[0]
	return &dto, nil
}

// AdminList 后台推文列表。
func (s *Service) AdminList(ctx context.Context, rawTab, keyword string, q shared.PageQuery) (AdminTweetPage, error) {
	filter, err := s.adminFilter(ctx, rawTab, keyword)
	if err != nil {
		return AdminTweetPage{}, err
	}
	repo, err := s.moderation()
	if err != nil {
		return AdminTweetPage{}, err
	}
	page, err := repo.FindAdminPage(ctx, filter, q)
	if err != nil {
		return AdminTweetPage{}, err
	}
	return AdminTweetPage{Items: s.toDTOs(ctx, page.Items), Total: page.Total, Page: page.Page, Limit: page.Limit}, nil
}

// AdminCounts 后台各分组数量。
func (s *Service) AdminCounts(ctx context.Context, keyword string) (domaintweet.AdminCounts, error) {
	filter, err := s.adminFilter(ctx, "", keyword)
	if err != nil {
		return domaintweet.AdminCounts{}, err
	}
	repo, err := s.moderation()
	if err != nil {
		return domaintweet.AdminCounts{}, err
	}
	return repo.CountAdmin(ctx, filter)
}

func (s *Service) adminFilter(ctx context.Context, rawTab, keyword string) (domaintweet.AdminFilter, error) {
	tab, ok := domaintweet.ParseAdminTab(rawTab)
	if !ok {
		return domaintweet.AdminFilter{}, shared.BadRequest("非法的推文分组")
	}
	viewer, err := shared.ParseID(middleware.GetUserID(ctx))
	if err != nil {
		return domaintweet.AdminFilter{}, shared.Unauthorized("请先登录")
	}
	return domaintweet.AdminFilter{Tab: tab, ViewerID: viewer, Keyword: strings.TrimSpace(keyword)}, nil
}

// Pin 置顶一条推文，替换原来的置顶。
func (s *Service) Pin(ctx context.Context, rawID string) error {
	repo, err := s.moderation()
	if err != nil {
		return err
	}
	tw, err := s.findByID(ctx, rawID)
	if err != nil {
		return err
	}
	if tw.IsPinned() {
		return nil
	}
	replaced, err := repo.Pin(ctx, tw.ID(), time.Now().UTC())
	if err != nil {
		return err
	}
	events := []shared.DomainEvent{}
	if replaced != nil && replaced.ID() != tw.ID() {
		events = append(events, domaintweet.NewTweetModerated(replaced, domaintweet.ActionUnpin))
	}
	events = append(events, domaintweet.NewTweetModerated(tw, domaintweet.ActionPin))
	s.publishEvents(ctx, events)
	return nil
}

// Unpin 取消置顶；未置顶时幂等。
func (s *Service) Unpin(ctx context.Context, rawID string) error {
	repo, err := s.moderation()
	if err != nil {
		return err
	}
	tw, err := s.findByID(ctx, rawID)
	if err != nil {
		return err
	}
	changed, err := repo.Unpin(ctx, tw.ID())
	if err != nil || !changed {
		return err
	}
	s.publishEvents(ctx, []shared.DomainEvent{domaintweet.NewTweetModerated(tw, domaintweet.ActionUnpin)})
	return nil
}

// SetHidden 批量隐藏或恢复，返回状态确实改变的条数。
func (s *Service) SetHidden(ctx context.Context, rawIDs []string, hidden bool) (int, error) {
	ids, err := parseBulkIDs(rawIDs)
	if err != nil {
		return 0, err
	}
	repo, err := s.moderation()
	if err != nil {
		return 0, err
	}
	changed, err := repo.SetHidden(ctx, ids, hidden, time.Now().UTC())
	if err != nil {
		return 0, err
	}
	action := domaintweet.ActionRestore
	if hidden {
		action = domaintweet.ActionHide
	}
	events := make([]shared.DomainEvent, 0, len(changed))
	for _, tw := range changed {
		events = append(events, domaintweet.NewTweetModerated(tw, action))
	}
	s.publishEvents(ctx, events)
	return len(changed), nil
}

// BulkDelete 批量物理删除；每条仍按删除权限判定，遇到第一条失败即停止。
func (s *Service) BulkDelete(ctx context.Context, rawIDs []string) (int, error) {
	ids, err := parseBulkIDs(rawIDs)
	if err != nil {
		return 0, err
	}
	deleted := 0
	for _, id := range ids {
		if err := s.Delete(ctx, id.String()); err != nil {
			if shared.IsDomainError(err, shared.CodeNotFound) {
				continue
			}
			return deleted, err
		}
		deleted++
	}
	return deleted, nil
}

func parseBulkIDs(raw []string) ([]shared.ID, error) {
	if len(raw) == 0 {
		return nil, shared.BadRequest("请选择推文")
	}
	if len(raw) > maxBulkTweets {
		return nil, shared.BadRequest("一次最多操作 100 条推文")
	}
	seen := make(map[string]bool, len(raw))
	ids := make([]shared.ID, 0, len(raw))
	for _, r := range raw {
		id, err := shared.ParseID(r)
		if err != nil || id.IsZero() {
			return nil, shared.BadRequest("非法的推文 ID")
		}
		if seen[id.String()] {
			continue
		}
		seen[id.String()] = true
		ids = append(ids, id)
	}
	return ids, nil
}
