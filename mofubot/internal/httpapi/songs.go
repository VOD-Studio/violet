package httpapi

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"time"

	"github.com/VOD-Studio/mofubot/internal/songbook"
)

func (s *Server) songRoutes() {
	s.admin("GET /v1/admin/songs", func(w http.ResponseWriter, r *http.Request) {
		list, err := s.Songs.List(r.Context())
		respond(w, r, map[string]any{"songs": list}, err)
	})
	s.admin("GET /v1/admin/songs/{id}/audio", func(w http.ResponseWriter, r *http.Request) {
		data, mime, err := s.Songs.Audio(r.Context(), r.PathValue("id"))
		if err != nil {
			fail(w, r, err)
			return
		}
		w.Header().Set("Content-Type", mime)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		// 编号对应的声音不会变，播放和画波形只下载一次。
		w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(data))
	})
	s.admin("POST /v1/admin/songs", func(w http.ResponseWriter, r *http.Request) {
		// 多读一个字节，超过上限时由歌单说明原因。
		data, err := io.ReadAll(io.LimitReader(r.Body, songbook.MaxSize+1))
		if err != nil {
			fail(w, r, err)
			return
		}
		v, created, err := s.Songs.Add(r.Context(), r.URL.Query().Get("name"), data)
		respond(w, r, map[string]any{"song": v, "created": created}, err)
	})
	save(s, "PUT /v1/admin/songs/{id}", 16<<10, func(ctx context.Context, r *http.Request, in songbook.Song) (*songbook.Song, error) {
		return s.Songs.Save(ctx, r.PathValue("id"), in)
	})
	s.remove("DELETE /v1/admin/songs/{id}", s.Songs.Delete)
}
