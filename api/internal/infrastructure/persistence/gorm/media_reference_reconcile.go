package gorm

import (
	"context"
	"encoding/json"
	"fmt"
	"path"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/domain/upload"
	domainuser "violet-api/internal/domain/user"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

type scannedRefKey struct {
	FileID    uuid.UUID
	OwnerType string
	OwnerID   string
	Field     string
}

type scannedRefEntry struct {
	FileID     uuid.UUID
	OwnerType  string
	OwnerID    string
	Field      string
	Protection string
	OwnerTitle string
	OwnerHref  string
}

type scannedUnresolvedEntry struct {
	OwnerType       string
	OwnerID         string
	Field           string
	OwnerTitle      string
	OwnerHref       string
	RawURL          string
	CandidateFileID *uuid.UUID
	Reason          string
}

type fileLookupIndex struct {
	byID       map[uuid.UUID]model.File
	byURL      map[string]uuid.UUID
	byBaseName map[string][]uuid.UUID
	allIDs     []uuid.UUID
}

func buildFileLookupIndex(files []model.File) *fileLookupIndex {
	idx := &fileLookupIndex{
		byID:       make(map[uuid.UUID]model.File, len(files)),
		byURL:      make(map[string]uuid.UUID, len(files)*2),
		byBaseName: make(map[string][]uuid.UUID, len(files)),
		allIDs:     make([]uuid.UUID, 0, len(files)),
	}
	addBaseName := func(raw string, id uuid.UUID) {
		base := strings.ToLower(path.Base(raw))
		if base == "" || base == "." || base == "/" {
			return
		}
		ids := idx.byBaseName[base]
		if len(ids) >= 2 {
			return
		}
		if len(ids) == 1 && ids[0] == id {
			return
		}
		idx.byBaseName[base] = append(ids, id)
	}
	for _, f := range files {
		idx.byID[f.ID] = f
		idx.allIDs = append(idx.allIDs, f.ID)
		if f.URL != "" {
			idx.byURL[f.URL] = f.ID
			addBaseName(f.URL, f.ID)
		}
		if f.Thumbnail != "" {
			idx.byURL[f.Thumbnail] = f.ID
		}
		if f.OriginalName != "" {
			addBaseName(f.OriginalName, f.ID)
		}
	}
	return idx
}

func (idx *fileLookupIndex) matchCandidateBySuffix(suffix string) *uuid.UUID {
	if id, ok := idx.byURL[suffix]; ok {
		copyID := id
		return &copyID
	}
	base := strings.ToLower(path.Base(suffix))
	if ids := idx.byBaseName[base]; len(ids) == 1 {
		copyID := ids[0]
		return &copyID
	}
	return nil
}

type reconcileCollector struct {
	prefix     string
	index      *fileLookupIndex
	refs       map[scannedRefKey]scannedRefEntry
	unresolved []scannedUnresolvedEntry
}

func newReconcileCollector(prefix string, idx *fileLookupIndex) *reconcileCollector {
	return &reconcileCollector{
		prefix: upload.CanonicalUploadPrefix(prefix),
		index:  idx,
		refs:   make(map[scannedRefKey]scannedRefEntry),
	}
}

func (c *reconcileCollector) addFileID(fileID uuid.UUID, src upload.ReferenceSource) {
	if _, exists := c.index.byID[fileID]; !exists {
		return
	}
	key := scannedRefKey{
		FileID:    fileID,
		OwnerType: src.OwnerType,
		OwnerID:   src.OwnerID,
		Field:     src.Field,
	}
	c.refs[key] = scannedRefEntry{
		FileID:     fileID,
		OwnerType:  src.OwnerType,
		OwnerID:    src.OwnerID,
		Field:      src.Field,
		Protection: normalizeProtection(src.Protection),
		OwnerTitle: truncateString(src.OwnerTitle, 255),
		OwnerHref:  truncateString(src.OwnerHref, 255),
	}
}

func (c *reconcileCollector) addFromURLsAndTexts(src upload.ReferenceSource, directURLs, texts []string) {
	norm := upload.ExtractAndNormalizeURLs(c.prefix, directURLs, texts)
	for _, p := range norm.ManagedPaths {
		if fid, ok := c.index.byURL[p]; ok {
			c.addFileID(fid, src)
			continue
		}
		// 本地受管前缀但未命中任何 files 行 → 记录为未知路径，防止误判
		c.unresolved = append(c.unresolved, scannedUnresolvedEntry{
			OwnerType:       src.OwnerType,
			OwnerID:         src.OwnerID,
			Field:           src.Field,
			OwnerTitle:      truncateString(src.OwnerTitle, 255),
			OwnerHref:       truncateString(src.OwnerHref, 255),
			RawURL:          p,
			CandidateFileID: c.index.matchCandidateBySuffix(p),
			Reason:          "本地路径未匹配到已登记素材记录（可能已被替换或丢失）",
		})
	}
	for _, u := range norm.UnresolvedURLs {
		c.unresolved = append(c.unresolved, scannedUnresolvedEntry{
			OwnerType:       src.OwnerType,
			OwnerID:         src.OwnerID,
			Field:           src.Field,
			OwnerTitle:      truncateString(src.OwnerTitle, 255),
			OwnerHref:       truncateString(src.OwnerHref, 255),
			RawURL:          u.RawURL,
			CandidateFileID: c.index.matchCandidateBySuffix(u.SuffixPath),
			Reason:          u.Reason,
		})
	}
}

type sourceScanner struct {
	name       string
	ownerTypes []string
	scan       func(ctx context.Context, db *gorm.DB, col *reconcileCollector) error
}

// ReconcileAll 扫描全站全部已登记来源表，幂等回填 media_references 与 files.ref_count。
//
// 重复执行绝不重复累计引用；只要有任一来源核对失败，audit 标为 partial 且不刷新 ref_verified_at，
// 保证未完成核对时不会把零引用素材误标为安全可清理。
func (r *MediaReferenceRepository) ReconcileAll(ctx context.Context) (*upload.ReferenceAudit, error) {
	startedAt := dbNow(r.db.WithContext(ctx))
	var startSnapshot string
	_ = r.db.WithContext(ctx).Raw("SELECT pg_current_snapshot()::text").Scan(&startSnapshot).Error
	auditID := domainshared.NewID().UUID()
	auditPO := model.MediaReferenceAudit{
		ID:             auditID,
		Status:         upload.AuditStatusRunning,
		StartedAt:      startedAt,
		CheckedSources: marshalJSONSlice([]string{}),
		FailedSources:  marshalJSONSlice([]upload.FailedReferenceSource{}),
	}
	if err := r.db.WithContext(ctx).Create(&auditPO).Error; err != nil {
		return nil, domainshared.Internal("创建素材引用核对记录失败", err)
	}

	// 加载所有未软删素材建索引
	var allFiles []model.File
	if err := r.db.WithContext(ctx).
		Where("deleted_at IS NULL AND status IN ?", []string{upload.StatusReady, upload.StatusDeleting}).
		Find(&allFiles).Error; err != nil {
		return r.failAudit(ctx, &auditPO, fmt.Sprintf("读取素材表失败: %v", err))
	}
	idx := buildFileLookupIndex(allFiles)
	col := newReconcileCollector(r.uploadPrefix, idx)

	scanners := allSourceScanners()
	checkedSources := make([]string, 0, len(scanners))
	checkedOwnerTypes := make([]string, 0, len(scanners)+2)
	failedSources := make([]upload.FailedReferenceSource, 0)

	for _, sc := range scanners {
		if err := sc.scan(ctx, r.db, col); err != nil {
			failedSources = append(failedSources, upload.FailedReferenceSource{
				Source: sc.name,
				Error:  err.Error(),
			})
			continue
		}
		checkedSources = append(checkedSources, sc.name)
		checkedOwnerTypes = append(checkedOwnerTypes, sc.ownerTypes...)
	}

	status := upload.AuditStatusCompleted
	if len(failedSources) > 0 {
		status = upload.AuditStatusPartial
	}
	if r.reconcileBeforeApply != nil {
		r.reconcileBeforeApply()
	}

	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		completedAt := dbNow(tx)

		// 读取事务内最新的未软删素材列表，避免覆盖扫描期间发生的软删/新增素材状态
		var currentFiles []model.File
		if err := tx.
			Where("deleted_at IS NULL AND status IN ?", []string{upload.StatusReady, upload.StatusDeleting}).
			Find(&currentFiles).Error; err != nil {
			return domainshared.Internal("读取最新素材表失败", err)
		}
		liveReadyFiles := make(map[uuid.UUID]struct{}, len(currentFiles))
		for _, f := range currentFiles {
			if f.Status == upload.StatusReady && f.DeletedAt == nil {
				liveReadyFiles[f.ID] = struct{}{}
			}
		}

		// 1. 仅针对核对成功的 owner_type 做幂等对账（插入/更新新集合，删除过时项）
		//    并发写入保护：凡在核对开始快照中尚不可见（进行中事务或后起事务）或 updated_at >= startedAt 的引用，
		//    其所属实体均视为并发变更实体，绝不被旧快照覆盖或误删。
		if len(checkedOwnerTypes) > 0 {
			type existingRefRow struct {
				model.MediaReference
				VisibleAtStart bool `gorm:"column:visible_at_start"`
			}
			var existing []existingRefRow
			query := tx.Table("media_references").Where("owner_type IN ?", checkedOwnerTypes)
			if startSnapshot != "" {
				query = query.Select("media_references.*, pg_visible_in_snapshot(xmin::text::xid8, ?::pg_snapshot) AS visible_at_start", startSnapshot)
			} else {
				query = query.Select("media_references.*, TRUE AS visible_at_start")
			}
			if err := query.Find(&existing).Error; err != nil {
				return domainshared.Internal("读取既有素材引用失败", err)
			}

			type ownerKey struct {
				OwnerType string
				OwnerID   string
			}
			concurrentOwners := make(map[ownerKey]struct{})
			for _, row := range existing {
				if !row.VisibleAtStart || !row.UpdatedAt.Before(startedAt) {
					concurrentOwners[ownerKey{OwnerType: row.OwnerType, OwnerID: row.OwnerID}] = struct{}{}
				}
			}

			var staleIDs []uuid.UUID
			for _, row := range existing {
				if _, concurrent := concurrentOwners[ownerKey{OwnerType: row.OwnerType, OwnerID: row.OwnerID}]; concurrent {
					continue
				}
				key := scannedRefKey{
					FileID:    row.FileID,
					OwnerType: row.OwnerType,
					OwnerID:   row.OwnerID,
					Field:     row.Field,
				}
				if _, ok := col.refs[key]; !ok {
					staleIDs = append(staleIDs, row.ID)
				}
			}
			if len(staleIDs) > 0 {
				if err := tx.Where("id IN ?", staleIDs).Delete(&model.MediaReference{}).Error; err != nil {
					return domainshared.Internal("清理过时素材引用失败", err)
				}
			}

			// 批量幂等写入本次扫描到的权威引用（跳过扫描期间发生并发更新的实体与非就绪素材）
			if len(col.refs) > 0 {
				batch := make([]model.MediaReference, 0, len(col.refs))
				for _, entry := range col.refs {
					if _, concurrent := concurrentOwners[ownerKey{OwnerType: entry.OwnerType, OwnerID: entry.OwnerID}]; concurrent {
						continue
					}
					if _, ready := liveReadyFiles[entry.FileID]; !ready {
						continue
					}
					batch = append(batch, model.MediaReference{
						ID:         domainshared.NewID().UUID(),
						FileID:     entry.FileID,
						OwnerType:  entry.OwnerType,
						OwnerID:    entry.OwnerID,
						Field:      entry.Field,
						Protection: entry.Protection,
						OwnerTitle: entry.OwnerTitle,
						OwnerHref:  entry.OwnerHref,
						CreatedAt:  completedAt,
						UpdatedAt:  completedAt,
					})
				}
				if len(batch) > 0 {
					if err := tx.Clauses(clause.OnConflict{
						Columns: []clause.Column{
							{Name: "file_id"},
							{Name: "owner_type"},
							{Name: "owner_id"},
							{Name: "field"},
						},
						DoUpdates: clause.Assignments(map[string]any{
							"protection":  gorm.Expr("EXCLUDED.protection"),
							"owner_title": gorm.Expr("EXCLUDED.owner_title"),
							"owner_href":  gorm.Expr("EXCLUDED.owner_href"),
							"updated_at":  completedAt,
						}),
					}).CreateInBatches(batch, 200).Error; err != nil {
						return domainshared.Internal("回填素材引用记录失败", err)
					}
				}
			}
		}

		// 2. 重算所有未软删素材的 ref_count；仅当全部来源核对完成时刷新 ref_verified_at
		type countRow struct {
			FileID uuid.UUID `gorm:"column:file_id"`
			Cnt    int       `gorm:"column:cnt"`
		}
		var countRows []countRow
		if err := tx.Table("media_references").
			Select("file_id, COUNT(*) AS cnt").
			Group("file_id").
			Scan(&countRows).Error; err != nil {
			return domainshared.Internal("聚合全站素材引用计数失败", err)
		}
		countByID := make(map[uuid.UUID]int, len(countRows))
		for _, cr := range countRows {
			countByID[cr.FileID] = cr.Cnt
		}

		for _, f := range currentFiles {
			newCount := countByID[f.ID]
			updates := map[string]any{
				"ref_count": newCount,
			}
			if newCount == 0 && f.RefCount > 0 {
				updates["last_dereferenced_at"] = &completedAt
				if f.LastDereferencedReason == "" {
					updates["last_dereferenced_reason"] = "全站引用核对解除"
				}
			}
			if status == upload.AuditStatusCompleted {
				updates["ref_verified_at"] = &completedAt
			}
			if err := tx.Model(&model.File{}).Where("id = ?", f.ID).Updates(updates).Error; err != nil {
				return domainshared.Internal("更新文件核对状态失败", err)
			}
		}

		// 3. 写入无法归一路径记录
		if len(col.unresolved) > 0 {
			unresolvedPOs := make([]model.MediaUnresolvedReference, 0, len(col.unresolved))
			for _, u := range col.unresolved {
				unresolvedPOs = append(unresolvedPOs, model.MediaUnresolvedReference{
					ID:              domainshared.NewID().UUID(),
					AuditID:         auditID,
					OwnerType:       u.OwnerType,
					OwnerID:         u.OwnerID,
					Field:           u.Field,
					OwnerTitle:      u.OwnerTitle,
					OwnerHref:       u.OwnerHref,
					RawURL:          u.RawURL,
					CandidateFileID: u.CandidateFileID,
					Reason:          truncateString(u.Reason, 255),
					CreatedAt:       completedAt,
				})
			}
			if err := tx.CreateInBatches(unresolvedPOs, 200).Error; err != nil {
				return domainshared.Internal("记录未归一素材引用失败", err)
			}
		}

		var totalRefs int64
		if err := tx.Model(&model.MediaReference{}).Count(&totalRefs).Error; err != nil {
			return domainshared.Internal("统计素材引用总数失败", err)
		}

		auditPO.Status = status
		auditPO.CompletedAt = &completedAt
		auditPO.CheckedSources = marshalJSONSlice(checkedSources)
		auditPO.FailedSources = marshalJSONSlice(failedSources)
		auditPO.ScannedFiles = len(currentFiles)
		auditPO.TotalReferences = int(totalRefs)
		auditPO.UnresolvedCount = len(col.unresolved)
		return tx.Save(&auditPO).Error
	})
	if err != nil {
		return r.failAudit(ctx, &auditPO, err.Error())
	}

	result := auditToDomain(auditPO)
	return &result, nil
}

func (r *MediaReferenceRepository) failAudit(ctx context.Context, po *model.MediaReferenceAudit, msg string) (*upload.ReferenceAudit, error) {
	now := time.Now()
	po.Status = upload.AuditStatusFailed
	po.CompletedAt = &now
	po.ErrorMessage = msg
	_ = r.db.WithContext(ctx).Save(po).Error
	a := auditToDomain(*po)
	return &a, domainshared.Internal("全站素材引用核对失败: "+msg, nil)
}

// allSourceScanners 列出全站所有已登记的本地素材持有来源，逐个扫描并标记保护语义。
func allSourceScanners() []sourceScanner {
	return []sourceScanner{
		{
			name:       "posts",
			ownerTypes: []string{upload.RefOwnerPost},
			scan:       scanPosts,
		},
		{
			name:       "post_versions",
			ownerTypes: []string{upload.RefOwnerPostVersion},
			scan:       scanPostVersions,
		},
		{
			name:       "series",
			ownerTypes: []string{upload.RefOwnerSeries},
			scan:       scanSeries,
		},
		{
			name:       "comments",
			ownerTypes: []string{upload.RefOwnerComment},
			scan:       scanComments,
		},
		{
			name:       "tweets",
			ownerTypes: []string{upload.RefOwnerTweet},
			scan:       scanTweets,
		},
		{
			name:       "tweet_comments",
			ownerTypes: []string{upload.RefOwnerTweetComment},
			scan:       scanTweetComments,
		},
		{
			name:       "chat_messages",
			ownerTypes: []string{upload.RefOwnerChatMessage},
			scan:       scanChatMessages,
		},
		{
			name:       "chat_bots",
			ownerTypes: []string{upload.RefOwnerChatBot},
			scan:       scanChatBots,
		},
		{
			name:       "notes",
			ownerTypes: []string{upload.RefOwnerNote},
			scan:       scanNotes,
		},
		{
			name:       "diaries",
			ownerTypes: []string{upload.RefOwnerDiary},
			scan:       scanDiaries,
		},
		{
			name:       "galleries",
			ownerTypes: []string{upload.RefOwnerGallery},
			scan:       scanGalleries,
		},
		{
			name:       "personas",
			ownerTypes: []string{upload.RefOwnerPersona},
			scan:       scanPersonas,
		},
		{
			name:       "users",
			ownerTypes: []string{upload.RefOwnerUser},
			scan:       scanUsers,
		},
		{
			name:       "site_settings",
			ownerTypes: []string{upload.RefOwnerSiteSetting},
			scan:       scanSiteSettings,
		},
		{
			name:       "friendlinks",
			ownerTypes: []string{upload.RefOwnerFriendLink},
			scan:       scanFriendLinks,
		},
		{
			name:       "projects",
			ownerTypes: []string{upload.RefOwnerProject},
			scan:       scanProjects,
		},
		{
			name:       "roadmap_items",
			ownerTypes: []string{upload.RefOwnerRoadmapItem},
			scan:       scanRoadmapItems,
		},
		{
			name:       "resumes",
			ownerTypes: []string{upload.RefOwnerResume, upload.RefOwnerResumeRevision},
			scan:       scanResumes,
		},
		{
			name:       "announcements",
			ownerTypes: []string{upload.RefOwnerAnnouncement},
			scan:       scanAnnouncements,
		},
		{
			name:       "emojis",
			ownerTypes: []string{upload.RefOwnerEmojiGroup, upload.RefOwnerEmoji},
			scan:       scanEmojis,
		},
	}
}

func scanPosts(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var rows []model.Post
	if err := db.WithContext(ctx).Unscoped().
		Select("id, title, cover_image, content_md, content_html, status, deleted_at").
		Find(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		prot := upload.RefProtectionPublished
		title := row.Title
		switch {
		case row.DeletedAt.Valid:
			prot = upload.RefProtectionHistory
			title = row.Title + "（回收站）"
		case row.Status != "published":
			prot = upload.RefProtectionDraft
		}
		href := "/admin/posts/" + row.ID.String() + "/edit"
		if row.CoverImage != "" {
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerPost,
				OwnerID:    row.ID.String(),
				Field:      "cover_image",
				Protection: prot,
				OwnerTitle: title,
				OwnerHref:  href,
			}, []string{row.CoverImage}, nil)
		}
		if row.ContentMD != "" || row.ContentHTML != "" {
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerPost,
				OwnerID:    row.ID.String(),
				Field:      "content",
				Protection: prot,
				OwnerTitle: title,
				OwnerHref:  href,
			}, nil, []string{row.ContentMD, row.ContentHTML})
		}
	}
	return nil
}

func scanPostVersions(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var rows []model.PostVersion
	if err := db.WithContext(ctx).
		Select("id, post_id, title, cover_image, content_md, content_html").
		Find(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		href := "/admin/posts/" + row.PostID.String() + "/edit"
		title := row.Title + " · 历史版本"
		col.addFromURLsAndTexts(upload.ReferenceSource{
			OwnerType:  upload.RefOwnerPostVersion,
			OwnerID:    row.ID.String(),
			Field:      "revision",
			Protection: upload.RefProtectionHistory,
			OwnerTitle: title,
			OwnerHref:  href,
		}, []string{row.CoverImage}, []string{row.ContentMD, row.ContentHTML})
	}
	return nil
}

func scanSeries(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var rows []model.Series
	if err := db.WithContext(ctx).Select("id, title, cover_image, description, status").Find(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		prot := upload.RefProtectionPublished
		if row.Status != "published" {
			prot = upload.RefProtectionDraft
		}
		href := "/admin/posts"
		if row.CoverImage != "" {
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerSeries,
				OwnerID:    row.ID.String(),
				Field:      "cover_image",
				Protection: prot,
				OwnerTitle: row.Title,
				OwnerHref:  href,
			}, []string{row.CoverImage}, nil)
		}
		if row.Description != "" {
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerSeries,
				OwnerID:    row.ID.String(),
				Field:      "description",
				Protection: prot,
				OwnerTitle: row.Title,
				OwnerHref:  href,
			}, nil, []string{row.Description})
		}
	}
	return nil
}

func scanComments(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var rows []model.Comment
	if err := db.WithContext(ctx).
		Select("id, author_name, body, pictures, status").
		Where("status <> ?", "deleted").
		Find(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		title := row.AuthorName + " 的评论"
		if len(row.Pictures) > 0 {
			urls := upload.ExtractStringsFromJSON(row.Pictures)
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerComment,
				OwnerID:    row.ID.String(),
				Field:      "pictures",
				Protection: upload.RefProtectionActive,
				OwnerTitle: title,
				OwnerHref:  "/admin/comments",
			}, urls, nil)
		}
		if row.Body != "" {
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerComment,
				OwnerID:    row.ID.String(),
				Field:      "body",
				Protection: upload.RefProtectionActive,
				OwnerTitle: title,
				OwnerHref:  "/admin/comments",
			}, nil, []string{row.Body})
		}
	}
	return nil
}

func scanTweets(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var rows []model.Tweet
	if err := db.WithContext(ctx).Select("id, content, images").Find(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		title := truncateString(row.Content, 30)
		if title == "" {
			title = "推文 " + row.ID.String()[:8]
		}
		if len(row.Images) > 0 {
			urls := make([]string, 0, len(row.Images))
			for _, img := range row.Images {
				if img.URL != "" {
					urls = append(urls, img.URL)
				}
			}
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerTweet,
				OwnerID:    row.ID.String(),
				Field:      "images",
				Protection: upload.RefProtectionActive,
				OwnerTitle: title,
				OwnerHref:  "/tweets/" + row.ID.String(),
			}, urls, nil)
		}
		if row.Content != "" {
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerTweet,
				OwnerID:    row.ID.String(),
				Field:      "content",
				Protection: upload.RefProtectionActive,
				OwnerTitle: title,
				OwnerHref:  "/tweets/" + row.ID.String(),
			}, nil, []string{row.Content})
		}
	}
	return nil
}

func scanTweetComments(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var rows []model.TweetComment
	if err := db.WithContext(ctx).Select("id, tweet_id, body, pictures").Find(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		title := truncateString(row.Body, 30)
		if title == "" {
			title = "推文评论"
		}
		href := "/tweets/" + row.TweetID.String()
		if len(row.Pictures) > 0 {
			urls := upload.ExtractStringsFromJSON(row.Pictures)
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerTweetComment,
				OwnerID:    row.ID.String(),
				Field:      "pictures",
				Protection: upload.RefProtectionActive,
				OwnerTitle: title,
				OwnerHref:  href,
			}, urls, nil)
		}
		if row.Body != "" {
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerTweetComment,
				OwnerID:    row.ID.String(),
				Field:      "body",
				Protection: upload.RefProtectionActive,
				OwnerTitle: title,
				OwnerHref:  href,
			}, nil, []string{row.Body})
		}
	}
	return nil
}

func scanChatMessages(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	type chatMediaRow struct {
		MessageID uuid.UUID `gorm:"column:message_id"`
		MediaID   uuid.UUID `gorm:"column:media_id"`
		Field     string    `gorm:"column:field"`
	}
	var rows, videos []chatMediaRow
	if err := db.WithContext(ctx).Table("chat_message_media m").
		Select("m.message_id, m.media_id, 'media' AS field").
		Joins("JOIN chat_messages msg ON msg.id = m.message_id AND msg.deleted_at IS NULL").
		Scan(&rows).Error; err != nil {
		return err
	}
	if err := db.WithContext(ctx).Table("chat_message_videos v").
		Select("v.message_id, v.media_id, ? || v.quality AS field", upload.RefFieldChatVideo).
		Joins("JOIN chat_messages msg ON msg.id = v.message_id AND msg.deleted_at IS NULL").
		Where("v.media_id IS NOT NULL").
		Scan(&videos).Error; err != nil {
		return err
	}
	for _, row := range append(rows, videos...) {
		col.addFileID(row.MediaID, upload.ReferenceSource{
			OwnerType:  upload.RefOwnerChatMessage,
			OwnerID:    row.MessageID.String(),
			Field:      row.Field,
			Protection: upload.RefProtectionActive,
			OwnerTitle: "聊天消息 " + row.MessageID.String()[:8],
			OwnerHref:  "/chat",
		})
	}
	return nil
}

func scanChatBots(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var rows []model.ChatBot
	if err := db.WithContext(ctx).Select("id, name, avatar_id").Find(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		if row.AvatarID == nil {
			continue
		}
		col.addFileID(*row.AvatarID, upload.ReferenceSource{
			OwnerType:  upload.RefOwnerChatBot,
			OwnerID:    row.ID.String(),
			Field:      "avatar",
			Protection: upload.RefProtectionActive,
			OwnerTitle: row.Name,
			OwnerHref:  "/admin/mofubot",
		})
	}
	return nil
}

func scanNotes(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var rows []model.Note
	if err := db.WithContext(ctx).
		Select("id, title, content_md, content_html, status, pitfall_symptom, pitfall_cause, pitfall_remedy").
		Find(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		prot := upload.RefProtectionPublished
		if row.Status != "published" {
			prot = upload.RefProtectionDraft
		}
		title := row.Title
		if title == "" {
			title = "手记 " + row.ID.String()[:8]
		}
		col.addFromURLsAndTexts(upload.ReferenceSource{
			OwnerType:  upload.RefOwnerNote,
			OwnerID:    row.ID.String(),
			Field:      "content",
			Protection: prot,
			OwnerTitle: title,
			OwnerHref:  "/admin/notes",
		}, nil, []string{row.ContentMD, row.ContentHTML, row.PitfallSymptom, row.PitfallCause, row.PitfallRemedy})
	}
	return nil
}

func scanDiaries(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var rows []model.Diary
	if err := db.WithContext(ctx).
		Select("id, diary_date, title, content_md, content_html, images").
		Find(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		title := row.Title
		if title == "" {
			title = "莫芙日记 " + row.DiaryDate
		}
		col.addFromURLsAndTexts(upload.ReferenceSource{
			OwnerType:  upload.RefOwnerDiary,
			OwnerID:    row.ID.String(),
			Field:      "content",
			Protection: upload.RefProtectionPublished,
			OwnerTitle: title,
			OwnerHref:  "/diary/" + row.ID.String(),
		}, []string(row.Images), []string{row.ContentMD, row.ContentHTML})
	}
	return nil
}

func scanGalleries(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var galleries []model.Gallery
	if err := db.WithContext(ctx).Select("id, working_revision_id, published_revision_id").Find(&galleries).Error; err != nil {
		return err
	}
	if len(galleries) == 0 {
		return nil
	}
	var revisions []model.GalleryRevision
	if err := db.WithContext(ctx).Select("id, gallery_id, title").Find(&revisions).Error; err != nil {
		return err
	}
	revTitle := make(map[uuid.UUID]string, len(revisions))
	for _, rev := range revisions {
		revTitle[rev.ID] = rev.Title
	}
	var items []model.GalleryRevisionItem
	if err := db.WithContext(ctx).Select("revision_id, file_id").Find(&items).Error; err != nil {
		return err
	}
	itemsByRev := make(map[uuid.UUID][]uuid.UUID)
	for _, it := range items {
		itemsByRev[it.RevisionID] = append(itemsByRev[it.RevisionID], it.FileID)
	}

	for _, g := range galleries {
		href := "/admin/galleries/" + g.ID.String()
		workTitle := revTitle[g.WorkingRevisionID]
		if workTitle == "" {
			workTitle = "图集 " + g.ID.String()[:8]
		}
		for _, fid := range itemsByRev[g.WorkingRevisionID] {
			col.addFileID(fid, upload.ReferenceSource{
				OwnerType:  upload.RefOwnerGallery,
				OwnerID:    g.ID.String(),
				Field:      "working_item",
				Protection: upload.RefProtectionDraft,
				OwnerTitle: workTitle + "（工作稿）",
				OwnerHref:  href,
			})
		}
		if g.PublishedRevisionID != nil {
			pubTitle := revTitle[*g.PublishedRevisionID]
			if pubTitle == "" {
				pubTitle = workTitle
			}
			for _, fid := range itemsByRev[*g.PublishedRevisionID] {
				col.addFileID(fid, upload.ReferenceSource{
					OwnerType:  upload.RefOwnerGallery,
					OwnerID:    g.ID.String(),
					Field:      "published_item",
					Protection: upload.RefProtectionPublished,
					OwnerTitle: pubTitle + "（公开版本）",
					OwnerHref:  href,
				})
			}
		}
	}
	return nil
}

func scanPersonas(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var personas []model.Persona
	if err := db.WithContext(ctx).Select("id, default_locale, avatar_file_id").Find(&personas).Error; err != nil {
		return err
	}
	var locs []model.PersonaLocalization
	if err := db.WithContext(ctx).Select("persona_id, locale, name, content_md, content_html").Find(&locs).Error; err != nil {
		return err
	}
	nameByPersona := make(map[uuid.UUID]string, len(personas))
	for _, loc := range locs {
		if loc.Name != "" && nameByPersona[loc.PersonaID] == "" {
			nameByPersona[loc.PersonaID] = loc.Name
		}
	}
	for _, p := range personas {
		title := nameByPersona[p.ID]
		if title == "" {
			title = "人设 " + p.ID.String()[:8]
		}
		href := "/admin/personas/" + p.ID.String()
		if p.AvatarFileID != nil {
			col.addFileID(*p.AvatarFileID, upload.ReferenceSource{
				OwnerType:  upload.RefOwnerPersona,
				OwnerID:    p.ID.String(),
				Field:      "avatar",
				Protection: upload.RefProtectionActive,
				OwnerTitle: title,
				OwnerHref:  href,
			})
		}
	}
	var images []model.PersonaImage
	if err := db.WithContext(ctx).Select("persona_id, file_id").Find(&images).Error; err != nil {
		return err
	}
	for _, img := range images {
		title := nameByPersona[img.PersonaID]
		if title == "" {
			title = "人设 " + img.PersonaID.String()[:8]
		}
		col.addFileID(img.FileID, upload.ReferenceSource{
			OwnerType:  upload.RefOwnerPersona,
			OwnerID:    img.PersonaID.String(),
			Field:      "images",
			Protection: upload.RefProtectionActive,
			OwnerTitle: title,
			OwnerHref:  "/admin/personas/" + img.PersonaID.String(),
		})
	}
	for _, loc := range locs {
		if loc.ContentMD == "" && loc.ContentHTML == "" {
			continue
		}
		title := loc.Name
		if title == "" {
			title = nameByPersona[loc.PersonaID]
		}
		col.addFromURLsAndTexts(upload.ReferenceSource{
			OwnerType:  upload.RefOwnerPersona,
			OwnerID:    loc.PersonaID.String(),
			Field:      "content_" + loc.Locale,
			Protection: upload.RefProtectionActive,
			OwnerTitle: title,
			OwnerHref:  "/admin/personas/" + loc.PersonaID.String(),
		}, nil, []string{loc.ContentMD, loc.ContentHTML})
	}
	return nil
}

func scanUsers(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var users []model.User
	if err := db.WithContext(ctx).Select("id, username, display_name, email, avatar_url, cover_url, deleted_at").Find(&users).Error; err != nil {
		return err
	}
	botSuffix := "@" + domainuser.BotUserEmailDomain
	for _, u := range users {
		// 自动账号的头像统一由 chat_bots.avatar_id 权威维护，只剩虚拟用户时释放引用
		if strings.HasPrefix(u.Email, "bot+") && strings.HasSuffix(u.Email, botSuffix) {
			continue
		}
		prot := upload.RefProtectionActive
		title := u.DisplayName
		if title == "" {
			title = u.Username
		}
		if u.DeletedAt != nil {
			prot = upload.RefProtectionHistory
			title += "（已注销）"
		}
		href := "/admin/users"
		if u.AvatarURL != "" {
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerUser,
				OwnerID:    u.ID.String(),
				Field:      "avatar_url",
				Protection: prot,
				OwnerTitle: title,
				OwnerHref:  href,
			}, []string{u.AvatarURL}, nil)
		}
		if u.CoverURL != "" {
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerUser,
				OwnerID:    u.ID.String(),
				Field:      "cover_url",
				Protection: prot,
				OwnerTitle: title,
				OwnerHref:  href,
			}, []string{u.CoverURL}, nil)
		}
	}
	return nil
}

func scanSiteSettings(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var rows []SiteSetting
	if err := db.WithContext(ctx).Find(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		if row.Value == "" || !strings.Contains(row.Value, col.prefix) {
			continue
		}
		strs := upload.ExtractStringsFromJSON([]byte(row.Value))
		col.addFromURLsAndTexts(upload.ReferenceSource{
			OwnerType:  upload.RefOwnerSiteSetting,
			OwnerID:    row.Key,
			Field:      "value",
			Protection: upload.RefProtectionActive,
			OwnerTitle: "站点设置：" + row.Key,
			OwnerHref:  "/admin/settings",
		}, strs, []string{row.Value})
	}
	return nil
}

func scanFriendLinks(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var rows []model.FriendLink
	if err := db.WithContext(ctx).Select("id, name, avatar_url").Find(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		if row.AvatarURL == "" {
			continue
		}
		col.addFromURLsAndTexts(upload.ReferenceSource{
			OwnerType:  upload.RefOwnerFriendLink,
			OwnerID:    row.ID.String(),
			Field:      "avatar_url",
			Protection: upload.RefProtectionActive,
			OwnerTitle: row.Name,
			OwnerHref:  "/admin/friend-links",
		}, []string{row.AvatarURL}, nil)
	}
	return nil
}

func scanProjects(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var rows []model.Project
	if err := db.WithContext(ctx).Select("id, title, image_url, description").Find(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		if row.ImageURL != "" {
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerProject,
				OwnerID:    row.ID.String(),
				Field:      "image_url",
				Protection: upload.RefProtectionActive,
				OwnerTitle: row.Title,
				OwnerHref:  "/admin/projects",
			}, []string{row.ImageURL}, nil)
		}
		if row.Description != "" {
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerProject,
				OwnerID:    row.ID.String(),
				Field:      "description",
				Protection: upload.RefProtectionActive,
				OwnerTitle: row.Title,
				OwnerHref:  "/admin/projects",
			}, nil, []string{row.Description})
		}
	}
	return nil
}

func scanRoadmapItems(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var rows []model.RoadmapItem
	if err := db.WithContext(ctx).Select("id, title, description, links, deleted_at").Find(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		prot := upload.RefProtectionActive
		title := row.Title
		if row.DeletedAt != nil {
			prot = upload.RefProtectionHistory
			title += "（已移除）"
		}
		linkStrings := upload.ExtractStringsFromJSON([]byte(row.Links))
		col.addFromURLsAndTexts(upload.ReferenceSource{
			OwnerType:  upload.RefOwnerRoadmapItem,
			OwnerID:    row.ID.String(),
			Field:      "content",
			Protection: prot,
			OwnerTitle: title,
			OwnerHref:  "/admin/projects",
		}, linkStrings, []string{row.Description})
	}
	return nil
}

func extractResumeAvatar(raw []byte) (mediaID *uuid.UUID, avatarURL string) {
	if len(raw) == 0 {
		return nil, ""
	}
	var doc struct {
		Basics struct {
			AvatarMediaID string `json:"avatar_media_id"`
			AvatarURL     string `json:"avatar_url"`
		} `json:"basics"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		return nil, ""
	}
	if id, err := uuid.Parse(strings.TrimSpace(doc.Basics.AvatarMediaID)); err == nil {
		mediaID = &id
	}
	return mediaID, strings.TrimSpace(doc.Basics.AvatarURL)
}

func scanResumes(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var resumes []model.Resume
	if err := db.WithContext(ctx).Select("id, title, draft_doc, published_doc, deleted_at").Find(&resumes).Error; err != nil {
		return err
	}
	for _, r := range resumes {
		href := "/admin/resumes"
		title := r.Title
		if title == "" {
			title = "简历 " + r.ID.String()[:8]
		}
		draftProt := upload.RefProtectionDraft
		pubProt := upload.RefProtectionPublished
		if r.DeletedAt != nil {
			draftProt = upload.RefProtectionHistory
			pubProt = upload.RefProtectionHistory
			title += "（已删除）"
		}
		if mid, u := extractResumeAvatar(r.DraftDoc); mid != nil || u != "" {
			src := upload.ReferenceSource{
				OwnerType:  upload.RefOwnerResume,
				OwnerID:    r.ID.String(),
				Field:      "draft_doc",
				Protection: draftProt,
				OwnerTitle: title,
				OwnerHref:  href,
			}
			if mid != nil {
				col.addFileID(*mid, src)
			}
			if u != "" {
				col.addFromURLsAndTexts(src, []string{u}, nil)
			}
		}
		if mid, u := extractResumeAvatar(r.PublishedDoc); mid != nil || u != "" {
			src := upload.ReferenceSource{
				OwnerType:  upload.RefOwnerResume,
				OwnerID:    r.ID.String(),
				Field:      "published_doc",
				Protection: pubProt,
				OwnerTitle: title,
				OwnerHref:  href,
			}
			if mid != nil {
				col.addFileID(*mid, src)
			}
			if u != "" {
				col.addFromURLsAndTexts(src, []string{u}, nil)
			}
		}
	}

	var revisions []model.ResumeRevision
	if err := db.WithContext(ctx).Select("id, resume_id, revision_no, title, doc_snapshot").Find(&revisions).Error; err != nil {
		return err
	}
	for _, rev := range revisions {
		mid, u := extractResumeAvatar(rev.DocSnapshot)
		if mid == nil && u == "" {
			continue
		}
		src := upload.ReferenceSource{
			OwnerType:  upload.RefOwnerResumeRevision,
			OwnerID:    rev.ID.String(),
			Field:      "doc_snapshot",
			Protection: upload.RefProtectionHistory,
			OwnerTitle: fmt.Sprintf("%s · 快照 #%d", rev.Title, rev.RevisionNo),
			OwnerHref:  "/admin/resumes",
		}
		if mid != nil {
			col.addFileID(*mid, src)
		}
		if u != "" {
			col.addFromURLsAndTexts(src, []string{u}, nil)
		}
	}
	return nil
}

func scanAnnouncements(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var rows []model.Announcement
	if err := db.WithContext(ctx).Select("id, title, cover_image, content, content_md, content_html").Find(&rows).Error; err != nil {
		return err
	}
	for _, row := range rows {
		idStr := fmt.Sprintf("%d", row.ID)
		if row.CoverImage != "" {
			col.addFromURLsAndTexts(upload.ReferenceSource{
				OwnerType:  upload.RefOwnerAnnouncement,
				OwnerID:    idStr,
				Field:      "cover_image",
				Protection: upload.RefProtectionActive,
				OwnerTitle: row.Title,
				OwnerHref:  "/admin/announcements",
			}, []string{row.CoverImage}, nil)
		}
		col.addFromURLsAndTexts(upload.ReferenceSource{
			OwnerType:  upload.RefOwnerAnnouncement,
			OwnerID:    idStr,
			Field:      "content",
			Protection: upload.RefProtectionActive,
			OwnerTitle: row.Title,
			OwnerHref:  "/admin/announcements",
		}, nil, []string{row.Content, row.ContentMD, row.ContentHTML})
	}
	return nil
}

func scanEmojis(ctx context.Context, db *gorm.DB, col *reconcileCollector) error {
	var groups []model.EmojiGroup
	if err := db.WithContext(ctx).Select("id, name, cover_url").Find(&groups).Error; err != nil {
		return err
	}
	for _, g := range groups {
		if g.CoverURL == "" {
			continue
		}
		col.addFromURLsAndTexts(upload.ReferenceSource{
			OwnerType:  upload.RefOwnerEmojiGroup,
			OwnerID:    fmt.Sprintf("%d", g.ID),
			Field:      "cover_url",
			Protection: upload.RefProtectionActive,
			OwnerTitle: g.Name,
			OwnerHref:  "/admin/emojis",
		}, []string{g.CoverURL}, nil)
	}
	var emojis []model.Emoji
	if err := db.WithContext(ctx).Select("id, name, url, gif_url").Find(&emojis).Error; err != nil {
		return err
	}
	for _, e := range emojis {
		if e.URL == "" && e.GifURL == "" {
			continue
		}
		col.addFromURLsAndTexts(upload.ReferenceSource{
			OwnerType:  upload.RefOwnerEmoji,
			OwnerID:    fmt.Sprintf("%d", e.ID),
			Field:      "url",
			Protection: upload.RefProtectionActive,
			OwnerTitle: e.Name,
			OwnerHref:  "/admin/emojis",
		}, []string{e.URL, e.GifURL}, nil)
	}
	return nil
}
