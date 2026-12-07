package moderation_test

import (
	"context"
	"errors"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	appmod "violet-api/internal/application/moderation"
	domain "violet-api/internal/domain/moderation"
	"violet-api/internal/domain/shared"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func newTestService(t *testing.T) *appmod.Service {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "mod_svc.db")), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ModerationScenePolicy{}, &model.ModerationTerm{}, &model.ModerationBlacklist{}))
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})
	return appmod.NewService(context.Background(), gormrepo.NewModerationRepository(db), nil)
}

func TestService_HotReloadImportExportAndResetBuiltin(t *testing.T) {
	ctx := context.Background()
	svc := newTestService(t)

	// 1. 恢复内置种子后立即可在 Check 中生效
	resetRes, err := svc.ResetBuiltinTerms(ctx)
	require.NoError(t, err)
	assert.Equal(t, len(domain.BuiltinTerms()), resetRes.Created)

	d1, err := svc.Check(ctx, domain.CheckInput{
		Scene:  domain.SceneComment,
		Fields: map[string]string{"body": "需要办证刻章找我"},
	})
	require.NoError(t, err)
	assert.Equal(t, domain.ActionReview, d1.Action)

	// 2. TXT 批量导入新词（带注释和重复行）并热生效
	imp, err := svc.ImportTerms(ctx, appmod.ImportTermsInput{
		Format:          "txt",
		Content:         "# 注释行\n推广返利\n推广返利\n",
		DefaultKind:     domain.TermKindWord,
		DefaultCategory: domain.CategoryAd,
		DefaultSeverity: domain.SeverityBlock,
	})
	require.NoError(t, err)
	assert.Equal(t, 1, imp.Created)
	assert.Equal(t, 1, imp.Skipped)

	d2, err := svc.Check(ctx, domain.CheckInput{
		Scene:  domain.SceneComment,
		Fields: map[string]string{"body": "点我领取推广返利"},
	})
	require.NoError(t, err)
	assert.Equal(t, domain.ActionBlock, d2.Action)

	// 3. CSV 导入含非法正则时跳过报错行，合法行照常导入
	csvRes, err := svc.ImportTerms(ctx, appmod.ImportTermsInput{
		Format: "csv",
		Content: "kind,pattern,category,severity,note\n" +
			"whitelist,推广返利测试文档,custom,none,技术文档白名单\n" +
			"regex,[invalid-regex,ad,review,坏正则\n",
	})
	require.NoError(t, err)
	assert.Equal(t, 1, csvRes.Created)
	assert.Equal(t, 1, csvRes.Skipped)
	assert.Len(t, csvRes.Errors, 1)

	// 白名单词立即可放行
	d3, err := svc.Check(ctx, domain.CheckInput{
		Scene:  domain.SceneComment,
		Fields: map[string]string{"body": "阅读推广返利测试文档"},
	})
	require.NoError(t, err)
	assert.Equal(t, domain.ActionAllow, d3.Action)

	// 4. 导出 CSV
	csvOut, contentType, err := svc.ExportTerms(ctx, "csv", domain.TermFilter{})
	require.NoError(t, err)
	assert.Contains(t, contentType, "text/csv")
	assert.Contains(t, csvOut, "推广返利测试文档")
}

func TestService_CSVRestoresDisabledTermsAndProvenance(t *testing.T) {
	ctx := context.Background()
	original, restored := newTestService(t), newTestService(t)
	header := "kind,pattern,category,severity,note,enabled,source\n"
	rows := "word,样张,custom,block,\"示例,非正式\",false,builtin\n" +
		"word,校对,custom,review,,true,custom\n"
	input := func(content string) appmod.ImportTermsInput {
		return appmod.ImportTermsInput{Format: "csv", Content: content}
	}
	created, err := original.ImportTerms(ctx, input(header+rows))
	require.NoError(t, err)
	require.Equal(t, 2, created.Created)
	exported, _, err := original.ExportTerms(ctx, "csv", domain.TermFilter{})
	require.NoError(t, err)

	// 目标已有不同来源的同名规则，另一条需要新建。
	_, err = restored.ImportTerms(ctx, input("word,校对,custom,block,旧备注,false,builtin"))
	require.NoError(t, err)
	result, err := restored.ImportTerms(ctx, input(exported))
	require.NoError(t, err)
	assert.Equal(t, 1, result.Created)
	assert.Equal(t, 1, result.Updated)
	assert.Empty(t, result.Errors)

	for _, tc := range []struct {
		pattern string
		source  domain.TermSource
		enabled bool
		note    string
		action  domain.Action
	}{
		{"样张", domain.SourceBuiltin, false, "示例,非正式", domain.ActionAllow},
		{"校对", domain.SourceCustom, true, "", domain.ActionReview},
	} {
		terms, err := restored.ListTerms(ctx, domain.TermFilter{Query: tc.pattern})
		require.NoError(t, err)
		require.Len(t, terms, 1)
		assert.Equal(t, tc.source, terms[0].Source)
		assert.Equal(t, tc.enabled, terms[0].Enabled)
		assert.Equal(t, tc.note, terms[0].Note)
		d, err := restored.Check(ctx, domain.CheckInput{Scene: domain.SceneComment, Fields: map[string]string{"body": tc.pattern}})
		require.NoError(t, err)
		assert.Equal(t, tc.action, d.Action)
	}

	result, err = restored.ImportTerms(ctx, input("word,样张,custom,review,传统五列\n"+
		"word,空开关,custom,review,,,custom\n"+
		"word,错开关,custom,review,,unknown,custom\n"+
		"word,错来源,custom,review,,true,other\n"+
		"word,空来源,custom,review,,true,\n"))
	require.NoError(t, err)
	assert.Equal(t, 1, result.Updated)
	assert.Zero(t, result.Created)
	assert.Equal(t, 4, result.Skipped)
	assert.Len(t, result.Errors, 4)
	terms, err := restored.ListTerms(ctx, domain.TermFilter{Query: "样张"})
	require.NoError(t, err)
	require.Len(t, terms, 1)
	assert.True(t, terms[0].Enabled)
	assert.Equal(t, domain.SourceBuiltin, terms[0].Source)

	result, err = restored.ImportTerms(ctx, input(exported))
	require.NoError(t, err)
	require.Equal(t, 2, result.Updated)
	decision, err := restored.Check(ctx, domain.CheckInput{Scene: domain.SceneComment, Fields: map[string]string{"body": "样张"}})
	require.NoError(t, err)
	assert.Equal(t, domain.ActionAllow, decision.Action)
}

type fakeReloadNotifier struct {
	published    atomic.Int32
	attempts     atomic.Int32
	subscribeFn  func(attempt int32) error
	onSubscribed func()
	ch           chan struct{}
}

func (f *fakeReloadNotifier) Publish(_ context.Context) error {
	f.published.Add(1)
	return nil
}

func (f *fakeReloadNotifier) Subscribe(ctx context.Context, onReload func()) error {
	attempt := f.attempts.Add(1)
	if f.subscribeFn != nil {
		if err := f.subscribeFn(attempt); err != nil {
			return err
		}
	}
	if f.onSubscribed != nil {
		f.onSubscribed()
	}
	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case _, ok := <-f.ch:
				if !ok {
					return
				}
				onReload()
			}
		}
	}()
	return nil
}

type orderRecordingRepo struct {
	domain.Repository
	onFirstRead func()
	readOnce    atomic.Bool
}

func (r *orderRecordingRepo) ListScenePolicies(ctx context.Context) ([]domain.ScenePolicy, error) {
	if r.onFirstRead != nil && r.readOnce.CompareAndSwap(false, true) {
		r.onFirstRead()
	}
	return r.Repository.ListScenePolicies(ctx)
}

func TestService_SubscribesBeforeLoadingInitialSnapshot(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "mod_order.db")), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ModerationScenePolicy{}, &model.ModerationTerm{}, &model.ModerationBlacklist{}))
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})

	var order []string
	repo := &orderRecordingRepo{
		Repository: gormrepo.NewModerationRepository(db),
		onFirstRead: func() {
			order = append(order, "initial_reload")
		},
	}
	notifier := &fakeReloadNotifier{
		ch: make(chan struct{}, 1),
		onSubscribed: func() {
			order = append(order, "subscribe_confirmed")
		},
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	_ = appmod.NewService(ctx, repo, notifier)
	assert.Equal(t, []string{"subscribe_confirmed", "initial_reload"}, order, "必须先确认订阅就绪再加载初始快照")
}

func TestService_UsesReloadNotifierPortForPublishAndSubscribe(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "mod_notifier.db")), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ModerationScenePolicy{}, &model.ModerationTerm{}, &model.ModerationBlacklist{}))
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})

	repo := gormrepo.NewModerationRepository(db)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	notifierA := &fakeReloadNotifier{ch: make(chan struct{}, 1)}
	notifierB := &fakeReloadNotifier{ch: make(chan struct{}, 1)}
	svcA := appmod.NewService(ctx, repo, notifierA)
	svcB := appmod.NewService(ctx, repo, notifierB)

	// 实例 A 新增词条后应通过端口广播一次，不直接耦合 Redis
	_, err = svcA.CreateTerm(ctx, appmod.CreateTermInput{
		Kind:     domain.TermKindWord,
		Pattern:  "跨实例热刷词",
		Category: domain.CategoryAd,
		Severity: domain.SeverityBlock,
	})
	require.NoError(t, err)
	assert.Equal(t, int32(1), notifierA.published.Load())

	// 模拟广播到达实例 B，实例 B 自动刷新快照并拦截该词
	notifierB.ch <- struct{}{}
	require.Eventually(t, func() bool {
		d, checkErr := svcB.Check(ctx, domain.CheckInput{
			Scene:  domain.SceneComment,
			Fields: map[string]string{"body": "包含跨实例热刷词的内容"},
		})
		return checkErr == nil && d.Action == domain.ActionBlock
	}, 2*time.Second, 10*time.Millisecond)
}

type blockingReloadRepo struct {
	domain.Repository
	listTermsCalls   atomic.Int32
	inFirstReload    atomic.Bool
	overlapped       atomic.Bool
	firstReadStarted chan struct{}
	releaseFirstRead chan struct{}
}

func (r *blockingReloadRepo) ListTerms(ctx context.Context, filter domain.TermFilter) ([]domain.Term, error) {
	terms, err := r.Repository.ListTerms(ctx, filter)
	call := r.listTermsCalls.Add(1)
	if call == 1 {
		r.inFirstReload.Store(true)
		close(r.firstReadStarted)
		<-r.releaseFirstRead
		r.inFirstReload.Store(false)
		return terms, err
	}
	if r.inFirstReload.Load() {
		r.overlapped.Store(true)
	}
	return terms, err
}

func TestService_SerializesStartupAndNotificationReloads(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "mod_serialize.db")), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ModerationScenePolicy{}, &model.ModerationTerm{}, &model.ModerationBlacklist{}))
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})

	baseRepo := gormrepo.NewModerationRepository(db)
	repo := &blockingReloadRepo{
		Repository:       baseRepo,
		firstReadStarted: make(chan struct{}),
		releaseFirstRead: make(chan struct{}),
	}
	notifier := &fakeReloadNotifier{ch: make(chan struct{}, 1)}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	svcCh := make(chan *appmod.Service, 1)
	go func() {
		svcCh <- appmod.NewService(ctx, repo, notifier)
	}()

	<-repo.firstReadStarted

	// 初始 Reload 已读出旧词库但尚未写回快照；此时其他实例写入新词并广播刷新。
	newTerm := domain.Term{
		ID:       shared.NewID(),
		Kind:     domain.TermKindWord,
		Pattern:  "启动竞态新词",
		Category: domain.CategoryAd,
		Severity: domain.SeverityBlock,
		Enabled:  true,
		Source:   domain.SourceCustom,
	}
	require.NoError(t, newTerm.NormalizeAndValidate())
	_, err = baseRepo.SaveTerm(ctx, newTerm)
	require.NoError(t, err)

	notifier.ch <- struct{}{}
	// 给订阅回调调度窗口，确认其被 reloadMu 阻塞而不会抢先并发读取。
	time.Sleep(30 * time.Millisecond)
	assert.Equal(t, int32(1), repo.listTermsCalls.Load(), "广播 Reload 必须等待初始 Reload 释放锁")

	close(repo.releaseFirstRead)
	svc := <-svcCh

	require.Eventually(t, func() bool {
		return repo.listTermsCalls.Load() >= 2
	}, 2*time.Second, 10*time.Millisecond)
	assert.False(t, repo.overlapped.Load(), "初始 Reload 与广播 Reload 不得并发重叠")

	d, err := svc.Check(ctx, domain.CheckInput{
		Scene:  domain.SceneComment,
		Fields: map[string]string{"body": "包含启动竞态新词的内容"},
	})
	require.NoError(t, err)
	assert.Equal(t, domain.ActionBlock, d.Action, "慢速初始 Reload 不得用旧快照覆盖广播刷新结果")
}

func TestService_RetriesInitialSubscribeAndCatchesUpSnapshot(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "mod_retry.db")), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ModerationScenePolicy{}, &model.ModerationTerm{}, &model.ModerationBlacklist{}))
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})

	repo := gormrepo.NewModerationRepository(db)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	saveWord := func(pattern string) {
		t.Helper()
		term := domain.Term{
			ID:       shared.NewID(),
			Kind:     domain.TermKindWord,
			Pattern:  pattern,
			Category: domain.CategoryAd,
			Severity: domain.SeverityBlock,
			Enabled:  true,
			Source:   domain.SourceCustom,
		}
		require.NoError(t, term.NormalizeAndValidate())
		_, saveErr := repo.SaveTerm(ctx, term)
		require.NoError(t, saveErr)
	}
	saveWord("启动已有词")

	allowSubscribe := make(chan struct{})
	secondFailed := make(chan struct{})
	notifier := &fakeReloadNotifier{
		ch: make(chan struct{}, 1),
		subscribeFn: func(attempt int32) error {
			switch attempt {
			case 1:
				return errors.New("redis temporary error 1")
			case 2:
				close(secondFailed)
				return errors.New("redis temporary error 2")
			default:
				<-allowSubscribe
				return nil
			}
		},
	}

	svc := appmod.NewServiceWithRetryForTest(ctx, repo, notifier, 5*time.Millisecond, 15*time.Millisecond)

	// 即使首次订阅失败，初始快照仍应正常加载。
	d0, err := svc.Check(ctx, domain.CheckInput{
		Scene:  domain.SceneComment,
		Fields: map[string]string{"body": "包含启动已有词"},
	})
	require.NoError(t, err)
	assert.Equal(t, domain.ActionBlock, d0.Action)

	<-secondFailed

	// 在断链窗口内写入新词（不补发 Pub/Sub），恢复订阅后应通过补刷 Reload 生效。
	saveWord("断链窗口漏收词")
	close(allowSubscribe)

	require.Eventually(t, func() bool {
		d, checkErr := svc.Check(ctx, domain.CheckInput{
			Scene:  domain.SceneComment,
			Fields: map[string]string{"body": "包含断链窗口漏收词"},
		})
		return checkErr == nil && d.Action == domain.ActionBlock
	}, 2*time.Second, 10*time.Millisecond)
	assert.Equal(t, int32(3), notifier.attempts.Load())

	// 恢复订阅后，后续广播通知也能正常触发热刷新。
	saveWord("恢复后广播词")
	notifier.ch <- struct{}{}
	require.Eventually(t, func() bool {
		d, checkErr := svc.Check(ctx, domain.CheckInput{
			Scene:  domain.SceneComment,
			Fields: map[string]string{"body": "包含恢复后广播词"},
		})
		return checkErr == nil && d.Action == domain.ActionBlock
	}, 2*time.Second, 10*time.Millisecond)
}

func TestService_StopsSubscribeRetryWhenContextCanceled(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "mod_retry_cancel.db")), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ModerationScenePolicy{}, &model.ModerationTerm{}, &model.ModerationBlacklist{}))
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})

	repo := gormrepo.NewModerationRepository(db)
	ctx, cancel := context.WithCancel(context.Background())

	notifier := &fakeReloadNotifier{
		ch: make(chan struct{}, 1),
		subscribeFn: func(_ int32) error {
			return errors.New("redis down")
		},
	}

	_ = appmod.NewServiceWithRetryForTest(ctx, repo, notifier, 5*time.Millisecond, 10*time.Millisecond)
	require.Eventually(t, func() bool {
		return notifier.attempts.Load() >= 2
	}, time.Second, 5*time.Millisecond)

	cancel()
	time.Sleep(30 * time.Millisecond)
	afterCancel := notifier.attempts.Load()
	time.Sleep(40 * time.Millisecond)
	assert.Equal(t, afterCancel, notifier.attempts.Load(), "ctx 取消后应立即停止后台重订阅")
}
