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
	s.admin("POST /v1/admin/plugins/{id}/restart", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.Plugins.Restart(r.Context(), r.PathValue("id"))
		respond(w, r, v, err)
	})
	s.admin("GET /v1/admin/market", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.Plugins.Market(r.Context())
		respond(w, r, v, err)
	})
	save(s, "PUT /v1/admin/market/sources", 64<<10, func(ctx context.Context, _ *http.Request, in struct {
		Sources []string `json:"sources"`
	}) (*plugin.Market, error) {
		if err := s.Plugins.SaveSources(ctx, in.Sources); err != nil {
			return nil, err
		}
		return s.Plugins.Market(ctx)
	})
	save(s, "POST /v1/admin/market/install", 4<<10, func(ctx context.Context, _ *http.Request, in struct {
		Source string `json:"source"`
		ID     string `json:"id"`
	}) (plugin.View, error) {
		return s.Plugins.InstallOffer(ctx, in.Source, in.ID)
	})
	s.remove("DELETE /v1/admin/plugins/{id}", s.Plugins.Remove)
	s.admin("GET /v1/admin/plugins/{id}/logs", func(w http.ResponseWriter, r *http.Request) {
		lines, err := s.Plugins.Logs(r.PathValue("id"))
		respond(w, r, map[string]any{"lines": lines}, err)
	})
}
