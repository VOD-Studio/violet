package resume

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"

	domainresume "violet-api/internal/domain/resume"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	"violet-api/internal/infrastructure/persistence/gorm/model"
	"violet-api/internal/infrastructure/resumepdf"
)

func TestShareServicePasscodePrivacyIsolationAndPDFCache(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:resume_share_test?mode=memory&cache=shared"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	require.NoError(t, db.AutoMigrate(
		&model.Resume{},
		&model.ResumeRevision{},
		&model.ResumePDFExport{},
		&model.ResumeShareLink{},
	))
	require.NoError(t, db.Exec("CREATE TABLE users (id TEXT PRIMARY KEY)").Error)

	repo := gormrepo.NewResumeRepository(db)
	revRepo := gormrepo.NewResumeRevisionRepository(db)
	pdfRepo := gormrepo.NewResumePDFExportRepository(db)
	shareRepo := gormrepo.NewResumeShareLinkRepository(db)
	uow := gormrepo.NewResumeUnitOfWork(db)
	users := &memUserRepo{
		byID:       map[shared.ID]*domainuser.User{},
		byUsername: map[string]*domainuser.User{},
	}
	settings := &memSettingsStore{data: map[string]string{}}

	svc := NewService(repo, revRepo, uow, users, settings, &recordingEventBus{})
	svc.SetShareLinkRepository(shareRepo)

	shareSvc := NewShareService(repo, shareRepo, users, []byte("test-signing-key-32-bytes-minimum!!"))

	renderer := &stubPDFRenderer{configured: true}
	storage := resumepdf.NewDiskStorage(t.TempDir())
	exportSvc := NewExportService(repo, pdfRepo, users, settings, renderer, storage, stubAvatarInliner{}, NewRedisRenderRateLimiter(nil), 30)
	exportSvc.SetShareLinkRepository(shareRepo)

	alice := newTestUser(t, "alice_share", "alice_share@example.com")
	require.NoError(t, db.Exec("INSERT INTO users (id) VALUES (?)", alice.GetID().String()).Error)
	users.byID[alice.GetID()] = alice
	users.byUsername["alice_share"] = alice

	ctx := context.Background()
	created, err := svc.Create(ctx, CreateInput{OwnerID: alice.GetID().String(), Title: "Go 架构师简历"})
	require.NoError(t, err)

	// 未发布前不允许签发短链。
	_, err = shareSvc.CreateShare(ctx, CreateShareInput{
		OwnerID: alice.GetID().String(), ResumeID: created.ID, Label: "未发布拦截",
	})
	assert.ErrorIs(t, err, domainresume.ErrShareNotPublished)

	// 完善字段并发布。
	doc := created.DraftDoc
	doc.Basics.Name = "张明远"
	doc.Basics.Email = "zmy@example.com"
	doc.Basics.Phone = "13800001234"
	doc.Basics.Wechat = "zmy_wx"
	doc.Basics.Location = "上海"
	doc.Basics.SummaryMD = "8 年 Go 与全栈架构经验"
	saved, err := svc.Save(ctx, SaveInput{
		OwnerID: alice.GetID().String(), ResumeID: created.ID, ExpectedVersion: created.Version,
		Title: "Go 架构师简历", Locale: "zh-CN", TemplateID: "editorial-split",
		ThemeConfig: created.ThemeConfig, DraftDoc: doc,
	})
	require.NoError(t, err)
	_, err = svc.Publish(ctx, PublishInput{
		OwnerID: alice.GetID().String(), ResumeID: created.ID, ExpectedVersion: saved.Version,
	})
	require.NoError(t, err)

	// 为同一份简历创建两条不同脱敏规则 + 访问码的独立短链。
	allowTrue := true
	allowFalse := false
	maskA := domainresume.PrivacyMask{
		HidePhone: true,
		HideEmail: false,
		Watermark: "仅供 A 公司面试",
	}
	maskB := domainresume.PrivacyMask{
		HidePhone: false,
		HideEmail: true,
		Watermark: "仅供 B 猎头",
	}
	expFuture := time.Now().UTC().Add(48 * time.Hour)

	shareA, err := shareSvc.CreateShare(ctx, CreateShareInput{
		OwnerID:     alice.GetID().String(),
		ResumeID:    created.ID,
		Label:       "A 公司技术面",
		Passcode:    "2026HR",
		PrivacyMask: &maskA,
		AllowPDF:    &allowTrue,
		ExpiresAt:   &expFuture,
	})
	require.NoError(t, err)
	assert.True(t, shareA.HasPasscode)
	assert.True(t, shareA.IsActive)
	assert.GreaterOrEqual(t, len(shareA.Token), 32)

	shareB, err := shareSvc.CreateShare(ctx, CreateShareInput{
		OwnerID:     alice.GetID().String(),
		ResumeID:    created.ID,
		Label:       "B 猎头无密码",
		PrivacyMask: &maskB,
		AllowPDF:    &allowFalse,
	})
	require.NoError(t, err)
	assert.False(t, shareB.HasPasscode)

	// ListMine 应汇总当前有效分享数（2 条）。
	mine, err := svc.ListMine(ctx, alice.GetID().String())
	require.NoError(t, err)
	require.Len(t, mine, 1)
	assert.Equal(t, int64(2), mine[0].ActiveShareCount)

	// 1. 访问码门禁：未验码前不泄露正文、姓名或允许导出 PDF。
	lockedView, err := shareSvc.GetSharedResume(ctx, shareA.Token, "")
	require.NoError(t, err)
	assert.True(t, lockedView.RequiresPasscode)
	assert.Equal(t, "A 公司技术面", lockedView.Label)
	assert.False(t, lockedView.AllowPDF)
	assert.Nil(t, lockedView.Resume)

	_, _, err = shareSvc.ResolveAuthorizedForPDF(ctx, shareA.Token, "")
	assert.ErrorIs(t, err, domainresume.ErrSharePasscodeRequired)

	// 2. 错误访问码被拒绝；正确访问码签发短期 HMAC 凭证并解锁。
	_, err = shareSvc.VerifySharedPasscode(ctx, shareA.Token, "wrong-code")
	assert.ErrorIs(t, err, domainresume.ErrSharePasscodeInvalid)

	cookieA, err := shareSvc.VerifySharedPasscode(ctx, shareA.Token, "2026HR")
	require.NoError(t, err)
	assert.NotEmpty(t, cookieA.Value)
	assert.Greater(t, cookieA.MaxAge, 0)

	unlockedA, err := shareSvc.GetSharedResume(ctx, shareA.Token, cookieA.Value)
	require.NoError(t, err)
	assert.False(t, unlockedA.RequiresPasscode)
	require.NotNil(t, unlockedA.Resume)
	assert.Equal(t, "zmy@example.com", unlockedA.Resume.Document.Basics.Email)
	assert.Empty(t, unlockedA.Resume.Document.Basics.Phone, "share A must mask phone")
	assert.Equal(t, "仅供 A 公司面试", unlockedA.Watermark)

	// 3. 无访问码短链 B 直接返回自身脱敏规则（放开手机、隐藏邮箱），且因 allow_pdf=false 禁止 PDF。
	viewB, err := shareSvc.GetSharedResume(ctx, shareB.Token, "")
	require.NoError(t, err)
	require.NotNil(t, viewB.Resume)
	assert.Equal(t, "13800001234", viewB.Resume.Document.Basics.Phone)
	assert.Empty(t, viewB.Resume.Document.Basics.Email, "share B must mask email")
	assert.False(t, viewB.AllowPDF)

	_, _, err = shareSvc.ResolveAuthorizedForPDF(ctx, shareB.Token, "")
	assert.ErrorIs(t, err, domainresume.ErrPDFNotAllowed)

	// 4. 短链 PDF 导出缓存按脱敏规则严格隔离：开启 B 的 allow_pdf 后，A 与 B 的缓存键绝不串用。
	linkA, resA, err := shareSvc.ResolveAuthorizedForPDF(ctx, shareA.Token, cookieA.Value)
	require.NoError(t, err)
	pdfA1, err := exportSvc.ExportSharedPDF(ctx, linkA, resA, "203.0.113.1", false)
	require.NoError(t, err)
	assert.False(t, pdfA1.CacheHit)

	// 再次导出 A 应命中缓存。
	pdfA2, err := exportSvc.ExportSharedPDF(ctx, linkA, resA, "203.0.113.1", false)
	require.NoError(t, err)
	assert.True(t, pdfA2.CacheHit)
	assert.Equal(t, pdfA1.CacheKey, pdfA2.CacheKey)

	// 开启 B 的 PDF 导出，导出 B 必须走不同缓存键（不能复用 A 的缓存）。
	_, err = shareSvc.UpdateShare(ctx, UpdateShareInput{
		OwnerID: alice.GetID().String(), ResumeID: created.ID, ShareID: shareB.ID,
		AllowPDF: &allowTrue,
	})
	require.NoError(t, err)
	linkB, resB, err := shareSvc.ResolveAuthorizedForPDF(ctx, shareB.Token, "")
	require.NoError(t, err)
	pdfB, err := exportSvc.ExportSharedPDF(ctx, linkB, resB, "203.0.113.2", false)
	require.NoError(t, err)
	assert.False(t, pdfB.CacheHit)
	assert.NotEqual(t, pdfA1.CacheKey, pdfB.CacheKey, "distinct privacy masks must produce distinct PDF cache keys")

	// 5. 修改访问码后，旧 Cookie 凭证应立即失效。
	newPass := "NEW9999"
	_, err = shareSvc.UpdateShare(ctx, UpdateShareInput{
		OwnerID: alice.GetID().String(), ResumeID: created.ID, ShareID: shareA.ID,
		Passcode: &newPass,
	})
	require.NoError(t, err)
	reLocked, err := shareSvc.GetSharedResume(ctx, shareA.Token, cookieA.Value)
	require.NoError(t, err)
	assert.True(t, reLocked.RequiresPasscode, "changing passcode must immediately invalidate old proof cookies")

	// 6. 校验统计计数写入数据库。
	sharesList, err := shareSvc.ListShares(ctx, alice.GetID().String(), created.ID)
	require.NoError(t, err)
	var foundA *ShareLinkDTO
	for i := range sharesList {
		if sharesList[i].ID == shareA.ID {
			foundA = &sharesList[i]
		}
	}
	require.NotNil(t, foundA)
	assert.Equal(t, int64(1), foundA.ViewCount)
	assert.Equal(t, int64(2), foundA.DownloadCount)
	assert.NotNil(t, foundA.LastAccessedAt)

	// 7. 吊销链接后访问/验码/下载统一返回 404（ErrShareNotFound）。
	require.NoError(t, shareSvc.RevokeShare(ctx, alice.GetID().String(), created.ID, shareA.ID))
	_, err = shareSvc.GetSharedResume(ctx, shareA.Token, cookieA.Value)
	assert.ErrorIs(t, err, domainresume.ErrShareNotFound)
	_, err = shareSvc.VerifySharedPasscode(ctx, shareA.Token, "NEW9999")
	assert.ErrorIs(t, err, domainresume.ErrShareNotFound)
	_, _, err = shareSvc.ResolveAuthorizedForPDF(ctx, shareA.Token, cookieA.Value)
	assert.ErrorIs(t, err, domainresume.ErrShareNotFound)

	// 8. 冻结展示态校验：修改工作稿模板与标题后未重新发布时，私密短链浏览与 PDF 导出必须继续使用已发布快照。
	detail, err := svc.GetMine(ctx, alice.GetID().String(), created.ID)
	require.NoError(t, err)
	_, err = svc.Save(ctx, SaveInput{
		OwnerID: alice.GetID().String(), ResumeID: created.ID, ExpectedVersion: detail.Version,
		Title: "未发布新标题", Locale: "en-US", TemplateID: "classic-mono",
		ThemeConfig: detail.ThemeConfig, DraftDoc: detail.DraftDoc,
	})
	require.NoError(t, err)
	viewBAfterDraftEdit, err := shareSvc.GetSharedResume(ctx, shareB.Token, "")
	require.NoError(t, err)
	require.NotNil(t, viewBAfterDraftEdit.Resume)
	assert.Equal(t, "Go 架构师简历", viewBAfterDraftEdit.Resume.Title)
	assert.Equal(t, "editorial-split", viewBAfterDraftEdit.Resume.TemplateID)

	// 9. 后台成员详情只返回元数据与只读短链统计；管理员下架公开简历时一并停用该简历全部私密短链。
	detail2, err := svc.GetMine(ctx, alice.GetID().String(), created.ID)
	require.NoError(t, err)
	_, err = svc.SetPrimary(ctx, SetPrimaryInput{
		OwnerID: alice.GetID().String(), ResumeID: created.ID, ExpectedVersion: detail2.Version,
		Enabled: true,
	})
	require.NoError(t, err)

	memberDetail, err := svc.AdminGetMemberDetail(ctx, alice.GetID().String())
	require.NoError(t, err)
	assert.Equal(t, "alice_share", memberDetail.Owner.Username)
	require.Len(t, memberDetail.Resumes, 1)
	assert.Equal(t, int64(1), memberDetail.ActiveShareCount)
	require.Len(t, memberDetail.ShareLinks, 2)
	for _, sm := range memberDetail.ShareLinks {
		assert.NotEqual(t, shareA.Token, sm.TokenPreview, "member detail must never expose raw share bearer token")
		assert.NotEqual(t, shareB.Token, sm.TokenPreview, "member detail must never expose raw share bearer token")
		assert.Contains(t, sm.TokenPreview, "••••")
	}

	// GetRendererHealth 应带回真实缓存文件数与字节数（前面已渲染 shareA 与 shareB 两份 PDF）。
	health := exportSvc.GetRendererHealth(ctx)
	assert.Equal(t, int64(2), health.CacheFileCount)
	assert.Greater(t, health.CacheTotalBytes, int64(0))

	// 下架公开简历后，尚存活的 shareB 也必须被联动停用，外部访问返回 404。
	require.NoError(t, svc.AdminUnpublish(ctx, created.ID, "测试合规下架"))
	_, err = shareSvc.GetSharedResume(ctx, shareB.Token, "")
	assert.ErrorIs(t, err, domainresume.ErrShareNotFound)
	memberDetailAfter, err := svc.AdminGetMemberDetail(ctx, alice.GetID().String())
	require.NoError(t, err)
	assert.Equal(t, int64(0), memberDetailAfter.ActiveShareCount)
}

type failingRevokeShareRepo struct {
	domainresume.ShareLinkRepository
	err error
}

func (f failingRevokeShareRepo) RevokeAllByResume(context.Context, shared.ID, time.Time) (int64, error) {
	return 0, f.err
}

type failingRevokeUnitOfWork struct {
	inner     *gormrepo.ResumeUnitOfWork
	revokeErr error
}

func (u failingRevokeUnitOfWork) WithinTransaction(
	ctx context.Context,
	fn func(ctx context.Context, repo domainresume.Repository, revRepo domainresume.RevisionRepository, shareRepo domainresume.ShareLinkRepository) error,
) error {
	return u.inner.WithinTransaction(ctx, func(txCtx context.Context, repo domainresume.Repository, revRepo domainresume.RevisionRepository, shareRepo domainresume.ShareLinkRepository) error {
		return fn(txCtx, repo, revRepo, failingRevokeShareRepo{ShareLinkRepository: shareRepo, err: u.revokeErr})
	})
}

func (u failingRevokeUnitOfWork) WithinCreationQuota(ctx context.Context, ownerID shared.ID, limit int, create func(domainresume.Repository) error) error {
	return u.inner.WithinCreationQuota(ctx, ownerID, limit, create)
}

func TestAdminUnpublish_RollsBackWhenShareRevocationFails(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:resume_admin_unpublish_rollback_test?mode=memory&cache=shared"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	require.NoError(t, db.AutoMigrate(
		&model.Resume{},
		&model.ResumeRevision{},
		&model.ResumeShareLink{},
	))
	require.NoError(t, db.Exec("CREATE TABLE users (id TEXT PRIMARY KEY)").Error)

	repo := gormrepo.NewResumeRepository(db)
	revRepo := gormrepo.NewResumeRevisionRepository(db)
	shareRepo := gormrepo.NewResumeShareLinkRepository(db)
	baseUOW := gormrepo.NewResumeUnitOfWork(db)
	users := &memUserRepo{
		byID:       map[shared.ID]*domainuser.User{},
		byUsername: map[string]*domainuser.User{},
	}
	settings := &memSettingsStore{data: map[string]string{}}
	bus := &recordingEventBus{}

	// 先正常创建、发布、设为公开主简历并签发一条私密短链。
	setupSvc := NewService(repo, revRepo, baseUOW, users, settings, bus)
	setupSvc.SetShareLinkRepository(shareRepo)
	shareSvc := NewShareService(repo, shareRepo, users, []byte("test-signing-key-32-bytes-minimum!!"))

	alice := newTestUser(t, "alice_rollback", "alice_rollback@example.com")
	require.NoError(t, db.Exec("INSERT INTO users (id) VALUES (?)", alice.GetID().String()).Error)
	users.byID[alice.GetID()] = alice
	users.byUsername["alice_rollback"] = alice

	ctx := context.Background()
	created, err := setupSvc.Create(ctx, CreateInput{OwnerID: alice.GetID().String(), Title: "回滚测试简历"})
	require.NoError(t, err)
	doc := created.DraftDoc
	doc.Basics.Name = "回滚测试用户"
	doc.Basics.SummaryMD = "用于验证管理员下架短链吊销失败时的事务回滚"
	saved, err := setupSvc.Save(ctx, SaveInput{
		OwnerID: alice.GetID().String(), ResumeID: created.ID, ExpectedVersion: created.Version,
		Title: "回滚测试简历", Locale: "zh-CN", TemplateID: created.TemplateID,
		ThemeConfig: created.ThemeConfig, DraftDoc: doc,
	})
	require.NoError(t, err)
	pub, err := setupSvc.Publish(ctx, PublishInput{OwnerID: alice.GetID().String(), ResumeID: created.ID, ExpectedVersion: saved.Version})
	require.NoError(t, err)
	_, err = setupSvc.SetPrimary(ctx, SetPrimaryInput{OwnerID: alice.GetID().String(), ResumeID: created.ID, ExpectedVersion: pub.Version, Enabled: true})
	require.NoError(t, err)
	share, err := shareSvc.CreateShare(ctx, CreateShareInput{OwnerID: alice.GetID().String(), ResumeID: created.ID, Label: "有效短链"})
	require.NoError(t, err)

	// 注入短链吊销失败的 UoW，执行 AdminUnpublish 必须返回错误并完整回滚简历下架与审计事件。
	failingSvc := NewService(repo, revRepo, failingRevokeUnitOfWork{inner: baseUOW, revokeErr: errors.New("db write failed")}, users, settings, bus)
	failingSvc.SetShareLinkRepository(shareRepo)
	err = failingSvc.AdminUnpublish(ctx, created.ID, "测试事务回滚")
	require.Error(t, err)

	after, err := setupSvc.GetMine(ctx, alice.GetID().String(), created.ID)
	require.NoError(t, err)
	assert.True(t, after.IsPublished, "resume must remain published when share revocation rolls back")
	assert.True(t, after.IsPrimaryPublic, "resume must remain primary public when share revocation rolls back")
	assert.Empty(t, bus.events, "must not publish takedown audit event when transaction rolls back")

	view, err := shareSvc.GetSharedResume(ctx, share.Token, "")
	require.NoError(t, err)
	assert.NotNil(t, view.Resume)
}
