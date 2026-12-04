package gorm

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	appresume "violet-api/internal/application/resume"
	domainresume "violet-api/internal/domain/resume"
)

func resumeService(db *gorm.DB) *appresume.Service {
	return appresume.NewService(NewResumeRepository(db), NewResumeRevisionRepository(db), NewResumeUnitOfWork(db), NewUserRepository(db), NewSettingsStore(db), nil)
}

func TestResumeCreationQuotaIntegration(t *testing.T) {
	db := setupIntegrationDB(t)
	owner, other := preseedAuthor(t, db).String(), preseedAuthor(t, db).String()
	svc := resumeService(db)
	ctx := context.Background()
	_, err := svc.AdminUpdateSettings(ctx, appresume.UpdateAdminSettingsInput{MaxPerUser: new(2)})
	require.NoError(t, err)
	source, err := svc.Create(ctx, appresume.CreateInput{OwnerID: owner, Title: "源简历"})
	require.NoError(t, err)
	backup, err := svc.ExportJSON(ctx, owner, source.ID, "draft")
	require.NoError(t, err)

	// 用独立数据库会话持有该用户的行锁，三类请求一起争最后一份配额；另一个用户不必等待。
	lock := db.Begin()
	require.NoError(t, lock.Error)
	defer lock.Rollback()
	var holder int
	require.NoError(t, lock.Raw("SELECT pg_backend_pid()").Scan(&holder).Error)
	require.NoError(t, lock.Exec("SELECT id FROM users WHERE id = ? FOR NO KEY UPDATE", owner).Error)
	start := make(chan struct{})
	const competitors = 9
	results := make(chan error, competitors)
	for i := range competitors {
		go func() {
			<-start
			var err error
			switch i % 3 {
			case 0:
				_, err = svc.Create(ctx, appresume.CreateInput{OwnerID: owner})
			case 1:
				_, err = svc.Clone(ctx, owner, source.ID, "副本")
			case 2:
				_, err = svc.ImportJSON(ctx, owner, backup)
			}
			results <- err
		}()
	}
	close(start)
	// 等到至少一个请求确实在数据库内等待该用户，才提交另一位用户的创建。
	require.Eventually(t, func() bool {
		var blocked int
		err := db.Raw(`SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND ? = ANY(pg_blocking_pids(pid))`, holder).Scan(&blocked).Error
		return err == nil && blocked >= 1
	}, 3*time.Second, 10*time.Millisecond)
	otherCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	_, err = svc.Create(otherCtx, appresume.CreateInput{OwnerID: other})
	require.NoError(t, err, "同一用户积压的创建不应阻塞其他用户")
	require.NoError(t, lock.Commit().Error)
	created := 0
	for range competitors {
		switch err := <-results; {
		case err == nil:
			created++
		case !errors.Is(err, domainresume.ErrQuotaExceeded):
			t.Fatalf("竞争失败应保留配额错误，得到 %v", err)
		}
	}
	require.Equal(t, 1, created)
	quota, err := svc.GetMyQuota(ctx, owner)
	require.NoError(t, err)
	require.Equal(t, int64(2), quota.Count)
}
