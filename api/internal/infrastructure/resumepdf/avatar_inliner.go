package resumepdf

import (
	"context"
	"encoding/base64"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

const maxInlineAvatarBytes = 2 << 20 // 2MB 上限

var allowedAvatarMIMEs = map[string]bool{
	"image/png":  true,
	"image/jpeg": true,
	"image/webp": true,
	"image/gif":  true,
}

// LocalAvatarInliner 校验并从本站上传目录读取合法头像文件，转为 data URI 供无头渲染器内联使用。
//
// 渲染容器本身无外网出口且拦截非同源请求；由后端直接从内部存储内联合法图片，
// 可彻底阻断通过头像字段触发 SSRF 或外链超时。
type LocalAvatarInliner struct {
	uploadDir        string
	uploadPathPrefix string
}

func NewLocalAvatarInliner(uploadDir, uploadPathPrefix string) *LocalAvatarInliner {
	dir := strings.TrimSpace(uploadDir)
	if dir == "" {
		dir = "uploads"
	}
	prefix := strings.TrimSpace(uploadPathPrefix)
	if prefix == "" {
		prefix = "/uploads/"
	}
	if !strings.HasSuffix(prefix, "/") {
		prefix += "/"
	}
	return &LocalAvatarInliner{
		uploadDir:        dir,
		uploadPathPrefix: prefix,
	}
}

func (i *LocalAvatarInliner) Inline(_ context.Context, avatarURL string) string {
	raw := strings.TrimSpace(avatarURL)
	if raw == "" {
		return ""
	}
	// 仅允许本站相对上传路径，剔除查询参数与锚点
	if idx := strings.IndexAny(raw, "?#"); idx >= 0 {
		raw = raw[:idx]
	}
	if !strings.HasPrefix(raw, i.uploadPathPrefix) || strings.Contains(raw, "..") {
		return ""
	}
	rel := strings.TrimPrefix(raw, i.uploadPathPrefix)
	rel = filepath.Clean(rel)
	if rel == "" || rel == "." || filepath.IsAbs(rel) || strings.HasPrefix(rel, "..") {
		return ""
	}

	absRoot, err := filepath.Abs(i.uploadDir)
	if err != nil {
		return ""
	}
	full := filepath.Join(absRoot, rel)
	checkRel, err := filepath.Rel(absRoot, full)
	if err != nil || strings.HasPrefix(checkRel, "..") {
		return ""
	}

	info, err := os.Stat(full)
	if err != nil || info.IsDir() || info.Size() <= 0 || info.Size() > maxInlineAvatarBytes {
		return ""
	}
	data, err := os.ReadFile(full)
	if err != nil {
		return ""
	}
	mime := http.DetectContentType(data)
	if !allowedAvatarMIMEs[mime] {
		return ""
	}
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)
}
