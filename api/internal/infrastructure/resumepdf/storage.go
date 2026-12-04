package resumepdf

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// DiskStorage 将生成的简历 PDF 缓存在独立私有目录下（不得位于公开 /uploads/ 静态目录内）。
type DiskStorage struct {
	rootDir string
}

// NewDiskStorage 构造基于本地磁盘的 PDF 私有缓存存储。
//
// cacheDir 为私有缓存根目录（留空时回退至 cache/resumes-pdf），与公开上传目录物理隔离。
func NewDiskStorage(cacheDir string) *DiskStorage {
	dir := strings.TrimSpace(cacheDir)
	if dir == "" {
		dir = filepath.Join("cache", "resumes-pdf")
	}
	return &DiskStorage{
		rootDir: dir,
	}
}

func (s *DiskStorage) resolvePath(storageKey string) (string, error) {
	cleaned := filepath.Clean(strings.TrimSpace(storageKey))
	if cleaned == "" || cleaned == "." || filepath.IsAbs(cleaned) || strings.HasPrefix(cleaned, "..") {
		return "", fmt.Errorf("非法的 PDF 存储键: %q", storageKey)
	}
	absRoot, err := filepath.Abs(s.rootDir)
	if err != nil {
		return "", err
	}
	full := filepath.Join(absRoot, cleaned)
	rel, err := filepath.Rel(absRoot, full)
	if err != nil || strings.HasPrefix(rel, "..") {
		return "", fmt.Errorf("PDF 存储路径越界: %q", storageKey)
	}
	return full, nil
}

func (s *DiskStorage) Save(_ context.Context, storageKey string, data []byte) error {
	full, err := s.resolvePath(storageKey)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
		return err
	}
	tmp := full + ".tmp"
	if err := os.WriteFile(tmp, data, 0o640); err != nil {
		return err
	}
	return os.Rename(tmp, full)
}

func (s *DiskStorage) Read(_ context.Context, storageKey string) ([]byte, error) {
	full, err := s.resolvePath(storageKey)
	if err != nil {
		return nil, err
	}
	return os.ReadFile(full)
}

func (s *DiskStorage) Delete(_ context.Context, storageKey string) error {
	if strings.TrimSpace(storageKey) == "" {
		return nil
	}
	full, err := s.resolvePath(storageKey)
	if err != nil {
		return err
	}
	if err := os.Remove(full); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}
