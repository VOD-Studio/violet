package gorm

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
)

// TestBotRepositoryIntegration_DisabledSurvivesColumnDefault 锁住一个只有真库能证的坑：
// chat_bots.enabled 带 DEFAULT TRUE，持久化模型上的 default tag 会让 GORM 建插跳过 false
// 零值，「创建即禁用」的 bot 于是被数据库默认值悄悄改成启用。
func TestBotRepositoryIntegration_DisabledSurvivesColumnDefault(t *testing.T) {
	db := setupIntegrationDB(t)
	repo := NewBotRepository(db)
	ctx := context.Background()
	userID := preseedAuthor(t, db)

	bot, err := domainchat.NewBot(domainshared.NewID(), userID, "archived", nil, time.Now())
	require.NoError(t, err)
	bot.Disable(time.Now())
	require.NoError(t, repo.Save(ctx, bot))
	t.Cleanup(func() { _ = repo.Delete(ctx, bot.ID()) })

	got, err := repo.FindByID(ctx, bot.ID())
	require.NoError(t, err)
	require.False(t, got.IsEnabled(), "禁用状态必须真的落库")
}

func TestBotRepositoryIntegration_UpsertKeepsCreatedAt(t *testing.T) {
	db := setupIntegrationDB(t)
	repo := NewBotRepository(db)
	ctx := context.Background()
	userID := preseedAuthor(t, db)

	created := time.Now().UTC().Add(-48 * time.Hour)
	bot, err := domainchat.NewBot(domainshared.NewID(), userID, "echo", nil, created)
	require.NoError(t, err)
	require.NoError(t, repo.Save(ctx, bot))
	t.Cleanup(func() { _ = repo.Delete(ctx, bot.ID()) })

	require.NoError(t, bot.Rename("echo-v2", time.Now()))
	require.NoError(t, repo.Save(ctx, bot))

	got, err := repo.FindByID(ctx, bot.ID())
	require.NoError(t, err)
	require.Equal(t, "echo-v2", got.Name())
	require.Equal(t, created.UTC().Truncate(time.Microsecond), got.CreatedAt.UTC().Truncate(time.Microsecond))
}

func TestBotRepositoryIntegration_ListByUserIDs(t *testing.T) {
	db := setupIntegrationDB(t)
	repo := NewBotRepository(db)
	ctx := context.Background()

	base := time.Now().UTC().Add(-time.Hour)
	var ids, userIDs []domainshared.ID
	for i := 0; i < 3; i++ {
		userID := preseedAuthor(t, db)
		bot, err := domainchat.NewBot(domainshared.NewID(), userID, "bot", nil, base.Add(time.Duration(i)*time.Hour))
		require.NoError(t, err)
		require.NoError(t, repo.Save(ctx, bot))
		ids = append(ids, bot.ID())
		userIDs = append(userIDs, userID)
	}
	stranger := preseedAuthor(t, db)
	t.Cleanup(func() {
		for _, id := range ids {
			_ = repo.Delete(ctx, id)
		}
	})

	bots, err := repo.ListByUserIDs(ctx, append([]domainshared.ID{stranger}, userIDs...))
	require.NoError(t, err)
	require.Len(t, bots, 3, "非 bot 成员应自然缺席")
}
