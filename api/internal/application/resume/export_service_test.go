package resume

import (
	"context"
	"sync"
	"sync/atomic"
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

type stubPDFRenderer struct {
	configured bool
	delay      time.Duration
	calls      atomic.Int32
	lastAvatar string
	mu         sync.Mutex
}

func (s *stubPDFRenderer) IsConfigured() bool      { return s.configured }
func (s *stubPDFRenderer) RendererVersion() string { return "test-1.0" }
func (s *stubPDFRenderer) Render(_ context.Context, payload domainresume.PDFRenderPayload) (domainresume.PDFRenderResult, error) {
	if s.delay > 0 {
		time.Sleep(s.delay)
	}
	s.calls.Add(1)
	s.mu.Lock()
	s.lastAvatar = payload.Document.Basics.AvatarURL
	s.mu.Unlock()
	return domainresume.PDFRenderResult{
		Data:            []byte("%PDF-1.4\n%rendered"),
		PageCount:       2,
		RendererVersion: "test-1.0",
	}, nil
}
func (s *stubPDFRenderer) Health(_ context.Context) domainresume.RendererHealth {
	return domainresume.RendererHealth{Configured: s.configured, Healthy: s.configured, RendererVersion: "test-1.0"}
}
func (s *stubPDFRenderer) Restart(_ context.Context) error { return nil }

type stubAvatarInliner struct {
	result string
}

func (s stubAvatarInliner) Inline(_ context.Context, _ string) string { return s.result }

func TestExportServiceCacheSingleflightRateLimitAndPrivacy(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:resume_export_test?mode=memory&cache=shared"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	require.NoError(t, db.AutoMigrate(&model.Resume{}, &model.ResumeRevision{}, &model.ResumePDFExport{}))
	require.NoError(t, db.Exec("CREATE TABLE users (id TEXT PRIMARY KEY)").Error)

	repo := gormrepo.NewResumeRepository(db)
	revRepo := gormrepo.NewResumeRevisionRepository(db)
	pdfRepo := gormrepo.NewResumePDFExportRepository(db)
	uow := gormrepo.NewResumeUnitOfWork(db)
	users := &memUserRepo{
		byID:       map[shared.ID]*domainuser.User{},
		byUsername: map[string]*domainuser.User{},
	}
	settings := &memSettingsStore{data: map[string]string{}}
	svc := NewService(repo, revRepo, uow, users, settings, &recordingEventBus{})

	alice := newTestUser(t, "alice", "alice@example.com")
	require.NoError(t, db.Exec("INSERT INTO users (id) VALUES (?)", alice.GetID().String()).Error)
	users.byID[alice.GetID()] = alice
	users.byUsername["alice"] = alice

	created, err := svc.Create(context.Background(), CreateInput{OwnerID: alice.GetID().String(), Title: "后端工程师"})
	require.NoError(t, err)

	doc := created.DraftDoc
	doc.Basics.Name = "Alice"
	doc.Basics.Phone = "13800001111"
	doc.Basics.AvatarURL = "/uploads/avatars/a.png"
	doc.Basics.SummaryMD = "Go 后端架构师"
	saved, err := svc.Save(context.Background(), SaveInput{
		OwnerID: alice.GetID().String(), ResumeID: created.ID, ExpectedVersion: created.Version,
		Title: "后端工程师", Locale: "zh-CN", TemplateID: "classic-mono",
		ThemeConfig: created.ThemeConfig, DraftDoc: doc,
	})
	require.NoError(t, err)
	published, err := svc.Publish(context.Background(), PublishInput{
		OwnerID: alice.GetID().String(), ResumeID: created.ID, ExpectedVersion: saved.Version,
	})
	require.NoError(t, err)
	allow := true
	primary, err := svc.SetPrimary(context.Background(), SetPrimaryInput{
		OwnerID: alice.GetID().String(), ResumeID: created.ID, ExpectedVersion: published.Version,
		Enabled: true, PublicAllowPDF: &allow,
	})
	require.NoError(t, err)

	renderer := &stubPDFRenderer{configured: true, delay: 40 * time.Millisecond}
	storage := resumepdf.NewDiskStorage(t.TempDir())
	limiter := NewRedisRenderRateLimiter(nil)
	exportSvc := NewExportService(repo, pdfRepo, users, settings, renderer, storage, stubAvatarInliner{result: "data:image/png;base64,AAA"}, limiter, 30)

	// 1. 并发 5 次相同公开 PDF 导出应被 singleflight 合并为 1 次真实渲染
	var wg sync.WaitGroup
	results := make([]PDFDownloadResult, 5)
	errs := make([]error, 5)
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			results[idx], errs[idx] = exportSvc.ExportUserPublicPDF(context.Background(), "alice", "127.0.0.1", false)
		}(i)
	}
	wg.Wait()
	for i := 0; i < 5; i++ {
		require.NoError(t, errs[i])
		assert.Equal(t, 2, results[i].PageCount)
		assert.Equal(t, "Alice-后端工程师.pdf", results[i].Filename)
	}
	assert.Equal(t, int32(1), renderer.calls.Load(), "并发同键请求必须被 singleflight 合并")
	assert.Equal(t, "data:image/png;base64,AAA", renderer.lastAvatar, "头像应由后端内联为 data URI")

	// 2. 再次请求应直接命中磁盘缓存，不增加渲染次数也不耗尽匿名限流
	for i := 0; i < 6; i++ {
		hit, hErr := exportSvc.ExportUserPublicPDF(context.Background(), "alice", "127.0.0.1", false)
		require.NoError(t, hErr)
		assert.True(t, hit.CacheHit)
	}
	assert.Equal(t, int32(1), renderer.calls.Load(), "缓存命中不得触发重复渲染")

	// 3. 关闭公开 PDF 权限后返回 ErrPDFNotAllowed
	disallow := false
	_, err = svc.SetPrimary(context.Background(), SetPrimaryInput{
		OwnerID: alice.GetID().String(), ResumeID: created.ID, ExpectedVersion: primary.Version,
		Enabled: true, PublicAllowPDF: &disallow,
	})
	require.NoError(t, err)
	_, err = exportSvc.ExportUserPublicPDF(context.Background(), "alice", "127.0.0.1", false)
	assert.ErrorIs(t, err, domainresume.ErrPDFNotAllowed)

	// 4. 本人仍可导出工作稿 PDF
	mineRes, err := exportSvc.ExportMinePDF(context.Background(), alice.GetID().String(), created.ID, "draft")
	require.NoError(t, err)
	assert.True(t, mineRes.IsDraft)
	assert.Equal(t, "Alice-后端工程师-草稿.pdf", mineRes.Filename)

	// 5. 过期清理：把时间拨到 60 天后应清理全部缓存记录
	exportSvc.now = func() time.Time { return time.Now().UTC().Add(60 * 24 * time.Hour) }
	cleaned, err := exportSvc.CleanupExpiredPDFs(context.Background())
	require.NoError(t, err)
	assert.Equal(t, 2, cleaned)
}
