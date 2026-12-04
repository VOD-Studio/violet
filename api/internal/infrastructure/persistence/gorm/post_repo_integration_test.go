package gorm

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/golang-migrate/migrate/v4"
	_ "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	_ "github.com/golang-migrate/migrate/v4/source/file"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"violet-api/internal/domain/post"
	domainshared "violet-api/internal/domain/shared"
)

// 这批集成测试连真实 PostgreSQL 并执行真实 migration 文件，
// 用于锁住「migration SQL 与 GORM 模型字段映射必须一致」这一不变量。
//
// 现有 SQLite + AutoMigrate 测试套件无法发现这类漂移：
// AutoMigrate 按模型字段名建表，永远不会暴露 migration 里列名与模型 column tag 的不一致。
//
// 运行方式（需本机或 Docker 内可达的 PostgreSQL）：
//
//	BLOG_TEST_PG_DSN="postgres://user:pass@localhost:5432/blog_test?sslmode=disable" go test ./internal/infrastructure/persistence/gorm/ -run TestPostRepositoryIntegration -v
//
// 未设置 BLOG_TEST_PG_DSN 时整体 skip，保持 `make api-test` 零外部依赖。

const testPgDSNEnv = "BLOG_TEST_PG_DSN"

func pgDSNFromEnv(t *testing.T) string {
	t.Helper()
	dsn := os.Getenv(testPgDSNEnv)
	if dsn == "" {
		t.Skipf("未设置 %s，跳过 PostgreSQL 集成测试", testPgDSNEnv)
	}
	return dsn
}

// toMigrateDSN 将 postgres:// 转为 golang-migrate 的 pgx5:// 前缀。
func toMigrateDSN(dsn string) string {
	if len(dsn) >= len("postgres://") && dsn[:len("postgres://")] == "postgres://" {
		return "pgx5://" + dsn[len("postgres://"):]
	}
	return dsn
}

// migrationsAbsDir 解析仓库 api/migrations 目录的 file:// 绝对路径。
func migrationsAbsDir(t *testing.T) string {
	t.Helper()
	wd, err := os.Getwd()
	require.NoError(t, err)
	// 测试位于 internal/infrastructure/persistence/gorm/，回退 4 层到 api/。
	apiDir := filepath.Join(wd, "..", "..", "..", "..")
	abs, err := filepath.Abs(filepath.Join(apiDir, "migrations"))
	require.NoError(t, err)
	return "file://" + abs
}

// 每例使用独立 schema，避免图库与发布投影的跨表夹具互相污染。
func setupIntegrationDB(t *testing.T) *gorm.DB {
	t.Helper()
	dsn := pgDSNFromEnv(t)
	admin, err := gorm.Open(postgres.Open(dsn), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	require.NoError(t, err)
	adminSQL, err := admin.DB()
	require.NoError(t, err)
	schema := "repository_test_" + strings.ReplaceAll(domainshared.NewID().String(), "-", "")
	t.Cleanup(func() {
		assert.NoError(t, admin.Exec(`DROP SCHEMA IF EXISTS "`+schema+`" CASCADE`).Error)
		assert.NoError(t, adminSQL.Close())
	})
	require.NoError(t, admin.Exec(`CREATE SCHEMA "`+schema+`"`).Error)
	parsed, err := url.Parse(dsn)
	require.NoError(t, err)
	query := parsed.Query()
	query.Set("search_path", schema)
	parsed.RawQuery = query.Encode()
	dsn = parsed.String()

	m, err := migrate.New(migrationsAbsDir(t), toMigrateDSN(dsn))
	require.NoError(t, err)
	defer m.Close()
	if err := m.Up(); err != nil && err != migrate.ErrNoChange {
		require.NoErrorf(t, err, "执行 migration 失败")
	}

	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)

	sqlDB, err := db.DB()
	require.NoError(t, err)
	t.Cleanup(func() { assert.NoError(t, sqlDB.Close()) })
	return db
}

func preseedAuthor(t *testing.T, db *gorm.DB) domainshared.ID {
	t.Helper()
	authorID := domainshared.NewID()
	require.NoError(t, db.Exec(
		`INSERT INTO users (id, username, email, password_hash, role, is_active, created_at, updated_at)
		 VALUES (?, ?, ?, 'x', 'user', true, NOW(), NOW())`,
		authorID.UUID(),
		// users.username 是 VARCHAR(32)：整个 UUID（36 字符）加前缀会撞 SQLSTATE 22001，
		// 取 UUID 前 23 字符（丢掉尾部 13 个随机位仍足够区分并发用例）。
		fmt.Sprintf("author-%s", authorID.UUID().String()[:23]),
		fmt.Sprintf("author-%s@test", authorID.UUID()),
	).Error)
	return authorID
}

// TestPostRepositoryIntegration_SaveVersion 锁住 issue：GORM 模型与 post_versions
// 的列名必须一致，否则 SaveVersion 会写入不存在的列（曾因 tags_snapshot/tags 不一致触发 SQLSTATE 42703）。
func TestPostRepositoryIntegration_SaveVersion(t *testing.T) {
	db := setupIntegrationDB(t)
	repo := NewPostRepository(db)

	authorID := preseedAuthor(t, db)
	pid := domainshared.NewID()
	p, err := post.NewPost(pid, authorID, "Versioned Title", "slug-versioned")
	require.NoError(t, err)
	p.SetTags([]string{})
	require.NoError(t, repo.Save(context.Background(), p))

	version := post.NewPostVersion(p, authorID, "首次快照")
	require.NoError(t, repo.SaveVersion(context.Background(), version))

	var tagsColumn string
	require.NoError(t, db.Raw(
		`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'post_versions' AND column_name = 'tags'`,
	).Scan(&tagsColumn).Error)
	assert.Equal(t, "tags", tagsColumn, "post_versions 应有 tags 列")

	loaded, err := repo.GetVersionByID(context.Background(), version.ID())
	require.NoError(t, err)
	assert.Equal(t, version.Title(), loaded.Title())
	assert.Empty(t, loaded.Tags())

	// 二次验证：带 tags 的快照也能正确写回 JSONB。
	p.SetTags([]string{"go", "web"})
	version2 := post.NewPostVersion(p, authorID, "带标签快照")
	require.NoError(t, repo.SaveVersion(context.Background(), version2))
	loaded2, err := repo.GetVersionByID(context.Background(), version2.ID())
	require.NoError(t, err)
	assert.ElementsMatch(t, []string{"go", "web"}, loaded2.Tags())
}

func TestIntegrationFixturesUseIsolatedSchemas(t *testing.T) {
	first := setupIntegrationDB(t)
	second := setupIntegrationDB(t)
	require.NoError(t, first.Exec("INSERT INTO tags (name, slug) VALUES ('isolated', 'isolated')").Error)
	var count int64
	require.NoError(t, second.Table("tags").Count(&count).Error)
	assert.Zero(t, count)
	var firstSchema, secondSchema string
	require.NoError(t, first.Raw("SELECT current_schema()").Scan(&firstSchema).Error)
	require.NoError(t, second.Raw("SELECT current_schema()").Scan(&secondSchema).Error)
	assert.NotEqual(t, firstSchema, secondSchema)
}
