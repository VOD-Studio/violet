package gorm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"violet-api/internal/domain/post"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// contentLengthColumn 正文的字符数（不是字节数）。
const contentLengthColumn = "LENGTH(content_md)"

var _ post.ReadingRepository = (*PostRepository)(nil)

// PostRepository 文章仓储 GORM 实现
type PostRepository struct {
	db *gorm.DB
}

func NewPostRepository(db *gorm.DB) *PostRepository {
	return &PostRepository{db: db}
}

func postToPO(p *post.Post) model.Post {
	po := model.Post{
		ID: p.ID().UUID(), Title: p.Title(), Slug: p.Slug(),
		ContentMD: p.ContentMD(), ContentHTML: p.ContentHTML(),
		Excerpt: p.Excerpt(), CoverImage: p.CoverImage(),
		Status: p.Status(), AuthorID: p.AuthorID().UUID(),
		ViewCount: p.ViewCount(), IsFeatured: p.IsFeatured(),
		ShowSignature:    p.ShowSignature(),
		AllowComments:    p.AllowComments(),
		AllowAnnotations: p.AllowAnnotations(),
		SEOTitle:         p.SEOTitle(), SEODescription: p.SEODescription(),
		PublishedAt: p.PublishedAt(), ScheduledAt: p.ScheduledAt(), CanonicalURL: p.CanonicalURL(),
	}
	if c := p.CreatedAt(); !c.IsZero() {
		po.CreatedAt = c
		po.UpdatedAt = p.UpdatedAt()
	} else {
		po.CreatedAt = time.Now()
		po.UpdatedAt = po.CreatedAt
	}
	return po
}

func postToDomain(po *model.Post) *post.Post {
	tags := make([]string, len(po.Tags))
	for i := range po.Tags {
		tags[i] = po.Tags[i].Name
	}
	return post.ReconstructPost(
		domainshared.IDFromUUID(po.ID),
		domainshared.IDFromUUID(po.AuthorID),
		po.Title, po.Slug, po.ContentMD, po.ContentHTML,
		po.Excerpt, po.CoverImage, po.Status, po.ViewCount,
		po.IsFeatured, po.ShowSignature, po.AllowComments, po.AllowAnnotations, po.SEOTitle, po.SEODescription,
		po.PublishedAt, po.ScheduledAt, po.CanonicalURL, tags, po.CreatedAt, po.UpdatedAt,
	)
}

func postsToDomain(rows []model.Post) []*post.Post {
	posts := make([]*post.Post, len(rows))
	for i := range rows {
		posts[i] = postToDomain(&rows[i])
	}
	return posts
}

func (r *PostRepository) FindByID(ctx context.Context, id domainshared.ID) (*post.Post, error) {
	return findPostByID(r.db.WithContext(ctx).Unscoped(), id)
}

// FindActiveByID 按 ID 查活跃文章；GORM DeletedAt 自动过滤软删除行（与 FindBySlug 一致）。
func (r *PostRepository) FindActiveByID(ctx context.Context, id domainshared.ID) (*post.Post, error) {
	return findPostByID(r.db.WithContext(ctx), id)
}

func findPostByID(query *gorm.DB, id domainshared.ID) (*post.Post, error) {
	var po model.Post
	if err := query.Preload("Tags").First(&po, "id = ?", id.UUID()).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, post.ErrNotFound
		}
		return nil, domainshared.Internal("查询文章失败", err)
	}
	return postToDomain(&po), nil
}

func (r *PostRepository) FindBySlug(ctx context.Context, slug string) (*post.Post, error) {
	var po model.Post
	if err := r.db.WithContext(ctx).Preload("Tags").First(&po, "slug = ?", slug).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, post.ErrNotFound
		}
		return nil, domainshared.Internal("查询文章失败", err)
	}
	return postToDomain(&po), nil
}

// FindPage 分页列出文章（统一入口；筛选与排序语义见 post.ListFilter）。
//
// 关键词检索用 LOWER(col) LIKE LOWER(?) 而非 ILIKE 关键字：语义与 ILIKE 等价
// （中文无大小写，子串精确命中），且 SQLite 测试库可跑同一 SQL（ILIKE 是
// PostgreSQL 方言）。tags（slug 列表，AND 关系）：每个 tag 要求 posts.id 属于
// 该标签的文章集合，多个条件叠加即「同时关联全部标签」。用子查询而非
// JOIN+HAVING，避免 GROUP BY 与分页 Count/Preload 冲突。
func (r *PostRepository) FindPage(ctx context.Context, filter post.ListFilter, q domainshared.PageQuery) (domainshared.PageResult[*post.Post], error) {
	q = q.Normalize()
	query := r.db.WithContext(ctx).Model(&model.Post{})
	if filter.Status == "trashed" {
		// 回收站视图：切 Unscoped 取软删除行（deleted_at IS NOT NULL）
		query = query.Unscoped().Where("deleted_at IS NOT NULL")
	} else if filter.Status != "" && filter.Status != "all" {
		query = query.Where("status = ?", filter.Status)
	}
	order := postPageOrder(filter.Sort, filter.Order)
	if filter.Status == post.StatusScheduled {
		if filter.Sort == "" || filter.Sort == post.SortManual {
			order = scheduledPostOrder
		}
		if filter.ScheduledFrom != nil {
			query = query.Where("scheduled_at >= ?", post.CeilScheduleTime(*filter.ScheduledFrom))
		}
		if filter.ScheduledBefore != nil {
			query = query.Where("scheduled_at < ?", post.CeilScheduleTime(*filter.ScheduledBefore))
		}
	}
	if filter.AuthorID != nil {
		query = query.Where("author_id = ?", filter.AuthorID.UUID())
	}
	if filter.WithoutSeries {
		query = query.Where("posts.series_id IS NULL")
	} else if filter.SeriesID != nil {
		query = query.Where("posts.series_id = ?", filter.SeriesID.UUID())
	}
	for _, kw := range strings.Fields(filter.Keyword) {
		like := "%" + likeEscaper.Replace(kw) + "%"
		const textMatch = "LOWER(title) LIKE LOWER(?) ESCAPE '\\' OR LOWER(excerpt) LIKE LOWER(?) ESCAPE '\\' OR LOWER(content_md) LIKE LOWER(?) ESCAPE '\\'"
		if filter.MatchSlug {
			query = query.Where("("+textMatch+" OR LOWER(posts.slug) LIKE LOWER(?) ESCAPE '\\')", like, like, like, like)
		} else {
			query = query.Where("("+textMatch+")", like, like, like)
		}
	}
	query = filterPostSource(query, filter.Source)
	query = filterPostTags(query, filter.Tags)
	var pos []model.Post
	findQuery := query.Order(order).Preload("Tags")
	if filter.IncludeContent {
		findQuery = findQuery.Omit("content_html")
	} else {
		findQuery = findQuery.Omit("content_md", "content_html")
	}
	total, err := countAndFind(findQuery, q, &pos, "文章")
	if err != nil {
		return domainshared.PageResult[*post.Post]{}, err
	}
	return domainshared.NewPageResult(q, postsToDomain(pos), total), nil
}

func filterPostSource(query *gorm.DB, source string) *gorm.DB {
	switch source {
	case "original":
		return query.Where("(posts.canonical_url IS NULL OR posts.canonical_url = '')")
	case "repost":
		return query.Where("posts.canonical_url IS NOT NULL AND posts.canonical_url <> ''")
	default:
		return query
	}
}

func filterPostTags(query *gorm.DB, tags []string) *gorm.DB {
	for _, slug := range tags {
		slug = strings.TrimSpace(slug)
		if slug != "" {
			query = query.Where(
				"posts.id IN (SELECT post_id FROM post_tags JOIN tags ON tags.id = post_tags.tag_id WHERE tags.slug = ?)",
				slug,
			)
		}
	}
	return query
}

func publishedPostsQuery(db *gorm.DB, filter post.BrowseFilter) *gorm.DB {
	query := db.Model(&model.Post{}).Where("posts.status = ?", post.StatusPublished)
	query = filterPostSource(query, filter.Source)
	if filter.Tag != "" {
		query = filterPostTags(query, []string{filter.Tag})
	}
	return query
}

func (r *PostRepository) FindPublishedTagCounts(ctx context.Context, source string) ([]post.TagCount, error) {
	counts := make([]post.TagCount, 0)
	err := publishedPostsQuery(r.db.WithContext(ctx), post.BrowseFilter{Source: source}).
		Joins("JOIN post_tags ON post_tags.post_id = posts.id").
		Joins("JOIN tags ON tags.id = post_tags.tag_id").
		Select("tags.slug, tags.name, COUNT(DISTINCT posts.id) AS count").
		Group("tags.slug, tags.name").
		Order("count DESC, tags.slug ASC").
		Scan(&counts).Error
	if err != nil {
		return nil, domainshared.Internal("查询公开文章标签失败", err)
	}
	return counts, nil
}

const scheduledPostOrder = "scheduled_at ASC, id ASC"

// postPageOrder 列表排序子句（唯一列 id tiebreaker 防 offset 翻页漂移）。
func postPageOrder(sortKey, order string) string {
	dir := "DESC"
	tie := "id DESC"
	if strings.EqualFold(order, "asc") {
		dir = "ASC"
		tie = "id ASC"
	}
	switch sortKey {
	case post.SortPublished, post.SortManual:
		return "is_featured DESC, sort_order ASC, published_at DESC, id DESC"
	case post.SortLatest:
		return "published_at DESC, id DESC"
	case post.SortUpdated:
		return "updated_at " + dir + ", " + tie
	case post.SortViews:
		return "view_count " + dir + ", " + tie
	case post.SortComments:
		return "(SELECT COUNT(*) FROM comments c WHERE c.post_id = posts.id AND c.status = 'approved') " + dir + ", " + tie
	default:
		return "created_at DESC, id DESC"
	}
}

// likeEscaper 转义 LIKE 模式中的特殊字符，配合 ESCAPE '\' 使用。
var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

func (r *PostRepository) ExistsBySlug(ctx context.Context, slug string) (bool, error) {
	var count int64
	if err := r.db.WithContext(ctx).Model(&model.Post{}).Where("slug = ?", slug).Count(&count).Error; err != nil {
		return false, domainshared.Internal("查询 slug 存在性失败", err)
	}
	return count > 0, nil
}

// Save 保存文章并同步标签关联。
// 用 db.Transaction 包裹全文 + 标签关联，保证原子性；通过 Association API
// 操作 many2many 关系（替代原先手写 Begin/Commit + 裸 SQL 的脆弱实现）。
func (r *PostRepository) Save(ctx context.Context, p *post.Post) error {
	po := postToPO(p)
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// 章节归属与排序由各自用例维护；浏览次数由独立的原子加法维护。
		write := tx.Omit("series_id", "series_section_id", "chapter_order", "sort_order", "view_count", "deleted_at", "Tags")
		var result *gorm.DB
		if p.CreatedAt().IsZero() {
			result = write.Create(&po)
		} else {
			// 不用 GORM Save：它在 UPDATE 未命中时 upsert，会让删除的文章复活。
			result = write.Model(&po).Where("updated_at = ?", p.UpdatedAt()).Select("*").Updates(&po)
		}
		if err := result.Error; err != nil {
			var conflict *pgconn.PgError
			if errors.As(err, &conflict) && conflict.Code == "23505" && conflict.ConstraintName == "idx_posts_slug_active" {
				return post.ErrSlugConflict
			}
			return domainshared.Internal("保存文章失败", err)
		}
		if result.RowsAffected == 0 {
			return domainshared.Conflict("文章已更改或删除，请刷新后重试")
		}
		// 同步标签关联：按 name 查 tag → 替换关联
		tagNames := p.Tags()
		if len(tagNames) == 0 {
			return tx.Model(&po).Association("Tags").Clear()
		}
		var tags []model.Tag
		// 在替换关联完成前不允许并发删除或改名，避免关联 API 重新插入刚删除的标签。
		if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).Where("name IN ?", tagNames).Find(&tags).Error; err != nil {
			return domainshared.Internal("查询标签失败", err)
		}
		// 校验：所有请求的标签必须存在，避免静默丢弃未知标签
		if len(tags) != len(tagNames) {
			found := make(map[string]bool, len(tags))
			for _, t := range tags {
				found[t.Name] = true
			}
			missing := make([]string, 0)
			for _, n := range tagNames {
				if !found[n] {
					missing = append(missing, n)
				}
			}
			return domainshared.BadRequest(fmt.Sprintf("标签不存在: %s", strings.Join(missing, ", ")))
		}
		return tx.Model(&po).Association("Tags").Replace(&tags)
	})
	if err == nil {
		p.MarkPersisted(po.CreatedAt, po.UpdatedAt)
	}
	return err
}

func (r *PostRepository) Delete(ctx context.Context, id domainshared.ID) error {
	// 同一条更新取消排期并移入回收站；恢复时不能重启旧计划。
	result := r.db.WithContext(ctx).Model(&model.Post{}).Where("id = ?", id.UUID()).Updates(map[string]any{
		"deleted_at":   time.Now(),
		"scheduled_at": nil,
		"status":       gorm.Expr("CASE WHEN status = ? THEN ? ELSE status END", post.StatusScheduled, post.StatusDraft),
	})
	if result.Error != nil {
		return domainshared.Internal("删除文章失败", result.Error)
	}
	if result.RowsAffected == 0 {
		return post.ErrNotFound
	}
	return nil
}

func (r *PostRepository) Restore(ctx context.Context, id domainshared.ID) error {
	result := r.db.WithContext(ctx).Unscoped().Model(&model.Post{}).Where("id = ?", id.UUID()).Update("deleted_at", nil)
	if result.Error != nil {
		return domainshared.Internal("恢复文章失败", result.Error)
	}
	if result.RowsAffected == 0 {
		return post.ErrNotFound
	}
	return nil
}

func (r *PostRepository) HardDelete(ctx context.Context, id domainshared.ID) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		uuid := id.UUID()
		// 编辑事务先锁文章再写版本与标签；彻底删除须以相同顺序锁父行。
		var row model.Post
		err := tx.Unscoped().Select("id").Clauses(clause.Locking{Strength: "UPDATE"}).Take(&row, "id = ?", uuid).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return post.ErrNotFound
		}
		if err != nil {
			return domainshared.Internal("锁定待删除文章失败", err)
		}

		// 1. Delete comment reactions for comments belonging to this post
		if err := tx.Unscoped().Where("comment_id IN (SELECT id FROM comments WHERE post_id = ?)", uuid).Delete(&model.CommentReaction{}).Error; err != nil {
			return domainshared.Internal("删除评论反应失败", err)
		}

		// 2. Delete comments
		if err := tx.Unscoped().Where("post_id = ?", uuid).Delete(&model.Comment{}).Error; err != nil {
			return domainshared.Internal("删除评论失败", err)
		}

		// 3. Delete post versions
		if err := tx.Unscoped().Where("post_id = ?", uuid).Delete(&model.PostVersion{}).Error; err != nil {
			return domainshared.Internal("删除历史版本失败", err)
		}

		// 4. Delete post views
		if err := tx.Unscoped().Where("post_id = ?", uuid).Delete(&model.PostView{}).Error; err != nil {
			return domainshared.Internal("删除浏览记录失败", err)
		}

		// 5. Delete post_tags mappings
		if err := tx.Exec("DELETE FROM post_tags WHERE post_id = ?", uuid).Error; err != nil {
			return domainshared.Internal("删除标签关联失败", err)
		}

		// 6. Delete post itself
		result := tx.Unscoped().Where("id = ?", uuid).Delete(&model.Post{})
		if result.Error != nil {
			return domainshared.Internal("彻底删除文章失败", result.Error)
		}
		if result.RowsAffected == 0 {
			return post.ErrNotFound
		}

		return nil
	})
}

// IncrementViewAtomic 原子地浏览量+1 并记录浏览事件，保证两者在同一事务内提交。
// 在 DB 内用 UPDATE ... SET view_count = view_count + 1（避免读-改-写竞态），
// 同时写入 post_views 事件行。修复原先 Save 与 RecordView 分离导致计数与事件可能不一致。
func (r *PostRepository) IncrementViewAtomic(ctx context.Context, postID domainshared.ID, ipAddress, userAgent string) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// 浏览量原子自增（DB 内 +1，避免并发覆盖）
		if err := tx.Model(&model.Post{}).
			Where("id = ?", postID.UUID()).
			UpdateColumn("view_count", gorm.Expr("view_count + 1")).Error; err != nil {
			return domainshared.Internal("更新浏览量失败", err)
		}
		// 浏览事件行
		pv := model.PostView{
			PostID: postID.UUID(), IPAddress: ipAddress, UserAgent: userAgent,
		}
		if err := tx.Create(&pv).Error; err != nil {
			return domainshared.Internal("记录浏览事件失败", err)
		}
		return nil
	})
}

// FindArchiveMonths 返回含已发布文章的月份与篇数（倒序），没有发布时间的不计。
// 年月按 UTC 算，与页面分组一致，不受数据库会话时区影响。
func (r *PostRepository) FindArchiveMonths(ctx context.Context, filter post.BrowseFilter) ([]post.ArchiveMonth, error) {
	const (
		year  = "EXTRACT(YEAR FROM published_at AT TIME ZONE 'UTC')"
		month = "EXTRACT(MONTH FROM published_at AT TIME ZONE 'UTC')"
	)
	months := make([]post.ArchiveMonth, 0)
	err := publishedPostsQuery(r.db.WithContext(ctx), filter).
		Where("published_at IS NOT NULL").
		Select(year + " AS year, " + month + " AS month, COUNT(*) AS count").
		Group(year + ", " + month).
		Order("year DESC, month DESC").
		Scan(&months).Error
	if err != nil {
		return nil, domainshared.Internal("归档月份查询失败", err)
	}
	return months, nil
}

// FindPublishedByYear 返回指定年份（UTC）的全部已发布文章（按 published_at 倒序）。
// Preload Tags 以便归档项携带标签名。
func (r *PostRepository) FindPublishedByYear(ctx context.Context, year int, filter post.BrowseFilter) ([]*post.Post, error) {
	var pos []model.Post
	from := time.Date(year, time.January, 1, 0, 0, 0, 0, time.UTC)
	err := publishedPostsQuery(r.db.WithContext(ctx), filter).
		Omit("content_md", "content_html").
		Preload("Tags").
		Where("published_at >= ? AND published_at < ?", from, from.AddDate(1, 0, 0)).
		Order("published_at DESC, id DESC").
		Find(&pos).Error
	if err != nil {
		return nil, domainshared.Internal("按年查询归档文章失败", err)
	}
	return postsToDomain(pos), nil
}

func postVersionToPO(v *post.PostVersion) model.PostVersion {
	tagsBytes, _ := json.Marshal(v.Tags())
	return model.PostVersion{
		ID:          v.ID().UUID(),
		PostID:      v.PostID().UUID(),
		Title:       v.Title(),
		ContentMD:   v.ContentMD(),
		ContentHTML: v.ContentHTML(),
		Excerpt:     v.Excerpt(),
		CoverImage:  v.CoverImage(),
		Tags:        string(tagsBytes),
		EditorID:    v.EditorID().UUID(),
		Summary:     v.Summary(),
		CreatedAt:   v.CreatedAt(),
	}
}

func postVersionToDomain(po model.PostVersion) (*post.PostVersion, error) {
	var tags []string
	if po.Tags != "" {
		_ = json.Unmarshal([]byte(po.Tags), &tags)
	}
	return post.ReconstructPostVersion(
		domainshared.MustParseID(po.ID.String()),
		domainshared.MustParseID(po.PostID.String()),
		po.Title, po.ContentMD, po.ContentHTML,
		po.Excerpt, po.CoverImage, tags,
		domainshared.MustParseID(po.EditorID.String()),
		po.Summary, po.CreatedAt,
	), nil
}

func (r *PostRepository) SaveVersion(ctx context.Context, version *post.PostVersion) error {
	po := postVersionToPO(version)
	if err := r.db.WithContext(ctx).Create(&po).Error; err != nil {
		return domainshared.Internal("保存版本快照失败", err)
	}
	return nil
}

func (r *PostRepository) FindVersionsByPostID(ctx context.Context, postID domainshared.ID) ([]*post.PostVersion, error) {
	var pos []model.PostVersion
	if err := r.db.WithContext(ctx).Omit("content_md", "content_html").Where("post_id = ?", postID.UUID()).Order("created_at DESC").Find(&pos).Error; err != nil {
		return nil, domainshared.Internal("查询版本列表失败", err)
	}
	result := make([]*post.PostVersion, 0, len(pos))
	for _, po := range pos {
		p, _ := postVersionToDomain(po)
		result = append(result, p)
	}
	return result, nil
}

func (r *PostRepository) FindVersionsAfter(
	ctx context.Context,
	postID domainshared.ID,
	after time.Time,
) ([]*post.PostVersion, error) {
	var pos []model.PostVersion
	err := r.db.WithContext(ctx).
		Omit("content_md", "content_html").
		Where("post_id = ? AND created_at > ?", postID.UUID(), after).
		Order("created_at DESC").
		Find(&pos).Error
	if err != nil {
		return nil, domainshared.Internal("查询发布后版本失败", err)
	}
	result := make([]*post.PostVersion, 0, len(pos))
	for _, po := range pos {
		v, _ := postVersionToDomain(po)
		result = append(result, v)
	}
	return result, nil
}

func (r *PostRepository) GetVersionByID(ctx context.Context, versionID domainshared.ID) (*post.PostVersion, error) {
	var po model.PostVersion
	if err := r.db.WithContext(ctx).First(&po, "id = ?", versionID.UUID()).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, post.ErrNotFound // Using ErrNotFound from post pkg
		}
		return nil, domainshared.Internal("查询版本快照失败", err)
	}
	return postVersionToDomain(po)
}

// FindCollaboratorIDsByPostID 返回该文章的协同者 ID（按首次编辑时间升序、去重、排除 owner）。
// 协同者 = 在 post_versions.editor_id 出现过且不等于 posts.author_id 的用户。
// 用 GROUP BY editor_id + ORDER BY MIN(created_at) 保证去重且按首次参与时间排序。
func (r *PostRepository) FindCollaboratorIDsByPostID(ctx context.Context, postID domainshared.ID) ([]domainshared.ID, error) {
	var ids []string
	err := r.db.WithContext(ctx).
		Table("post_versions").
		Select("post_versions.editor_id").
		Joins("JOIN posts ON posts.id = post_versions.post_id").
		Where("post_versions.post_id = ? AND post_versions.editor_id <> posts.author_id", postID.UUID()).
		Group("post_versions.editor_id").
		Order("MIN(post_versions.created_at) ASC").
		Pluck("post_versions.editor_id", &ids).Error
	if err != nil {
		return nil, domainshared.Internal("查询协同者 ID 失败", err)
	}
	result := make([]domainshared.ID, 0, len(ids))
	for _, id := range ids {
		result = append(result, domainshared.MustParseID(id))
	}
	return result, nil
}

// FindCollaboratorIDsByPostIDs 批量返回多篇文章的协同者 ID。
// 返回 map[postID][]collaboratorID，每个 post 内的 ID 按首次编辑时间升序、去重、排除 owner。
func (r *PostRepository) FindCollaboratorIDsByPostIDs(ctx context.Context, postIDs []domainshared.ID) (map[string][]domainshared.ID, error) {
	if len(postIDs) == 0 {
		return map[string][]domainshared.ID{}, nil
	}
	uuids := make([]string, 0, len(postIDs))
	for _, id := range postIDs {
		uuids = append(uuids, id.UUID().String())
	}

	type row struct {
		PostID   string `gorm:"column:post_id"`
		EditorID string `gorm:"column:editor_id"`
	}
	var rows []row
	err := r.db.WithContext(ctx).
		Table("post_versions").
		Select("post_versions.post_id, post_versions.editor_id").
		Joins("JOIN posts ON posts.id = post_versions.post_id").
		Where("post_versions.post_id IN ? AND post_versions.editor_id <> posts.author_id", uuids).
		Group("post_versions.post_id, post_versions.editor_id").
		Order("post_versions.post_id, MIN(post_versions.created_at) ASC").
		Scan(&rows).Error
	if err != nil {
		return nil, domainshared.Internal("批量查询协同者 ID 失败", err)
	}

	result := make(map[string][]domainshared.ID, len(postIDs))
	for _, r := range rows {
		result[r.PostID] = append(result[r.PostID], domainshared.MustParseID(r.EditorID))
	}
	return result, nil
}

// CountByStatus 按文章状态汇总后台文章数量（回收站单独统计软删除行）。
func (r *PostRepository) CountByStatus(ctx context.Context) (post.StatusCounts, error) {
	var rows []struct {
		Status  string `gorm:"column:status"`
		Trashed bool   `gorm:"column:trashed"`
		Count   int64  `gorm:"column:cnt"`
	}
	err := r.db.WithContext(ctx).
		Unscoped().
		Model(&model.Post{}).
		Select("status, (deleted_at IS NOT NULL) AS trashed, COUNT(*) AS cnt").
		Group("status, (deleted_at IS NOT NULL)").
		Scan(&rows).Error
	if err != nil {
		return post.StatusCounts{}, domainshared.Internal("统计文章状态数量失败", err)
	}
	var counts post.StatusCounts
	for _, row := range rows {
		if row.Trashed {
			counts.Trashed += row.Count
			continue
		}
		counts.All += row.Count
		switch row.Status {
		case post.StatusPublished:
			counts.Published += row.Count
		case post.StatusDraft:
			counts.Draft += row.Count
		case post.StatusScheduled:
			counts.Scheduled += row.Count
		case post.StatusArchived:
			counts.Archived += row.Count
		}
	}
	return counts, nil
}

// FindContentLengths 批量取正文字数，不把正文读出数据库。
func (r *PostRepository) FindContentLengths(ctx context.Context, postIDs []domainshared.ID) (map[string]int, error) {
	result := make(map[string]int, len(postIDs))
	if len(postIDs) == 0 {
		return result, nil
	}
	uuids := make([]uuid.UUID, 0, len(postIDs))
	for _, id := range postIDs {
		uuids = append(uuids, id.UUID())
	}
	var rows []struct {
		ID     string `gorm:"column:id"`
		Length int    `gorm:"column:length"`
	}
	err := r.db.WithContext(ctx).
		Table("posts").
		Select("id, "+contentLengthColumn+" AS length").
		Where("id IN ?", uuids).
		Scan(&rows).Error
	if err != nil {
		return nil, domainshared.Internal("批量统计文章字数失败", err)
	}
	for _, row := range rows {
		result[row.ID] = row.Length
	}
	return result, nil
}

// FindCommentCountsByPostIDs 批量统计多篇文章的已通过评论数（含自由评论与批注）。
func (r *PostRepository) FindCommentCountsByPostIDs(ctx context.Context, postIDs []domainshared.ID) (map[string]int64, error) {
	result := make(map[string]int64, len(postIDs))
	if len(postIDs) == 0 {
		return result, nil
	}
	uuids := make([]uuid.UUID, 0, len(postIDs))
	for _, id := range postIDs {
		uuids = append(uuids, id.UUID())
	}
	var rows []struct {
		PostID string `gorm:"column:post_id"`
		Count  int64  `gorm:"column:cnt"`
	}
	err := r.db.WithContext(ctx).
		Table("comments").
		Select("post_id, COUNT(*) AS cnt").
		Where("post_id IN ? AND status = ?", uuids, "approved").
		Group("post_id").
		Scan(&rows).Error
	if err != nil {
		return nil, domainshared.Internal("批量统计文章评论数失败", err)
	}
	for _, row := range rows {
		result[row.PostID] = row.Count
	}
	return result, nil
}

// FindSeriesByPostIDs 批量返回多篇文章所属系列及全书连续章序（与 series.OrderedChapters 同口径）。
func (r *PostRepository) FindSeriesByPostIDs(ctx context.Context, postIDs []domainshared.ID) (map[string]post.PostSeriesMeta, error) {
	result := make(map[string]post.PostSeriesMeta, len(postIDs))
	if len(postIDs) == 0 {
		return result, nil
	}
	uuids := make([]uuid.UUID, 0, len(postIDs))
	for _, id := range postIDs {
		uuids = append(uuids, id.UUID())
	}
	var postSeriesRows []struct {
		ID       uuid.UUID  `gorm:"column:id"`
		SeriesID *uuid.UUID `gorm:"column:series_id"`
	}
	// Unscoped 保留回收站文章的所属系列展示（其章序在下方仅按未删除章节计算，不在册则为 0）。
	if err := r.db.WithContext(ctx).Unscoped().
		Model(&model.Post{}).
		Select("id, series_id").
		Where("id IN ? AND series_id IS NOT NULL", uuids).
		Find(&postSeriesRows).Error; err != nil {
		return nil, domainshared.Internal("查询文章所属系列失败", err)
	}
	if len(postSeriesRows) == 0 {
		return result, nil
	}

	seriesSet := make(map[uuid.UUID]struct{}, len(postSeriesRows))
	seriesUUIDs := make([]uuid.UUID, 0, len(postSeriesRows))
	for _, row := range postSeriesRows {
		if row.SeriesID == nil {
			continue
		}
		if _, seen := seriesSet[*row.SeriesID]; !seen {
			seriesSet[*row.SeriesID] = struct{}{}
			seriesUUIDs = append(seriesUUIDs, *row.SeriesID)
		}
	}

	var seriesList []struct {
		ID    uuid.UUID `gorm:"column:id"`
		Slug  string    `gorm:"column:slug"`
		Title string    `gorm:"column:title"`
	}
	if err := r.db.WithContext(ctx).
		Model(&model.Series{}).
		Select("id, slug, title").
		Where("id IN ?", seriesUUIDs).
		Find(&seriesList).Error; err != nil {
		return nil, domainshared.Internal("批量查询系列信息失败", err)
	}
	seriesByID := make(map[uuid.UUID]struct{ Slug, Title string }, len(seriesList))
	for _, s := range seriesList {
		seriesByID[s.ID] = struct{ Slug, Title string }{Slug: s.Slug, Title: s.Title}
	}

	var sectionRows []struct {
		ID        uuid.UUID `gorm:"column:id"`
		SeriesID  uuid.UUID `gorm:"column:series_id"`
		SortOrder int       `gorm:"column:sort_order"`
	}
	if err := r.db.WithContext(ctx).
		Model(&model.SeriesSection{}).
		Select("id, series_id, sort_order").
		Where("series_id IN ?", seriesUUIDs).
		Order("sort_order ASC").
		Find(&sectionRows).Error; err != nil {
		return nil, domainshared.Internal("批量查询系列卷序失败", err)
	}
	sectionOrder := make(map[uuid.UUID]int, len(sectionRows))
	for _, sec := range sectionRows {
		sectionOrder[sec.ID] = sec.SortOrder
	}

	var chapterRows []struct {
		ID              uuid.UUID  `gorm:"column:id"`
		SeriesID        uuid.UUID  `gorm:"column:series_id"`
		SeriesSectionID *uuid.UUID `gorm:"column:series_section_id"`
		ChapterOrder    *int       `gorm:"column:chapter_order"`
	}
	if err := r.db.WithContext(ctx).
		Model(&model.Post{}).
		Select("id, series_id, series_section_id, chapter_order").
		Where("series_id IN ?", seriesUUIDs).
		Find(&chapterRows).Error; err != nil {
		return nil, domainshared.Internal("批量查询系列章节失败", err)
	}

	bySeries := make(map[uuid.UUID][]struct {
		id       uuid.UUID
		secOrder int
		hasSec   bool
		chOrder  int
	}, len(seriesUUIDs))
	for _, ch := range chapterRows {
		order := 0
		if ch.ChapterOrder != nil {
			order = *ch.ChapterOrder
		}
		item := struct {
			id       uuid.UUID
			secOrder int
			hasSec   bool
			chOrder  int
		}{id: ch.ID, chOrder: order}
		if ch.SeriesSectionID != nil {
			so, ok := sectionOrder[*ch.SeriesSectionID]
			if !ok {
				continue
			}
			item.hasSec = true
			item.secOrder = so
		}
		bySeries[ch.SeriesID] = append(bySeries[ch.SeriesID], item)
	}

	chapterNos := make(map[uuid.UUID]int, len(chapterRows))
	for _, list := range bySeries {
		sort.SliceStable(list, func(i, j int) bool {
			if list[i].hasSec != list[j].hasSec {
				return !list[i].hasSec
			}
			if list[i].secOrder != list[j].secOrder {
				return list[i].secOrder < list[j].secOrder
			}
			return list[i].chOrder < list[j].chOrder
		})
		for idx, item := range list {
			chapterNos[item.id] = idx + 1
		}
	}

	for _, row := range postSeriesRows {
		if row.SeriesID == nil {
			continue
		}
		info, ok := seriesByID[*row.SeriesID]
		if !ok {
			continue
		}
		result[row.ID.String()] = post.PostSeriesMeta{
			ID:        domainshared.IDFromUUID(*row.SeriesID),
			Slug:      info.Slug,
			Title:     info.Title,
			ChapterNo: chapterNos[row.ID],
		}
	}
	return result, nil
}

var (
	_ post.PostRepository      = (*PostRepository)(nil)
	_ post.AdminReadRepository = (*PostRepository)(nil)
)
