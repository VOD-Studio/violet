package httpapi

import (
	"context"
	"io"
	"net/http"

	"github.com/VOD-Studio/mofubot/internal/plugin"
)

func (s *Server) pluginRoutes() {
	s.admin("GET /v1/admin/plugins", func(w http.ResponseWriter, r *http.Request) {
		respond(w, r, map[string]any{"plugins": s.Plugins.List()}, nil)
	})
	s.admin("POST /v1/admin/plugins", func(w http.ResponseWriter, r *http.Request) {
		archive, err := io.ReadAll(http.MaxBytesReader(w, r.Body, plugin.MaxArchive))
		if err != nil {
			writeError(w, http.StatusRequestEntityTooLarge, "too_large", "安装包过大或上传中断")
			return
		}
		v, err := s.Plugins.Install(r.Context(), archive)
		respond(w, r, v, err)
	})
	save(s, "PUT /v1/admin/plugins/{id}", 256<<10, func(ctx context.Context, r *http.Request, in plugin.Settings) (plugin.View, error) {
		return s.Plugins.Save(ctx, r.PathValue("id"), in)
	})
	s.remove("DELETE /v1/admin/plugins/{id}", s.Plugins.Remove)
	s.admin("GET /v1/admin/plugins/{id}/logs", func(w http.ResponseWriter, r *http.Request) {
		lines, err := s.Plugins.Logs(r.PathValue("id"))
		respond(w, r, map[string]any{"lines": lines}, err)
	})
}
