package httpapi

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

const backupKey = "last_backup"

// status 返回运行情况，供维护页显示。
func (s *Server) status(w http.ResponseWriter, r *http.Request) {
	out := struct {
		Version   string     `json:"version"`
		StartedAt time.Time  `json:"started_at"`
		Bytes     int64      `json:"bytes"`
		BackupAt  *time.Time `json:"backup_at"`
	}{Version: s.Version, StartedAt: s.Started}
	err := filepath.WalkDir(s.DataDir, func(_ string, d fs.DirEntry, err error) error {
		// 数据库的临时文件和插件的数据随时可能消失，只统计还在的。
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil || !d.Type().IsRegular() {
			return err
		}
		info, err := d.Info()
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil {
			return err
		}
		out.Bytes += info.Size()
		return nil
	})
	if err == nil {
		err = s.Assistant.DB.Setting(r.Context(), backupKey, &out.BackupAt)
	}
	respond(w, r, out, err)
}

// backup 下载数据库与插件的一致快照。加密密钥不放进去，备份泄露时第三方密钥仍然安全。
func (s *Server) backup(w http.ResponseWriter, r *http.Request) {
	dir, err := os.MkdirTemp(s.DataDir, "backup-")
	if err != nil {
		fail(w, r, err)
		return
	}
	defer func() { _ = os.RemoveAll(dir) }()
	database := filepath.Join(dir, "mofubot.db")
	if _, err := s.Assistant.DB.Read.ExecContext(r.Context(), `VACUUM INTO ?`, database); err != nil {
		fail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/gzip")
	w.Header().Set("Content-Disposition", `attachment; filename="mofubot-`+time.Now().Format("20060102-150405")+`.tar.gz"`)
	if err := s.archive(w, database); err != nil {
		slog.Error("生成备份失败", "error", err)
		// 已经开始输出，只能中断连接让下载失败，避免留下残缺的备份。
		panic(http.ErrAbortHandler)
	}
	if err := s.Assistant.DB.SetSetting(context.WithoutCancel(r.Context()), backupKey, time.Now().UTC()); err != nil {
		slog.Warn("记录备份时间失败", "error", err)
	}
}

func (s *Server) archive(w io.Writer, database string) error {
	zip := gzip.NewWriter(w)
	out := tar.NewWriter(zip)
	add := func(path, name string) error {
		f, err := os.Open(path) // #nosec G304 -- 路径只来自数据目录
		if err != nil {
			return err
		}
		defer func() { _ = f.Close() }()
		info, err := f.Stat()
		if err != nil {
			return err
		}
		h, err := tar.FileInfoHeader(info, "")
		if err != nil {
			return err
		}
		h.Name = filepath.ToSlash(name)
		if err := out.WriteHeader(h); err != nil {
			return err
		}
		// 插件可能正在写自己的数据，只取打开时的长度。
		_, err = io.CopyN(out, f, h.Size)
		return err
	}
	if err := add(database, "mofubot.db"); err != nil {
		return err
	}
	for _, name := range []string{"plugins", "plugin-data"} {
		root := filepath.Join(s.DataDir, name)
		err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
			if errors.Is(err, fs.ErrNotExist) {
				return nil
			}
			if err != nil || !d.Type().IsRegular() {
				return err
			}
			relative, err := filepath.Rel(s.DataDir, path)
			if err != nil {
				return err
			}
			return add(path, relative)
		})
		if err != nil {
			return err
		}
	}
	return errors.Join(out.Close(), zip.Close())
}
