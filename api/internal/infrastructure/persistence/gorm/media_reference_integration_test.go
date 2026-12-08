package gorm

import (
	"context"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appann "violet-api/internal/application/announcement"
	appproj "violet-api/internal/application/project"
	appseries "violet-api/internal/application/series"
	appshared "violet-api/internal/application/shared"
	domainann "violet-api/internal/domain/announcement"
	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func TestMediaReferenceReconcileIdempotentAndOrphanPreview(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	ownerID := preseedAuthor(t, db)
	files := NewFileRepository(db)
	refRepo := NewMediaReferenceRepository(db, "/uploads/")

	// 准备 6 个素材：
	// 1. 文章封面 + 历史版本持有
	// 2. 聊天 Bot 头像持有
	// 3. 超期零引用（45 天前上传）→ 核对前应为 undetermined，核对后应为 eligible
	// 4. 保护期内零引用（5 天前上传）→ 核对后应为 protected
	// 5. 外链形式 URL 疑似引用 → 核对后应为 undetermined
	// 6. 普通删除目标（先被引用后解除）
	mkFile := func(name, url string, size int64, ageDays int) *domainupload.File {
		id := domainshared.NewID()
		f, err := domainupload.NewFile(id, ownerID, domainupload.PurposeMaterial, name, "/tmp/"+name, url, size, "image/webp", "hash-"+id.String()[:8])
		require.NoError(t, err)
		require.NoError(t, files.Save(ctx, f))
		if ageDays > 0 {
			ts := time.Now().AddDate(0, 0, -ageDays)
			require.NoError(t, db.Model(&model.File{}).Where("id = ?", id.UUID()).Update("created_at", ts).Error)
		}
		return f
	}

	fPost := mkFile("dukuroad-cover.webp", "/uploads/post/2026/01/01/dukuroad-cover.webp", 3200, 40)
	fBot := mkFile("rua-avatar.webp", "/uploads/avatar/2026/01/01/rua-avatar.webp", 1500, 40)
	fEligible := mkFile("old-unused.webp", "/uploads/material/2026/01/01/old-unused.webp", 4096, 45)
	fProtected := mkFile("recent-unused.webp", "/uploads/material/2026/05/01/recent-unused.webp", 2048, 5)
	fUnresolved := mkFile("fog-lake.webp", "/uploads/post/2026/01/01/fog-lake.webp", 1024, 50)

	// 核对未完成前：禁止将零引用素材判为可清理
	preAudit, err := refRepo.PreviewOrphans(ctx, domainupload.OrphanPreviewFilter{ProtectionDays: 30}, domainshared.PageQuery{Page: 1, Limit: 50})
	require.NoError(t, err)
	assert.Nil(t, preAudit.Audit)
	assert.Equal(t, 0, preAudit.Summary.EligibleCount, "未完成核对前绝不能有可清理候选")
	assert.Equal(t, 5, preAudit.Summary.UndeterminedCount)

	// 插入文章 + 可恢复历史版本 + 带外链形式 URL 的正文
	postID := domainshared.NewID()
	require.NoError(t, db.Create(&model.Post{
		ID:         postID.UUID(),
		Title:      "独库公路，六天",
		Slug:       "duku-road",
		CoverImage: fPost.URL() + "?crop=0,0,100,100",
		ContentMD:  "![正文](https://cdn.example.com" + fUnresolved.URL() + ") 和 ![外链](https://images.unsplash.com/photo-1.jpg)",
		Status:     "published",
		AuthorID:   ownerID.UUID(),
	}).Error)
	require.NoError(t, db.Create(&model.PostVersion{
		ID:         domainshared.NewID().UUID(),
		PostID:     postID.UUID(),
		Title:      "独库公路，六天",
		CoverImage: fPost.URL(),
		ContentMD:  "历史正文",
		Tags:       "[]",
		EditorID:   ownerID.UUID(),
	}).Error)

	// 插入 Bot 引用 fBot
	bot, _, err := domainchat.NewBot(domainshared.NewID(), ownerID, "Rua", func() *domainshared.ID { id := fBot.ID(); return &id }(), time.Now())
	require.NoError(t, err)
	require.NoError(t, NewBotRepository(db, testTokenBox(t)).Save(ctx, bot))

	// 第 1 次全站回填核对
	audit1, err := refRepo.ReconcileAll(ctx)
	require.NoError(t, err)
	assert.Equal(t, domainupload.AuditStatusCompleted, audit1.Status)
	assert.Empty(t, audit1.FailedSources)
	assert.Equal(t, 3, audit1.TotalReferences, "文章封面 + 文章历史版本 + Bot 头像 = 3 处引用")
	assert.Equal(t, 1, audit1.UnresolvedCount, "应捕获外链形式的本地路径")

	// 第 2 次重复回填核对：严格幂等，不重复累计引用
	audit2, err := refRepo.ReconcileAll(ctx)
	require.NoError(t, err)
	assert.Equal(t, domainupload.AuditStatusCompleted, audit2.Status)
	assert.Equal(t, 3, audit2.TotalReferences, "重复核对绝不重复累计引用")

	storedPostFile, err := files.FindByID(ctx, fPost.ID())
	require.NoError(t, err)
	assert.Equal(t, 2, storedPostFile.RefCount(), "封面 + 历史版本共 2 处引用")
	assert.NotNil(t, storedPostFile.RefVerifiedAt())

	refs, err := refRepo.ListByFileID(ctx, fPost.ID())
	require.NoError(t, err)
	require.Len(t, refs, 2)
	protections := []string{refs[0].Protection, refs[1].Protection}
	assert.ElementsMatch(t, []string{domainupload.RefProtectionPublished, domainupload.RefProtectionHistory}, protections)

	// 核对后孤儿预览：验证三类分布与只读特性
	preview, err := refRepo.PreviewOrphans(ctx, domainupload.OrphanPreviewFilter{ProtectionDays: 30}, domainshared.PageQuery{Page: 1, Limit: 50})
	require.NoError(t, err)
	assert.Equal(t, 1, preview.Summary.EligibleCount)
	assert.Equal(t, int64(4096), preview.Summary.EligibleBytes)
	assert.Equal(t, 1, preview.Summary.ProtectedCount)
	assert.Equal(t, int64(2048), preview.Summary.ProtectedBytes)
	assert.Equal(t, 1, preview.Summary.UndeterminedCount)
	assert.Equal(t, int64(1024), preview.Summary.UndeterminedBytes)

	byFileID := make(map[string]domainupload.OrphanCandidate, len(preview.Items))
	for _, it := range preview.Items {
		byFileID[it.File.ID().String()] = it
	}
	assert.Equal(t, domainupload.OrphanStateEligible, byFileID[fEligible.ID().String()].State)
	assert.Equal(t, domainupload.OrphanStateProtected, byFileID[fProtected.ID().String()].State)
	assert.Greater(t, byFileID[fProtected.ID().String()].RemainingDays, 0)
	assert.Equal(t, domainupload.OrphanStateUndetermined, byFileID[fUnresolved.ID().String()].State)
	assert.Contains(t, byFileID[fUnresolved.ID().String()].Reason, "外链形式")
	// 被引用的 fPost、fBot 绝不出现在孤儿候选中
	_, hasPost := byFileID[fPost.ID().String()]
	_, hasBot := byFileID[fBot.ID().String()]
	assert.False(t, hasPost)
	assert.False(t, hasBot)
}

func TestMediaReferenceAtomicConcurrencyBetweenSyncAndDeleteClaim(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	ownerID := preseedAuthor(t, db)
	files := NewFileRepository(db)
	refRepo := NewMediaReferenceRepository(db, "/uploads/")

	// 建立基线全站核对，使后续新上传素材满足删除前核对门槛
	_, err := refRepo.ReconcileAll(ctx)
	require.NoError(t, err)

	for iter := 0; iter < 5; iter++ {
		id := domainshared.NewID()
		f, err := domainupload.NewFile(id, ownerID, domainupload.PurposeMaterial, "race.webp", "/tmp/race.webp", "/uploads/material/race-"+id.String()+".webp", 512, "image/webp", "h-"+id.String()[:8])
		require.NoError(t, err)
		require.NoError(t, files.Save(ctx, f))

		var wg sync.WaitGroup
		start := make(chan struct{})
		var claimErr, syncErr error

		wg.Add(2)
		go func() {
			defer wg.Done()
			<-start
			claimErr = refRepo.ClaimForDelete(ctx, id)
		}()
		go func() {
			defer wg.Done()
			<-start
			syncErr = refRepo.SyncOwnerField(ctx, domainupload.ReferenceSource{
				OwnerType:  domainupload.RefOwnerPost,
				OwnerID:    domainshared.NewID().String(),
				Field:      "cover_image",
				Protection: domainupload.RefProtectionDraft,
				OwnerTitle: "并发测试文章",
			}, domainupload.ReferenceTarget{
				FileIDs: []domainshared.ID{id},
			}, "测试解除")
		}()

		close(start)
		wg.Wait()

		// 两者必有一方明确失败，绝不同时成功
		require.False(t, claimErr == nil && syncErr == nil, "并发清理占用与新增引用绝不能同时成功")
		require.True(t, claimErr == nil || syncErr == nil, "并发竞争应有一方成功: claimErr=%v syncErr=%v", claimErr, syncErr)

		stored, err := files.FindByID(ctx, id)
		require.NoError(t, err)
		refs, err := refRepo.ListByFileID(ctx, id)
		require.NoError(t, err)

		if claimErr == nil {
			assert.Equal(t, domainupload.StatusDeleting, stored.Status())
			assert.Empty(t, refs, "清理占用胜出时不得残留新引用")
			assert.Equal(t, 0, stored.RefCount())
		} else {
			assert.Equal(t, domainupload.StatusReady, stored.Status())
			assert.Len(t, refs, 1, "新增引用胜出时必须持久化引用且保持 ready")
			assert.Equal(t, 1, stored.RefCount())
		}
	}
}

func TestMediaSoftDeleteBlocksWhenReferencedAndPreservesFileAfterDereference(t *testing.T) {
	db := setupIntegrationDB(t)
	ctx := context.Background()
	ownerID := preseedAuthor(t, db)
	files := NewFileRepository(db)
	refRepo := NewMediaReferenceRepository(db, "/uploads/")

	// 创建真实的隔离物理文件以验证普通删除路径与物理文件结果
	tmpDir := t.TempDir()
	diskPath := filepath.Join(tmpDir, "bot-avatar.webp")
	require.NoError(t, os.WriteFile(diskPath, []byte("fake-webp-bytes"), 0o644))

	fileID := domainshared.NewID()
	f, err := domainupload.NewFile(fileID, ownerID, domainupload.PurposeAvatar, "bot-avatar.webp", diskPath, "/uploads/avatar/bot-avatar.webp", 15, "image/webp", "hash-bot")
	require.NoError(t, err)
	require.NoError(t, files.Save(ctx, f))

	// 首次全站核对完成前，禁止软删未核对素材
	blockedUnverified, err := refRepo.SoftDeleteIfUnreferenced(ctx, fileID, nil)
	require.Error(t, err)
	require.NotNil(t, blockedUnverified)
	assert.Contains(t, err.Error(), "全站素材引用核对")

	_, err = refRepo.ReconcileAll(ctx)
	require.NoError(t, err)

	// 模拟 Bot 头像建立引用
	botID := domainshared.NewID().String()
	require.NoError(t, refRepo.SyncOwnerField(ctx, domainupload.ReferenceSource{
		OwnerType:  domainupload.RefOwnerChatBot,
		OwnerID:    botID,
		Field:      "avatar",
		Protection: domainupload.RefProtectionActive,
		OwnerTitle: "Rua",
		OwnerHref:  "/admin/bots",
	}, domainupload.ReferenceTarget{
		FileIDs: []domainshared.ID{fileID},
	}, ""))

	// 在用期间删除必须失败，且错误明确指出持有来源「Rua」
	blocked, err := refRepo.SoftDeleteIfUnreferenced(ctx, fileID, nil)
	require.Error(t, err)
	require.NotNil(t, blocked)
	assert.Equal(t, 1, blocked.RefCount)
	assert.Contains(t, err.Error(), "Rua")
	assert.Contains(t, err.Error(), "Bot 头像")

	// 物理文件与 DB 记录均完好无损
	_, statErr := os.Stat(diskPath)
	assert.NoError(t, statErr)

	// 解除引用后删除：应进入 status=deleted 软删延迟清理态，不硬删唯一 DB 行也不立刻物理删除磁盘文件
	require.NoError(t, refRepo.ClearOwner(ctx, domainupload.RefOwnerChatBot, botID, "Bot 头像清除"))
	blocked, err = refRepo.SoftDeleteIfUnreferenced(ctx, fileID, nil)
	require.NoError(t, err)
	assert.Nil(t, blocked)

	stored, err := files.FindByID(ctx, fileID)
	require.NoError(t, err, "软删后 DB 记录必须保留供延迟清理追踪")
	assert.Equal(t, domainupload.StatusDeleted, stored.Status())
	assert.NotNil(t, stored.DeletedAt())
	assert.NotNil(t, stored.LastDereferencedAt())
	assert.Equal(t, "Bot 头像清除", stored.LastDereferencedReason())
	_, statErr = os.Stat(diskPath)
	assert.NoError(t, statErr, "普通删除不提前永久删物理文件，留待延迟清理阶段")
}

// TestMediaReferenceReviewRegressions 覆盖 4 项评审边界：
// 1. 存在疑似指向该素材的未归一路径时，禁止软删与清理占用
// 2. 自定义 upload_path_prefix（如 /assets/）时，站点设置核对正确识别本地素材
// 3. 全站核对扫描与应用之间发生并发内容更新时，保留实时写入的新引用且不复活旧引用
func TestMediaReferenceReviewRegressions(t *testing.T) {
	t.Run("unresolved candidate blocks soft delete and claim", func(t *testing.T) {
		db := setupIntegrationDB(t)
		ctx := context.Background()
		ownerID := preseedAuthor(t, db)
		files := NewFileRepository(db)
		refRepo := NewMediaReferenceRepository(db, "/uploads/")

		fileID := domainshared.NewID()
		f, err := domainupload.NewFile(fileID, ownerID, domainupload.PurposePost, "fog-lake.webp", "/tmp/fog-lake.webp", "/uploads/post/2026/01/01/fog-lake.webp", 1024, "image/webp", "hash-fog")
		require.NoError(t, err)
		require.NoError(t, files.Save(ctx, f))

		require.NoError(t, db.Create(&model.Post{
			ID:        domainshared.NewID().UUID(),
			Title:     "带外链本地路径的文章",
			Slug:      "ext-local-path",
			ContentMD: "![雾湖](https://cdn.example.com/uploads/post/2026/01/01/fog-lake.webp)",
			Status:    "published",
			AuthorID:  ownerID.UUID(),
		}).Error)

		audit, err := refRepo.ReconcileAll(ctx)
		require.NoError(t, err)
		assert.Equal(t, 1, audit.UnresolvedCount)

		blocked, err := refRepo.SoftDeleteIfUnreferenced(ctx, fileID, nil)
		require.Error(t, err)
		require.NotNil(t, blocked)
		assert.Contains(t, err.Error(), "未归一路径")
		assert.Contains(t, err.Error(), "带外链本地路径的文章")

		err = refRepo.ClaimForDelete(ctx, fileID)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "未归一路径")

		// 模拟存在更新的 running / partial 核对批次：不得掩盖上一次 completed 核对产出的未归一路径提示
		runningAudit := model.MediaReferenceAudit{
			ID:             domainshared.NewID().UUID(),
			Status:         domainupload.AuditStatusRunning,
			StartedAt:      time.Now().Add(time.Second),
			CheckedSources: marshalJSONSlice([]string{}),
			FailedSources:  marshalJSONSlice([]domainupload.FailedReferenceSource{}),
		}
		require.NoError(t, db.Create(&runningAudit).Error)

		blockedDuringRunning, err := refRepo.SoftDeleteIfUnreferenced(ctx, fileID, nil)
		require.Error(t, err)
		require.NotNil(t, blockedDuringRunning)
		assert.Contains(t, err.Error(), "未归一路径")

		preview, err := refRepo.PreviewOrphans(ctx, domainupload.OrphanPreviewFilter{ProtectionDays: 30}, domainshared.PageQuery{Page: 1, Limit: 20})
		require.NoError(t, err)
		assert.Len(t, preview.Unresolved, 1, "运行中核对批次不得隐藏上次已完成核对的未归一路径提示")
	})

	t.Run("custom upload prefix scans site settings", func(t *testing.T) {
		db := setupIntegrationDB(t)
		ctx := context.Background()
		ownerID := preseedAuthor(t, db)
		files := NewFileRepository(db)
		refRepo := NewMediaReferenceRepository(db, "/assets/")

		fileID := domainshared.NewID()
		f, err := domainupload.NewFile(fileID, ownerID, domainupload.PurposeMaterial, "logo.webp", "/tmp/logo.webp", "/assets/site/logo.webp", 512, "image/webp", "hash-logo")
		require.NoError(t, err)
		require.NoError(t, files.Save(ctx, f))

		require.NoError(t, db.Create(&SiteSetting{
			Key:   "avatar_url",
			Value: "/assets/site/logo.webp",
		}).Error)

		audit, err := refRepo.ReconcileAll(ctx)
		require.NoError(t, err)
		assert.Equal(t, domainupload.AuditStatusCompleted, audit.Status)
		assert.Equal(t, 1, audit.TotalReferences)

		stored, err := files.FindByID(ctx, fileID)
		require.NoError(t, err)
		assert.Equal(t, 1, stored.RefCount())
	})

	t.Run("reconcile preserves live refs updated concurrently during scan", func(t *testing.T) {
		db := setupIntegrationDB(t)
		ctx := context.Background()
		ownerID := preseedAuthor(t, db)
		files := NewFileRepository(db)
		refRepo := NewMediaReferenceRepository(db, "/uploads/")

		fileAID := domainshared.NewID()
		fileBID := domainshared.NewID()
		fileA, err := domainupload.NewFile(fileAID, ownerID, domainupload.PurposePost, "cover-a.webp", "/tmp/cover-a.webp", "/uploads/post/2026/01/01/cover-a.webp", 1000, "image/webp", "hash-a")
		require.NoError(t, err)
		require.NoError(t, files.Save(ctx, fileA))
		fileB, err := domainupload.NewFile(fileBID, ownerID, domainupload.PurposePost, "cover-b.webp", "/tmp/cover-b.webp", "/uploads/post/2026/01/01/cover-b.webp", 1000, "image/webp", "hash-b")
		require.NoError(t, err)
		require.NoError(t, files.Save(ctx, fileB))

		postID := domainshared.NewID()
		require.NoError(t, db.Create(&model.Post{
			ID:         postID.UUID(),
			Title:      "并发更新测试",
			Slug:       "concurrent-reconcile-post",
			CoverImage: fileA.URL(),
			Status:     "published",
			AuthorID:   ownerID.UUID(),
		}).Error)
		require.NoError(t, refRepo.SyncOwnerField(ctx, domainupload.ReferenceSource{
			OwnerType:  domainupload.RefOwnerPost,
			OwnerID:    postID.String(),
			Field:      "cover_image",
			Protection: domainupload.RefProtectionPublished,
			OwnerTitle: "并发更新测试",
			OwnerHref:  "/admin/posts/" + postID.String() + "/edit",
		}, domainupload.ReferenceTarget{URLs: []string{fileA.URL()}}, ""))

		// 在扫描捕获 A 之后、应用对账事务之前，模拟实时更新把文章从 A 切换到 B
		refRepo.reconcileBeforeApply = func() {
			require.NoError(t, db.Model(&model.Post{}).Where("id = ?", postID.UUID()).Update("cover_image", fileB.URL()).Error)
			require.NoError(t, refRepo.SyncOwnerField(ctx, domainupload.ReferenceSource{
				OwnerType:  domainupload.RefOwnerPost,
				OwnerID:    postID.String(),
				Field:      "cover_image",
				Protection: domainupload.RefProtectionPublished,
				OwnerTitle: "并发更新测试",
				OwnerHref:  "/admin/posts/" + postID.String() + "/edit",
			}, domainupload.ReferenceTarget{URLs: []string{fileB.URL()}}, "并发切图"))
		}

		audit, err := refRepo.ReconcileAll(ctx)
		require.NoError(t, err)
		assert.Equal(t, domainupload.AuditStatusCompleted, audit.Status)

		storedA, err := files.FindByID(ctx, fileAID)
		require.NoError(t, err)
		storedB, err := files.FindByID(ctx, fileBID)
		require.NoError(t, err)
		assert.Equal(t, 0, storedA.RefCount(), "旧引用 A 不应被陈旧扫描快照复活")
		assert.Equal(t, 1, storedB.RefCount(), "扫描期间实时写入的新引用 B 必须保留")

		refsB, err := refRepo.ListByFileID(ctx, fileBID)
		require.NoError(t, err)
		assert.Len(t, refsB, 1)
	})

	t.Run("reconcile preserves in-flight transaction whose sync predated audit start snapshot", func(t *testing.T) {
		db := setupIntegrationDB(t)
		ctx := context.Background()
		ownerID := preseedAuthor(t, db)
		files := NewFileRepository(db)
		refRepo := NewMediaReferenceRepository(db, "/uploads/")

		fileAID := domainshared.NewID()
		fileBID := domainshared.NewID()
		fileA, err := domainupload.NewFile(fileAID, ownerID, domainupload.PurposePost, "snap-a.webp", "/tmp/snap-a.webp", "/uploads/post/2026/01/01/snap-a.webp", 1000, "image/webp", "hash-sa")
		require.NoError(t, err)
		require.NoError(t, files.Save(ctx, fileA))
		fileB, err := domainupload.NewFile(fileBID, ownerID, domainupload.PurposePost, "snap-b.webp", "/tmp/snap-b.webp", "/uploads/post/2026/01/01/snap-b.webp", 1000, "image/webp", "hash-sb")
		require.NoError(t, err)
		require.NoError(t, files.Save(ctx, fileB))

		postID := domainshared.NewID()
		require.NoError(t, db.Create(&model.Post{
			ID:         postID.UUID(),
			Title:      "跨快照在途事务测试",
			Slug:       "inflight-snapshot-post",
			CoverImage: fileA.URL(),
			Status:     "published",
			AuthorID:   ownerID.UUID(),
		}).Error)
		_, err = refRepo.ReconcileAll(ctx)
		require.NoError(t, err)

		// 开启在途事务：在 ReconcileAll 开始前写入新引用 B 与文章更新，但直到扫描完成后才提交！
		tx := db.Begin()
		require.NoError(t, tx.Error)
		txCtx := withGormTx(ctx, tx)
		require.NoError(t, refRepo.SyncOwnerField(txCtx, domainupload.ReferenceSource{
			OwnerType:  domainupload.RefOwnerPost,
			OwnerID:    postID.String(),
			Field:      "cover_image",
			Protection: domainupload.RefProtectionPublished,
			OwnerTitle: "跨快照在途事务测试",
			OwnerHref:  "/admin/posts/" + postID.String() + "/edit",
		}, domainupload.ReferenceTarget{URLs: []string{fileB.URL()}}, "在途更新"))
		require.NoError(t, tx.Model(&model.Post{}).Where("id = ?", postID.UUID()).Update("cover_image", fileB.URL()).Error)

		// 在 ReconcileAll 扫描捕获旧值 A 之后、进入对账写事务之前提交该在途事务
		// 注意：其 media_references.updated_at 早于 ReconcileAll.startedAt，靠 pg_visible_in_snapshot 捕获！
		refRepo.reconcileBeforeApply = func() {
			require.NoError(t, tx.Commit().Error)
		}

		audit, err := refRepo.ReconcileAll(ctx)
		require.NoError(t, err)
		assert.Equal(t, domainupload.AuditStatusCompleted, audit.Status)

		storedA, err := files.FindByID(ctx, fileAID)
		require.NoError(t, err)
		storedB, err := files.FindByID(ctx, fileBID)
		require.NoError(t, err)
		assert.Equal(t, 0, storedA.RefCount(), "陈旧扫描不得复活已替换的旧封面 A")
		assert.Equal(t, 1, storedB.RefCount(), "跨快照在途事务提交的新引用 B 必须保留")
	})

	t.Run("同名原始文件名与URL不会误判歧义导致候选保护失效", func(t *testing.T) {
		db := setupIntegrationDB(t)
		ctx := context.Background()
		ownerID := preseedAuthor(t, db)
		files := NewFileRepository(db)
		refRepo := NewMediaReferenceRepository(db, "/uploads/")

		fileID := domainshared.NewID()
		f, err := domainupload.NewFile(fileID, ownerID, domainupload.PurposePost, "unique-legacy.webp", "/tmp/unique-legacy.webp", "/uploads/post/2026/01/01/unique-legacy.webp", 1024, "image/webp", "hash-ul")
		require.NoError(t, err)
		require.NoError(t, files.Save(ctx, f))

		require.NoError(t, db.Create(&model.Post{
			ID:        domainshared.NewID().UUID(),
			Title:     "旧路径引用文章",
			Slug:      "legacy-basename-post",
			ContentMD: "![旧图](https://cdn.example.com/uploads/old-dir/unique-legacy.webp)",
			Status:    "published",
			AuthorID:  ownerID.UUID(),
		}).Error)

		audit, err := refRepo.ReconcileAll(ctx)
		require.NoError(t, err)
		assert.Equal(t, domainupload.AuditStatusCompleted, audit.Status)

		unresolved, err := refRepo.ListUnresolvedByFileID(ctx, fileID)
		require.NoError(t, err)
		require.Len(t, unresolved, 1, "同一文件的 URL 与 OriginalName 共享 basename 时应唯一命中候选")

		blocked, err := refRepo.SoftDeleteIfUnreferenced(ctx, fileID, nil)
		require.Error(t, err)
		require.NotNil(t, blocked, "命中唯一未归一候选时必须拦截软删")
	})

	t.Run("项目公告与系列更新在引用同步失败时整事务回滚", func(t *testing.T) {
		db := setupIntegrationDB(t)
		ctx := context.Background()
		ownerID := preseedAuthor(t, db)
		files := NewFileRepository(db)
		refRepo := NewMediaReferenceRepository(db, "/uploads/")

		mkFile := func(name, url, hash string) *domainupload.File {
			id := domainshared.NewID()
			f, err := domainupload.NewFile(id, ownerID, domainupload.PurposeMaterial, name, "/tmp/"+name, url, 1024, "image/webp", hash)
			require.NoError(t, err)
			require.NoError(t, files.Save(ctx, f))
			return f
		}

		projOld := mkFile("proj-old.webp", "/uploads/material/2026/01/01/proj-old.webp", "hash-po")
		annOld := mkFile("ann-old.webp", "/uploads/material/2026/01/01/ann-old.webp", "hash-ao")
		seriesOld := mkFile("series-old.webp", "/uploads/material/2026/01/01/series-old.webp", "hash-so")
		deletedFile := mkFile("race-deleted.webp", "/uploads/material/2026/01/01/race-deleted.webp", "hash-rd")

		// 先完成核对，再将 deletedFile 软删，模拟更新与删除竞态后同步被拒绝。
		_, err := refRepo.ReconcileAll(ctx)
		require.NoError(t, err)
		blocked, err := refRepo.SoftDeleteIfUnreferenced(ctx, deletedFile.ID(), nil)
		require.NoError(t, err)
		assert.Nil(t, blocked)

		// 1. Project
		projRepo := NewProjectRepository(db)
		projSvc := appproj.NewService(projRepo).WithUnitOfWork(NewProjectUnitOfWork(db)).WithMediaRefs(refRepo)
		require.NoError(t, projSvc.Create(ctx, appproj.CreateInput{
			Title:       "旧项目",
			Slug:        "old-project",
			Description: "旧简介",
			ImageURL:    projOld.URL(),
		}))
		pBefore, err := projRepo.FindBySlug(ctx, "old-project")
		require.NoError(t, err)
		err = projSvc.Update(ctx, pBefore.ID().String(), appproj.UpdateInput{
			Title:       "新项目",
			Description: "新简介",
			ImageURL:    deletedFile.URL(),
		})
		require.ErrorIs(t, err, domainupload.ErrFileAlreadyDeleted)
		pAfter, err := projRepo.FindByID(ctx, pBefore.ID())
		require.NoError(t, err)
		assert.Equal(t, "旧项目", pAfter.Title())
		assert.Equal(t, projOld.URL(), pAfter.ImageURL())
		storedProjOld, err := files.FindByID(ctx, projOld.ID())
		require.NoError(t, err)
		assert.Equal(t, 1, storedProjOld.RefCount())

		// 2. Announcement
		noopBus := appshared.NoopEventBus{}
		annRepo := NewAnnouncementRepository(db)
		annSvc := appann.NewService(annRepo, noopBus).WithUnitOfWork(NewAnnouncementUnitOfWork(db)).WithMediaRefs(refRepo)
		annID, err := annSvc.Create(ctx, appann.CreateInput{
			Title:      "旧公告",
			Content:    "旧正文",
			Type:       domainann.SeverityInfo,
			CoverImage: annOld.URL(),
		})
		require.NoError(t, err)
		err = annSvc.Update(ctx, appann.UpdateInput{
			ID:         annID,
			Title:      "新公告",
			Content:    "新正文",
			Type:       domainann.SeverityInfo,
			CoverImage: deletedFile.URL(),
		})
		require.ErrorIs(t, err, domainupload.ErrFileAlreadyDeleted)
		aAfter, err := annRepo.FindByID(ctx, annID)
		require.NoError(t, err)
		assert.Equal(t, "旧公告", aAfter.Title())
		assert.Equal(t, annOld.URL(), aAfter.CoverImage())
		storedAnnOld, err := files.FindByID(ctx, annOld.ID())
		require.NoError(t, err)
		assert.Equal(t, 1, storedAnnOld.RefCount())

		// 3. Series
		seriesRepo := NewSeriesRepository(db)
		seriesSvc := appseries.NewService(seriesRepo, noopBus).WithUnitOfWork(NewSeriesUnitOfWork(db)).WithMediaRefs(refRepo)
		createdSeries, err := seriesSvc.Create(ctx, appseries.CreateInput{
			UserID:      ownerID.String(),
			Title:       "旧系列",
			Slug:        "old-series",
			Description: "旧简介",
			CoverImage:  seriesOld.URL(),
		})
		require.NoError(t, err)
		newTitle := "新系列"
		badCover := deletedFile.URL()
		_, err = seriesSvc.Update(ctx, createdSeries.ID, appseries.UpdateInput{
			UserID:     ownerID.String(),
			Title:      &newTitle,
			CoverImage: &badCover,
		})
		require.ErrorIs(t, err, domainupload.ErrFileAlreadyDeleted)
		sAfter, err := seriesRepo.FindByID(ctx, domainshared.MustParseID(createdSeries.ID))
		require.NoError(t, err)
		assert.Equal(t, "旧系列", sAfter.Title())
		assert.Equal(t, seriesOld.URL(), sAfter.CoverImage())
		storedSeriesOld, err := files.FindByID(ctx, seriesOld.ID())
		require.NoError(t, err)
		assert.Equal(t, 1, storedSeriesOld.RefCount())
	})
}
