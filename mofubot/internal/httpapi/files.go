package httpapi

import (
	"context"
	"mime"
	"net/http"
	"path"

	"github.com/VOD-Studio/mofubot/internal/files"
)

const maxFile = 200 << 20

// fileRoutes 管理 MofuBot 能使用的文件。path 参数以文件夹名称开头。
func (s *Server) fileRoutes() {
	s.admin("GET /v1/admin/files", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.Files.Settings(r.Context())
		respond(w, r, v, err)
	})
	save(s, "PUT /v1/admin/files", 64<<10, func(ctx context.Context, _ *http.Request, in files.Settings) (files.Settings, error) {
		if err := s.Files.Save(ctx, in); err != nil {
			return in, err
		}
		return s.Files.Settings(ctx)
	})
	s.admin("GET /v1/admin/files/list", func(w http.ResponseWriter, r *http.Request) {
		list, err := s.Files.List(r.Context(), r.URL.Query().Get("path"))
		respond(w, r, map[string]any{"entries": list}, err)
	})
	s.admin("GET /v1/admin/files/content", func(w http.ResponseWriter, r *http.Request) {
		name := r.URL.Query().Get("path")
		f, err := s.Files.Open(r.Context(), name)
		if err != nil {
			fail(w, r, err)
			return
		}
		defer func() { _ = f.Close() }()
		info, err := f.Stat()
		if err != nil {
			fail(w, r, err)
			return
		}
		// 只作为附件下载，文件里的网页和脚本不能在后台的地址下运行。
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": path.Base(name)}))
		w.Header().Set("Cache-Control", "no-store")
		http.ServeContent(w, r, "", info.ModTime(), f)
	})
	s.admin("PUT /v1/admin/files/content", func(w http.ResponseWriter, r *http.Request) {
		err := s.Files.Write(r.Context(), r.URL.Query().Get("path"), http.MaxBytesReader(w, r.Body, maxFile))
		respond(w, r, nil, err)
	})
	s.admin("DELETE /v1/admin/files/content", func(w http.ResponseWriter, r *http.Request) {
		respond(w, r, nil, s.Files.Remove(r.Context(), r.URL.Query().Get("path"), true))
	})
}
