package post

import (
	"context"
	"errors"
	"net/url"
	"path"
	"strings"
	"unicode/utf8"

	"violet-api/internal/application/markdown"
	"violet-api/internal/domain/permission"
	domain "violet-api/internal/domain/post"
	"violet-api/internal/domain/shared"
	"violet-api/internal/middleware"
)

// MarkdownImportTransaction 将文章、标签、版本及可选的未分卷章节一起提交。
type MarkdownImportTransaction interface {
	domain.PostRepository
	AppendOwnedRootChapter(context.Context, string, *domain.Post) error
}

type MarkdownImportUnitOfWork interface {
	WithinMarkdownImport(context.Context, func(MarkdownImportTransaction) error) error
}

// MarkdownImporter 只接收已解析的一篇本地文稿，不访问其来源或封面 URL。
type MarkdownImporter struct {
	uow          MarkdownImportUnitOfWork
	perm         PostPermissionChecker
	uploadPrefix string
}

func NewMarkdownImporter(uow MarkdownImportUnitOfWork, perm PostPermissionChecker, uploadPrefix string) *MarkdownImporter {
	return &MarkdownImporter{uow: uow, perm: perm, uploadPrefix: strings.TrimRight(uploadPrefix, "/") + "/"}
}

type MarkdownImportInput struct {
	Title        string
	Slug         *string
	Tags         []string
	Series       *string
	CoverImage   *string
	CanonicalURL *string
	ContentMD    string
}

func validImportURL(raw, uploadPrefix string) bool {
	u, err := url.Parse(raw)
	if err != nil || strings.ContainsAny(raw, "\\ \t\r\n") {
		return false
	}
	if u.Scheme == "http" || u.Scheme == "https" {
		return u.Hostname() != "" && u.User == nil
	}
	// 相对地址必须落在站内图片服务；用解码后的路径排除 ../ 及编码绕行。
	return uploadPrefix != "" && uploadPrefix != "/" && u.Scheme == "" && u.Host == "" &&
		strings.HasPrefix(raw, uploadPrefix) && strings.HasPrefix(u.Path, uploadPrefix) &&
		!strings.ContainsAny(u.Path, "\\\x00") && path.Clean(u.Path) == u.Path
}

func (s *MarkdownImporter) Import(ctx context.Context, in MarkdownImportInput) (PostDTO, error) {
	author, err := shared.ParseID(middleware.GetUserID(ctx))
	if err != nil {
		return PostDTO{}, err
	}
	if strings.TrimSpace(in.Title) == "" || utf8.RuneCountInString(in.Title) > 255 {
		return PostDTO{}, shared.BadRequest("title 不能为空且不能超过 255 个字符")
	}
	var slug string
	if in.Slug == nil {
		slug = domain.GenerateSlug(in.Title)
	} else {
		slug = *in.Slug
		if len(slug) > 255 || !domain.IsValidSlug(slug) {
			return PostDTO{}, shared.BadRequest("slug 格式无效：仅接受以单个连字符分隔的小写字母或数字，最长 255 个字符")
		}
		if slug == reservedSeriesSlug {
			return PostDTO{}, shared.BadRequest("slug 是系列目录保留名：" + slug)
		}
	}
	cover := ""
	if in.CoverImage != nil {
		cover = *in.CoverImage
		if !validImportURL(cover, s.uploadPrefix) {
			return PostDTO{}, shared.BadRequest("cover_image 须为 http(s) URL 或站内上传图片路径")
		}
	}
	if in.CanonicalURL != nil && !validImportURL(*in.CanonicalURL, "") {
		return PostDTO{}, shared.BadRequest("canonical_url 须为 http(s) URL")
	}
	if in.Series != nil {
		root := middleware.GetUserIsRoot(ctx)
		if s.perm == nil || !s.perm.HasPermission(middleware.GetUserRole(ctx), root, permission.SeriesUpdate.String()) {
			return PostDTO{}, shared.Forbidden("series：挂章需要 series:update 权限")
		}
	}
	seen := make(map[string]bool, len(in.Tags))
	for _, tag := range in.Tags {
		if strings.TrimSpace(tag) == "" || seen[tag] {
			return PostDTO{}, shared.BadRequest("tags 不能含空名称或重复名称：" + tag)
		}
		seen[tag] = true
	}
	p, err := domain.NewPost(shared.NewID(), author, in.Title, slug)
	if err != nil {
		return PostDTO{}, err
	}
	contentHTML, err := markdown.ToHTML(in.ContentMD)
	if err != nil {
		return PostDTO{}, shared.Internal("无法生成草稿的编辑器正文", err)
	}
	if err := p.UpdateContent(in.Title, in.ContentMD, contentHTML, "", cover); err != nil {
		return PostDTO{}, err
	}
	p.SetTags(in.Tags)
	p.SetCanonicalURL(in.CanonicalURL)
	err = s.uow.WithinMarkdownImport(ctx, func(tx MarkdownImportTransaction) error {
		if in.Slug != nil {
			// 直接由唯一索引裁决，不把显式 slug 改名，也不存在先查再写的窗口。
			if err := tx.Save(ctx, p); err != nil {
				return err
			}
		} else if err := saveWithGeneratedSlug(ctx, tx, p, slug); err != nil {
			return err
		}
		if in.Series != nil {
			if err := tx.AppendOwnedRootChapter(ctx, *in.Series, p); err != nil {
				return err
			}
		}
		return tx.SaveVersion(ctx, domain.NewPostVersion(p, author, "初始版本"))
	})
	if err != nil {
		return PostDTO{}, err
	}
	return toDTO(p), nil
}

func saveWithGeneratedSlug(ctx context.Context, tx MarkdownImportTransaction, p *domain.Post, base string) error {
	for range 99 {
		slug, err := resolveSlugConflict(ctx, tx, base)
		if err != nil {
			return err
		}
		if err := p.UpdateSlug(slug); err != nil {
			return err
		}
		// Save 在保存点内写入；若被并发写入抢占，重新读取已提交的 slug。
		if err := tx.Save(ctx, p); !errors.Is(err, domain.ErrSlugConflict) {
			return err
		}
	}
	return domain.ErrSlugConflict
}
