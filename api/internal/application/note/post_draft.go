package note

import (
	"context"
	"errors"
	"time"

	domainnote "violet-api/internal/domain/note"
	"violet-api/internal/domain/shared"
)

// PostDraftWriter 由文章模块提供的草稿写入能力。
type PostDraftWriter interface {
	// CreateDraft 以 authorID 新建一篇草稿，返回文章 ID 与实际标题。
	CreateDraft(ctx context.Context, authorID string, draft domainnote.PostDraft) (postID string, title string, err error)
	// DiscardDraft 物理删除刚建的草稿，用于并发转换时回滚。
	DiscardDraft(ctx context.Context, postID string) error
}

// PostDraftDTO 手记转出的文章。
type PostDraftDTO struct {
	PostID string `json:"post_id"`
	Title  string `json:"title"`
	// Status 文章当前状态：draft / scheduled / published / archived
	Status string `json:"status"`
	// Trashed 文章在回收站
	Trashed bool `json:"trashed"`
}

// ConvertResultDTO 转换结果；Created 为 false 表示这条手记早已转出过，返回的是那篇文章。
type ConvertResultDTO struct {
	Post    PostDraftDTO `json:"post"`
	Created bool         `json:"created"`
}

// PostDraftService 把手记转为文章草稿。原手记保持不变，一条手记只转出一篇文章。
type PostDraftService struct {
	notes domainnote.Repository
	links domainnote.PostDraftLinkRepository
	posts PostDraftWriter
	loc   *time.Location
}

// NewPostDraftService 创建转换用例；loc 决定无标题手记兜底标题里的日期。
func NewPostDraftService(notes domainnote.Repository, links domainnote.PostDraftLinkRepository, posts PostDraftWriter, loc *time.Location) *PostDraftService {
	return &PostDraftService{notes: notes, links: links, posts: posts, loc: loc}
}

// Find 返回手记转出的文章；从未转出时返回 nil。
func (s *PostDraftService) Find(ctx context.Context, noteID string) (*PostDraftDTO, error) {
	id, err := shared.ParseID(noteID)
	if err != nil {
		return nil, domainnote.ErrNotFound
	}
	if _, err := s.notes.FindByID(ctx, id); err != nil {
		return nil, err
	}
	link, err := s.links.FindByNote(ctx, id)
	if err != nil || link == nil {
		return nil, err
	}
	dto := linkDTO(*link)
	return &dto, nil
}

// Convert 已转出过则返回那篇文章；否则以 actorID 为作者新建草稿并记录来源。
func (s *PostDraftService) Convert(ctx context.Context, actorID, noteID string) (ConvertResultDTO, error) {
	id, err := shared.ParseID(noteID)
	if err != nil {
		return ConvertResultDTO{}, domainnote.ErrNotFound
	}
	n, err := s.notes.FindByID(ctx, id)
	if err != nil {
		return ConvertResultDTO{}, err
	}
	if existing, err := s.links.FindByNote(ctx, id); err != nil {
		return ConvertResultDTO{}, err
	} else if existing != nil {
		return ConvertResultDTO{Post: linkDTO(*existing)}, nil
	}

	postID, title, err := s.posts.CreateDraft(ctx, actorID, n.PostDraft(s.loc))
	if err != nil {
		return ConvertResultDTO{}, err
	}
	parsedPost, err := shared.ParseID(postID)
	if err != nil {
		return ConvertResultDTO{}, shared.Internal("文章 ID 无效", err)
	}
	if err := s.links.Link(ctx, id, parsedPost); err != nil {
		// 并发转换时另一请求先记下了关系：丢掉这篇，返回已有的那篇
		_ = s.posts.DiscardDraft(ctx, postID)
		if !errors.Is(err, domainnote.ErrPostDraftLinked) {
			return ConvertResultDTO{}, err
		}
		existing, findErr := s.links.FindByNote(ctx, id)
		if findErr != nil || existing == nil {
			return ConvertResultDTO{}, err
		}
		return ConvertResultDTO{Post: linkDTO(*existing)}, nil
	}
	return ConvertResultDTO{
		Post:    PostDraftDTO{PostID: postID, Title: title, Status: "draft"},
		Created: true,
	}, nil
}

func linkDTO(link domainnote.PostDraftLink) PostDraftDTO {
	return PostDraftDTO{PostID: link.PostID.String(), Title: link.Title, Status: link.Status, Trashed: link.Trashed}
}
