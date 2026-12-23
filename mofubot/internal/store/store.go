// Package store 管理 SQLite 数据库与迁移。
package store

import (
	"context"
	"crypto/rand"
	"database/sql"
	"embed"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"strconv"
	"strings"

	_ "modernc.org/sqlite" // 纯 Go 驱动，镜像无需 CGO
)

//go:embed migrations/*.sql
var migrations embed.FS

// ErrNotFound 表示记录不存在。
var ErrNotFound = errors.New("记录不存在")

// DB 区分读写连接：SQLite 只允许一个写者，写连接固定为 1 条，读连接可并发。
type DB struct {
	Read  *sql.DB
	Write *sql.DB
}

// Open 打开数据库并执行未应用的迁移。
func Open(ctx context.Context, path string) (*DB, error) {
	open := func(conns int, mode string) (*sql.DB, error) {
		q := url.Values{"_txlock": {mode}}
		for _, p := range []string{"journal_mode(WAL)", "foreign_keys(ON)", "busy_timeout(5000)", "synchronous(NORMAL)"} {
			q.Add("_pragma", p)
		}
		db, err := sql.Open("sqlite", "file:"+path+"?"+q.Encode())
		if err != nil {
			return nil, err
		}
		db.SetMaxOpenConns(conns)
		return db, db.PingContext(ctx)
	}
	write, err := open(1, "immediate")
	if err != nil {
		return nil, fmt.Errorf("打开数据库 %s: %w", path, err)
	}
	if err := migrate(ctx, write); err != nil {
		_ = write.Close()
		return nil, err
	}
	read, err := open(8, "deferred")
	if err != nil {
		_ = write.Close()
		return nil, err
	}
	return &DB{Read: read, Write: write}, nil
}

// Close 关闭全部连接。
func (d *DB) Close() error { return errors.Join(d.Read.Close(), d.Write.Close()) }

// Tx 在写事务中执行 fn，返回错误时回滚。
func (d *DB) Tx(ctx context.Context, fn func(*sql.Tx) error) error {
	tx, err := d.Write.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	if err := fn(tx); err != nil {
		return errors.Join(err, tx.Rollback())
	}
	return tx.Commit()
}

func migrate(ctx context.Context, db *sql.DB) error {
	var current int
	if err := db.QueryRowContext(ctx, "PRAGMA user_version").Scan(&current); err != nil {
		return err
	}
	files, err := fs.Glob(migrations, "migrations/*.sql")
	if err != nil {
		return err
	}
	if current > len(files) {
		return fmt.Errorf("数据库版本 %d 高于程序支持的 %d，请升级 MofuBot", current, len(files))
	}
	for i, name := range files {
		version := i + 1
		prefix, _, _ := strings.Cut(strings.TrimPrefix(name, "migrations/"), "_")
		if n, err := strconv.Atoi(prefix); err != nil || n != version {
			return fmt.Errorf("迁移 %s 编号不连续", name)
		}
		if version <= current {
			continue
		}
		body, err := migrations.ReadFile(name)
		if err != nil {
			return err
		}
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, string(body)+"\nPRAGMA user_version = "+prefix+";")
		if err != nil {
			return errors.Join(fmt.Errorf("迁移 %s: %w", name, err), tx.Rollback())
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return nil
}

// NewID 返回带前缀的随机编号。
func NewID(prefix string) string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return prefix + "_" + hex.EncodeToString(b)
}
