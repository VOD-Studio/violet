package httpapi

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/VOD-Studio/mofubot/internal/cover"
	"github.com/VOD-Studio/mofubot/internal/llm"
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

	s.admin("GET /v1/admin/covers", func(w http.ResponseWriter, r *http.Request) {
		list, err := s.Covers.List(r.Context())
		trouble := ""
		if err := s.Covers.Ready(r.Context()); err != nil {
			trouble = err.Error()
		}
		respond(w, r, map[string]any{"covers": list, "trouble": trouble}, err)
	})
	s.admin("POST /v1/admin/covers", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		// 没有写起点表示没有指定。
		job := cover.Job{Title: q.Get("title"), Version: q.Get("version"), Persona: q.Get("persona"), Start: -1}
		for name, into := range map[string]*float64{"start": &job.Start, "seconds": &job.Seconds} {
			if text := q.Get(name); text != "" {
				v, err := strconv.ParseFloat(text, 64)
				if err != nil || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
					fail(w, r, fmt.Errorf("%w: %s 要填不小于 0 的秒数", cover.ErrInvalid, name))
					return
				}
				*into = v
			}
		}
		// 多读一个字节，超过上限时由排队的一方说明原因。
		data, err := io.ReadAll(io.LimitReader(r.Body, llm.MaxOriginal+1))
		if err != nil {
			fail(w, r, err)
			return
		}
		v, err := s.Covers.Add(r.Context(), q.Get("name"), data, job)
		respond(w, r, v, err)
	})
	s.admin("POST /v1/admin/covers/{id}/retry", func(w http.ResponseWriter, r *http.Request) {
		respond(w, r, map[string]any{}, s.Covers.Retry(r.Context(), r.PathValue("id")))
	})
	s.remove("DELETE /v1/admin/covers/{id}", s.Covers.Delete)
}
