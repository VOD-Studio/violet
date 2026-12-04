package resume

import (
	"context"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"

	appshared "violet-api/internal/application/shared"
	domainresume "violet-api/internal/domain/resume"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

type memSettingsStore struct {
	data map[string]string
}

func (m *memSettingsStore) GetAll(_ context.Context) (map[string]string, error) {
	cp := make(map[string]string, len(m.data))
	for k, v := range m.data {
		cp[k] = v
	}
	return cp, nil
}

func (m *memSettingsStore) Upsert(_ context.Context, key, value string) error {
	m.data[key] = value
	return nil
}

func (m *memSettingsStore) UpsertMany(_ context.Context, kvs map[string]string) error {
	for k, v := range kvs {
		m.data[k] = v
	}
	return nil
}

type memUserRepo struct {
	byID       map[shared.ID]*domainuser.User
	byUsername map[string]*domainuser.User
}

func (m *memUserRepo) FindByID(_ context.Context, id shared.ID) (*domainuser.User, error) {
	if u, ok := m.byID[id]; ok {
		return u, nil
	}
	return nil, domainuser.ErrNotFound
}

func (m *memUserRepo) FindByIDs(_ context.Context, ids []shared.ID) ([]*domainuser.User, error) {
	var out []*domainuser.User
	for _, id := range ids {
		if u, ok := m.byID[id]; ok {
			out = append(out, u)
		}
	}
	return out, nil
}

func (m *memUserRepo) FindByIDsForDisplay(ctx context.Context, ids []shared.ID) ([]*domainuser.User, error) {
	return m.FindByIDs(ctx, ids)
}

func (m *memUserRepo) FindByEmail(_ context.Context, _ domainuser.Email) (*domainuser.User, error) {
	return nil, domainuser.ErrNotFound
}

func (m *memUserRepo) FindByUsername(_ context.Context, username domainuser.Username) (*domainuser.User, error) {
	if u, ok := m.byUsername[username.String()]; ok {
		return u, nil
	}
	return nil, domainuser.ErrNotFound
}

func (m *memUserRepo) FindByGoogleID(_ context.Context, _ string) (*domainuser.User, error) {
	return nil, domainuser.ErrNotFound
}

func (m *memUserRepo) FindByGithubID(_ context.Context, _ string) (*domainuser.User, error) {
	return nil, domainuser.ErrNotFound
}

func (m *memUserRepo) ExistsByEmail(_ context.Context, _ domainuser.Email) (bool, error) {
	return false, nil
}

func (m *memUserRepo) ExistsByUsername(_ context.Context, _ domainuser.Username) (bool, error) {
	return false, nil
}

func (m *memUserRepo) Save(_ context.Context, _ *domainuser.User) error { return nil }
func (m *memUserRepo) Delete(_ context.Context, _ shared.ID) error      { return nil }
func (m *memUserRepo) Count(_ context.Context) (int64, error)           { return int64(len(m.byID)), nil }

type recordingEventBus struct {
	events []shared.DomainEvent
}

func (b *recordingEventBus) Publish(_ context.Context, events []shared.DomainEvent) error {
	b.events = append(b.events, events...)
	return nil
}

func (b *recordingEventBus) Subscribe(_ string, _ appshared.EventHandler) {}

func newTestUser(t *testing.T, uname, emailStr string) *domainuser.User {
	t.Helper()
	email, err := domainuser.ParseEmail(emailStr)
	require.NoError(t, err)
	username, err := domainuser.ParseUsername(uname)
	require.NoError(t, err)
	return domainuser.NewUser(shared.NewID(), email, username, domainuser.PasswordHash{})
}

func setupResumeService(t *testing.T, owners ...*domainuser.User) (*Service, *memSettingsStore, *recordingEventBus) {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.Resume{}, &model.ResumeRevision{}))
	require.NoError(t, db.Exec("CREATE TABLE users (id TEXT PRIMARY KEY)").Error)

	repo := gormrepo.NewResumeRepository(db)
	revRepo := gormrepo.NewResumeRevisionRepository(db)
	uow := gormrepo.NewResumeUnitOfWork(db)
	users := &memUserRepo{
		byID:       map[shared.ID]*domainuser.User{},
		byUsername: map[string]*domainuser.User{},
	}
	for _, u := range owners {
		require.NoError(t, db.Exec("INSERT INTO users (id) VALUES (?)", u.GetID().String()).Error)
		users.byID[u.GetID()] = u
		users.byUsername[u.Username().String()] = u
	}
	settings := &memSettingsStore{data: map[string]string{}}
	bus := &recordingEventBus{}
	svc := NewService(repo, revRepo, uow, users, settings, bus)
	return svc, settings, bus
}

func TestResumeServiceFullFlow(t *testing.T) {
	ctx := context.Background()

	alice := newTestUser(t, "alice", "alice@example.com")
	bob := newTestUser(t, "bob", "bob@example.com")
	svc, settings, bus := setupResumeService(t, alice, bob)

	// 配额校验与新建空白简历预填姓名
	settings.data[domainresume.SettingKeyMaxPerUser] = "2"
	quotaBefore, err := svc.GetMyQuota(ctx, alice.GetID().String())
	require.NoError(t, err)
	assert.Equal(t, int64(0), quotaBefore.Count)
	assert.Equal(t, 2, quotaBefore.MaxPerUser)

	created, err := svc.Create(ctx, CreateInput{OwnerID: alice.GetID().String(), Title: "后端主简历"})
	require.NoError(t, err)
	assert.Equal(t, int64(1), created.Version)
	assert.Equal(t, "alice", created.DraftDoc.Basics.Name, "新建空白简历应从个人资料预填姓名")

	quotaAfter, err := svc.GetMyQuota(ctx, alice.GetID().String())
	require.NoError(t, err)
	assert.Equal(t, int64(1), quotaAfter.Count)

	// 跨用户隔离：Bob 无法读取或修改 Alice 的简历
	_, err = svc.GetMine(ctx, bob.GetID().String(), created.ID)
	assert.ErrorIs(t, err, domainresume.ErrNotFound)

	// 编辑并发布
	doc := created.DraftDoc
	doc.Basics.Name = "Alice"
	doc.Basics.Phone = "13811112222"
	doc.Basics.Email = "alice@example.com"
	doc.Basics.SummaryMD = "全栈工程师，熟悉 Go / React。"

	saved, err := svc.Save(ctx, SaveInput{
		OwnerID:         alice.GetID().String(),
		ResumeID:        created.ID,
		ExpectedVersion: created.Version,
		Title:           "后端主简历",
		Locale:          "zh-CN",
		TemplateID:      "classic-mono",
		ThemeConfig:     created.ThemeConfig,
		DraftDoc:        doc,
	})
	require.NoError(t, err)
	assert.Equal(t, int64(2), saved.Version)

	published, err := svc.Publish(ctx, PublishInput{
		OwnerID:         alice.GetID().String(),
		ResumeID:        created.ID,
		ExpectedVersion: saved.Version,
		Note:            "首版发布",
	})
	require.NoError(t, err)
	assert.True(t, published.IsPublished)

	// 设为公开主简历
	primary, err := svc.SetPrimary(ctx, SetPrimaryInput{
		OwnerID:         alice.GetID().String(),
		ResumeID:        created.ID,
		ExpectedVersion: published.Version,
		Enabled:         true,
	})
	require.NoError(t, err)
	assert.True(t, primary.IsPrimaryPublic)

	// 公开主简历不能直接删除
	err = svc.Delete(ctx, alice.GetID().String(), created.ID, primary.Version)
	assert.ErrorIs(t, err, domainresume.ErrCannotDeletePrimary)

	// 公开查看：验证服务端脱敏（手机号默认隐藏，邮箱可见）
	pubView, err := svc.GetPublicByUsername(ctx, "alice")
	require.NoError(t, err)
	assert.Equal(t, "Alice", pubView.Document.Basics.Name)
	assert.Empty(t, pubView.Document.Basics.Phone)
	assert.Equal(t, "alice@example.com", pubView.Document.Basics.Email)

	// 后台绑定站点默认 /resume 到 alice
	aliceName := "alice"
	_, err = svc.AdminUpdateSettings(ctx, UpdateAdminSettingsInput{DefaultUsername: &aliceName})
	require.NoError(t, err)

	sitePub, err := svc.GetSiteDefaultPublic(ctx)
	require.NoError(t, err)
	assert.Equal(t, created.ID, sitePub.ID)

	// JSON 导出与导入（占满配额 2 份）
	exported, err := svc.ExportJSON(ctx, alice.GetID().String(), created.ID, "published")
	require.NoError(t, err)
	imported, err := svc.ImportJSON(ctx, alice.GetID().String(), exported)
	require.NoError(t, err)
	assert.NotEqual(t, created.ID, imported.ID)

	// 超出配额 2 份被拦截
	_, err = svc.Create(ctx, CreateInput{OwnerID: alice.GetID().String(), Title: "第三份"})
	assert.ErrorIs(t, err, domainresume.ErrQuotaExceeded)

	// 历史版本列表与恢复
	revs, err := svc.ListRevisions(ctx, alice.GetID().String(), created.ID)
	require.NoError(t, err)
	require.Len(t, revs, 1)

	restored, err := svc.RestoreRevision(ctx, alice.GetID().String(), created.ID, revs[0].ID, primary.Version)
	require.NoError(t, err)
	assert.Equal(t, primary.Version+1, restored.Version)

	// 管理员更新配置与下架分别产生审计事件，且下架后公开入口不可见
	require.NoError(t, svc.AdminUnpublish(ctx, created.ID, "测试治理下架"))
	assert.Len(t, bus.events, 2)
	_, okSettings := bus.events[0].(domainresume.ResumeSettingsUpdated)
	_, okUnpub := bus.events[1].(domainresume.ResumeUnpublishedByAdmin)
	assert.True(t, okSettings)
	assert.True(t, okUnpub)
	_, err = svc.GetPublicByUsername(ctx, "alice")
	assert.ErrorIs(t, err, domainresume.ErrPublicNotFound)
}
