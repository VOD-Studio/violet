// Package tag 提供标签的应用用例。
package tag

import (
	"context"
	"errors"
	"strings"
	"unicode"

	"github.com/google/uuid"

	domainshared "violet-api/internal/domain/shared"
	domaintag "violet-api/internal/domain/tag"
)

// TagDTO 标签读模型
type TagDTO struct {
	ID   int32  `json:"id"`
	Name string `json:"name"`
	Slug string `json:"slug"`
}

// Service 标签用例服务
type Service struct {
	repo domaintag.TagRepository
}

// NewService 构造标签服务
func NewService(repo domaintag.TagRepository) *Service {
	return &Service{repo: repo}
}

// List 列出所有标签
func (s *Service) List(ctx context.Context) ([]TagDTO, error) {
	tags, err := s.repo.FindAll(ctx)
	if err != nil {
		return nil, err
	}
	dtos := make([]TagDTO, 0, len(tags))
	for _, t := range tags {
		dtos = append(dtos, toDTO(t))
	}
	return dtos, nil
}

// ListPage 分页列出标签
func (s *Service) ListPage(ctx context.Context, q domainshared.PageQuery) (domainshared.PageResult[TagDTO], error) {
	result, err := s.repo.FindPage(ctx, q)
	if err != nil {
		return domainshared.PageResult[TagDTO]{}, err
	}
	dtos := make([]TagDTO, 0, len(result.Items))
	for _, t := range result.Items {
		dtos = append(dtos, toDTO(t))
	}
	return domainshared.NewPageResult(domainshared.PageQuery{Page: result.Page, Limit: result.Limit}, dtos, result.Total), nil
}

// Create 创建标签（自动生成 slug）
func (s *Service) Create(ctx context.Context, name string) (TagDTO, error) {
	slug := GenerateSlug(name)
	exists, err := s.repo.ExistsBySlug(ctx, slug)
	if err != nil {
		return TagDTO{}, err
	}
	if exists {
		return TagDTO{}, domaintag.ErrNameExists
	}
	id, err := s.repo.Save(ctx, domaintag.NewTag(0, name, slug))
	if err != nil {
		return TagDTO{}, err
	}
	return TagDTO{ID: id, Name: name, Slug: slug}, nil
}

// CreateOrGet 幂等创建标签：slug 已存在则返回已存在的标签，否则新建。
// 供 MCP create_tag 使用——agent 无需先 list 再 create，对每个标签直接调用即可。
// 与 Create 的区别：Create 重名报 ErrNameExists（admin HTTP 依赖 409 提示用户），
// CreateOrGet 重名返回已存在。
func (s *Service) CreateOrGet(ctx context.Context, name string) (TagDTO, error) {
	slug := GenerateSlug(name)
	existing, err := s.repo.FindBySlug(ctx, slug)
	if err == nil {
		return toDTO(existing), nil
	}
	if !errors.Is(err, domaintag.ErrNotFound) {
		return TagDTO{}, err
	}
	id, err := s.repo.Save(ctx, domaintag.NewTag(0, name, slug))
	if err != nil {
		return TagDTO{}, err
	}
	return TagDTO{ID: id, Name: name, Slug: slug}, nil
}

// Delete 删除标签
func (s *Service) Delete(ctx context.Context, id int32) error {
	return s.repo.Delete(ctx, id)
}

// UpdateInput 更新标签入参
type UpdateInput struct {
	ID   int32
	Name string
}

// Update 更新标签（重算 slug；若 slug 冲突则追加短 uuid）
func (s *Service) Update(ctx context.Context, in UpdateInput) (TagDTO, error) {
	t, err := s.repo.FindByID(ctx, in.ID)
	if err != nil {
		return TagDTO{}, err
	}
	newSlug := GenerateSlug(in.Name)
	// slug 变化且已被其他标签占用，追加短 uuid 避免冲突
	if newSlug != t.Slug() {
		exists, err := s.repo.ExistsBySlug(ctx, newSlug)
		if err != nil {
			return TagDTO{}, err
		}
		if exists {
			newSlug = newSlug + "-" + uuid.New().String()[:6]
		}
	}
	updated := domaintag.NewTag(t.ID(), in.Name, newSlug)
	if _, err := s.repo.Save(ctx, updated); err != nil {
		return TagDTO{}, err
	}
	return toDTO(updated), nil
}

func toDTO(t domaintag.Tag) TagDTO {
	return TagDTO{ID: t.ID(), Name: t.Name(), Slug: t.Slug()}
}

// GenerateSlug 从标题生成 URL 友好的 slug（支持中文，最大 50 字符）
func GenerateSlug(title string) string {
	slug := strings.ToLower(title)
	slug = strings.ReplaceAll(slug, " ", "-")
	var result []rune
	prevDash := false
	for _, r := range slug {
		if r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-' || unicode.Is(unicode.Han, r) {
			if r == '-' {
				if !prevDash {
					result = append(result, r)
					prevDash = true
				}
			} else {
				result = append(result, r)
				prevDash = false
			}
		}
	}
	slug = strings.Trim(string(result), "-")
	if len(slug) > 50 {
		runes := []rune(slug[:50])
		lastDash := -1
		for i := len(runes) - 1; i >= 0; i-- {
			if runes[i] == '-' {
				lastDash = i
				break
			}
		}
		if lastDash > 0 {
			slug = string(runes[:lastDash])
		} else {
			slug = string(runes)
		}
		slug = slug + "-" + uuid.New().String()[:6]
	}
	if slug == "" {
		slug = "tag-" + uuid.New().String()[:8]
	}
	return slug
}
