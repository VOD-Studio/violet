// Package diary 提供莫芙日记的 application 层用例与 DTO。
package diary

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"strings"
	"time"

	"violet-api/internal/application/markdown"
	domaindiary "violet-api/internal/domain/diary"
	"violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	domainuser "violet-api/internal/domain/user"
)

// siteLocation 日记默认日期按站点所在上海时区切日。
var siteLocation = time.FixedZone("Asia/Shanghai", 8*60*60)

// UserLookup 批量读取日记作者公开资料。
type UserLookup interface {
	FindByIDs(ctx context.Context, ids []shared.ID) ([]*domainuser.User, error)
}

// AuthorDTO 日记作者公开摘要。
type AuthorDTO struct {
	ID          string `json:"id"`
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	AvatarURL   string `json:"avatar_url"`
	IsBot       bool   `json:"is_bot"`
}

// DiaryDTO 公开日记展示视图。
type DiaryDTO struct {
	ID          string    `json:"id"`
	DiaryDate   string    `json:"diary_date"`
	Title       string    `json:"title"`
	ContentMD   string    `json:"content_md"`
	ContentHTML string    `json:"content_html"`
	Mood        string    `json:"mood"`
	Images      []string  `json:"images"`
	Author      AuthorDTO `json:"author"`
	CreatedAt   string    `json:"created_at"`
	UpdatedAt   string    `json:"updated_at"`
}

// CreateInput 创建一篇莫芙日记的入参。
type CreateInput struct {
	AuthorID  string
	DiaryDate string
	Title     string
	ContentMD string
	Mood      string
	Images    []string
}

// ListQuery 公开日记流查询参数。
type ListQuery struct {
	Cursor string
	Limit  int
	Year   int
	Month  int
	Mood   string
}

// Service 编排莫芙日记的创建、公开浏览与管理员删除。
type Service struct {
	clock     func() time.Time
	repo      domaindiary.Repository
	users     UserLookup
	mediaRefs domainupload.ReferenceSyncer
}

func NewService(repo domaindiary.Repository, users UserLookup) *Service {
	return &Service{clock: time.Now, repo: repo, users: users}
}

// WithMediaRefs 注入权威素材引用同步器，保障日记配图与正文中的本地素材不被孤儿清理误删。
func (s *Service) WithMediaRefs(syncer domainupload.ReferenceSyncer) *Service {
	s.mediaRefs = syncer
	return s
}

// Create 写入一篇新日记；diary_date 留空时默认取站点时区的当日日期。
func (s *Service) Create(ctx context.Context, in CreateInput) (DiaryDTO, error) {
	authorID, err := shared.ParseID(strings.TrimSpace(in.AuthorID))
	if err != nil {
		return DiaryDTO{}, shared.BadRequest("作者身份无效")
	}
	now := s.clock()
	diaryDate := strings.TrimSpace(in.DiaryDate)
	if diaryDate == "" {
		diaryDate = now.In(siteLocation).Format("2006-01-02")
	}
	contentHTML, err := markdown.ToHTML(in.ContentMD)
	if err != nil {
		return DiaryDTO{}, shared.BadRequest("日记正文渲染失败")
	}
	d, err := domaindiary.NewDiary(
		shared.NewID(), authorID,
		diaryDate, in.Title, in.ContentMD, contentHTML, in.Mood, in.Images,
		now,
	)
	if err != nil {
		return DiaryDTO{}, err
	}
	if err := s.repo.Create(ctx, d); err != nil {
		return DiaryDTO{}, err
	}
	if err := s.syncMediaRefs(ctx, d); err != nil {
		_ = s.repo.Delete(ctx, d.ID())
		if s.mediaRefs != nil {
			_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerDiary, d.ID().String(), "日记创建引用同步失败回滚")
		}
		return DiaryDTO{}, err
	}
	authors, _ := s.loadAuthors(ctx, []shared.ID{d.AuthorID()})
	return toDTO(d, authors[d.AuthorID()]), nil
}

// ListPublic 按 (diary_date DESC, created_at DESC, id DESC) 游标分页读取公开日记。
func (s *Service) ListPublic(ctx context.Context, q ListQuery) ([]DiaryDTO, string, error) {
	cursor, err := decodeCursor(q.Cursor)
	if err != nil {
		return nil, "", err
	}
	if q.Year < 0 || (q.Year > 0 && (q.Year < 1970 || q.Year > 2100)) {
		return nil, "", shared.BadRequest("年份筛选无效")
	}
	if q.Month < 0 || q.Month > 12 {
		return nil, "", shared.BadRequest("月份筛选无效")
	}
	if q.Month > 0 && q.Year == 0 {
		return nil, "", shared.BadRequest("按月份筛选时必须同时指定年份")
	}
	limit := normalizeLimit(q.Limit)
	rows, err := s.repo.FindPublicPage(ctx, cursor, domaindiary.ListFilter{
		Year:  q.Year,
		Month: q.Month,
		Mood:  strings.TrimSpace(q.Mood),
	}, limit+1)
	if err != nil {
		return nil, "", err
	}
	hasMore := len(rows) > limit
	if hasMore {
		rows = rows[:limit]
	}
	authorIDs := make([]shared.ID, 0, len(rows))
	for _, row := range rows {
		authorIDs = append(authorIDs, row.AuthorID())
	}
	authors, err := s.loadAuthors(ctx, authorIDs)
	if err != nil {
		return nil, "", err
	}
	items := make([]DiaryDTO, 0, len(rows))
	for _, row := range rows {
		items = append(items, toDTO(row, authors[row.AuthorID()]))
	}
	next := ""
	if hasMore && len(rows) > 0 {
		last := rows[len(rows)-1]
		next = encodeCursor(domaindiary.Cursor{
			DiaryDate: last.DiaryDate(),
			CreatedAt: last.CreatedAt(),
			ID:        last.ID(),
		})
	}
	return items, next, nil
}

// GetPublic 按 ID 读取单篇公开日记。
func (s *Service) GetPublic(ctx context.Context, idStr string) (DiaryDTO, error) {
	id, err := shared.ParseID(strings.TrimSpace(idStr))
	if err != nil {
		return DiaryDTO{}, domaindiary.ErrNotFound
	}
	d, err := s.repo.FindByID(ctx, id)
	if err != nil {
		return DiaryDTO{}, err
	}
	authors, err := s.loadAuthors(ctx, []shared.ID{d.AuthorID()})
	if err != nil {
		return DiaryDTO{}, err
	}
	return toDTO(d, authors[d.AuthorID()]), nil
}

// Delete 管理员删除指定日记，同时释放其素材引用。
func (s *Service) Delete(ctx context.Context, idStr string) error {
	id, err := shared.ParseID(strings.TrimSpace(idStr))
	if err != nil {
		return domaindiary.ErrNotFound
	}
	if err := s.repo.Delete(ctx, id); err != nil {
		return err
	}
	if s.mediaRefs != nil {
		_ = s.mediaRefs.ClearOwner(ctx, domainupload.RefOwnerDiary, id.String(), "莫芙日记删除")
	}
	return nil
}

func (s *Service) syncMediaRefs(ctx context.Context, d *domaindiary.Diary) error {
	if s.mediaRefs == nil || d == nil {
		return nil
	}
	title := d.Title()
	if title == "" {
		title = "莫芙日记 " + d.DiaryDate()
	}
	return s.mediaRefs.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerDiary,
		OwnerID:    d.ID().String(),
		Field:      "content",
		Protection: domainupload.RefProtectionPublished,
		OwnerTitle: title,
		OwnerHref:  "/diary/" + d.ID().String(),
	}, domainupload.ReferenceTarget{
		URLs:  d.Images(),
		Texts: []string{d.ContentMD(), d.ContentHTML()},
	}, "")
}

func (s *Service) loadAuthors(ctx context.Context, ids []shared.ID) (map[shared.ID]AuthorDTO, error) {
	result := make(map[shared.ID]AuthorDTO)
	if s.users == nil || len(ids) == 0 {
		return result, nil
	}
	unique := make([]shared.ID, 0, len(ids))
	seen := make(map[shared.ID]struct{}, len(ids))
	for _, id := range ids {
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		unique = append(unique, id)
	}
	users, err := s.users.FindByIDs(ctx, unique)
	if err != nil {
		return nil, err
	}
	for _, u := range users {
		display := strings.TrimSpace(u.DisplayName().String())
		if display == "" {
			display = u.Username().String()
		}
		result[u.GetID()] = AuthorDTO{
			ID:          u.GetID().String(),
			Username:    u.Username().String(),
			DisplayName: display,
			AvatarURL:   u.AvatarURL(),
			IsBot:       u.IsBot(),
		}
	}
	return result, nil
}

func toDTO(d *domaindiary.Diary, author AuthorDTO) DiaryDTO {
	if author.ID == "" {
		author.ID = d.AuthorID().String()
	}
	images := make([]string, len(d.Images()))
	copy(images, d.Images())
	return DiaryDTO{
		ID:          d.ID().String(),
		DiaryDate:   d.DiaryDate(),
		Title:       d.Title(),
		ContentMD:   d.ContentMD(),
		ContentHTML: d.ContentHTML(),
		Mood:        d.Mood(),
		Images:      images,
		Author:      author,
		CreatedAt:   d.CreatedAt().UTC().Format(time.RFC3339),
		UpdatedAt:   d.UpdatedAt().UTC().Format(time.RFC3339),
	}
}

type cursorPayload struct {
	DiaryDate string `json:"diary_date"`
	CreatedAt string `json:"created_at"`
	ID        string `json:"id"`
}

func encodeCursor(c domaindiary.Cursor) string {
	raw, _ := json.Marshal(cursorPayload{
		DiaryDate: c.DiaryDate,
		CreatedAt: c.CreatedAt.UTC().Format(time.RFC3339Nano),
		ID:        c.ID.String(),
	})
	return base64.RawURLEncoding.EncodeToString(raw)
}

func decodeCursor(encoded string) (*domaindiary.Cursor, error) {
	if encoded == "" {
		return nil, nil
	}
	data, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return nil, shared.BadRequest("日记分页游标无效")
	}
	var payload cursorPayload
	if err := json.Unmarshal(data, &payload); err != nil {
		return nil, shared.BadRequest("日记分页游标无效")
	}
	if !domaindiary.IsValidDate(payload.DiaryDate) {
		return nil, shared.BadRequest("日记分页游标无效")
	}
	createdAt, err := time.Parse(time.RFC3339Nano, payload.CreatedAt)
	if err != nil || createdAt.IsZero() {
		return nil, shared.BadRequest("日记分页游标无效")
	}
	id, err := shared.ParseID(payload.ID)
	if err != nil {
		return nil, shared.BadRequest("日记分页游标无效")
	}
	return &domaindiary.Cursor{
		DiaryDate: payload.DiaryDate,
		CreatedAt: createdAt,
		ID:        id,
	}, nil
}

func normalizeLimit(limit int) int {
	if limit < 1 {
		return 20
	}
	if limit > 50 {
		return 50
	}
	return limit
}
