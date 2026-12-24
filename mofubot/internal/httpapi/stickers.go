package httpapi

import (
	"context"
	"io"
	"log/slog"
	"net/http"

	"github.com/VOD-Studio/mofubot/internal/sticker"
)

func writeImage(w http.ResponseWriter, r *http.Request, data []byte, mime string, err error) {
	if err != nil {
		fail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", mime)
	// SVG 可以带脚本，直接打开时不让它运行。
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
	if w.Header().Get("Cache-Control") == "" {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cross-Origin-Resource-Policy", "cross-origin")
	_, _ = w.Write(data)
}

func (s *Server) stickerRoutes() {
	// 编号随机且内容不变，图片可以公开并长期缓存。
	s.mux.HandleFunc("GET /v1/stickers/{id}", func(w http.ResponseWriter, r *http.Request) {
		data, mime, err := s.Stickers.Image(r.Context(), r.PathValue("id"))
		writeImage(w, r, data, mime, err)
	})
	s.admin("GET /v1/admin/stickers", func(w http.ResponseWriter, r *http.Request) {
		list, err := s.Stickers.List(r.Context())
		if err != nil {
			fail(w, r, err)
			return
		}
		kits, err := s.Stickers.Kits(r.Context())
		if err != nil {
			fail(w, r, err)
			return
		}
		packs, err := s.Stickers.LocalPacks(r.Context())
		if err != nil {
			fail(w, r, err)
			return
		}
		config, err := s.Stickers.Settings(r.Context())
		respond(w, r, map[string]any{"stickers": list, "settings": config, "kits": kits, "packs": packs, "can_analyze": s.Stickers.CanAnalyze(r.Context())}, err)
	})
	s.admin("POST /v1/admin/stickers", func(w http.ResponseWriter, r *http.Request) {
		data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, sticker.MaxSize+1))
		if err != nil {
			writeError(w, http.StatusRequestEntityTooLarge, "too_large", "图片过大或上传中断")
			return
		}
		v, created, err := s.Stickers.Add(r.Context(), data, sticker.SourceUpload, sticker.StatusPending)
		if err == nil && created && s.Stickers.CanAnalyze(r.Context()) {
			// 识别失败不影响上传，可以稍后重试或手动填写。
			if analyzed, err := s.Stickers.Analyze(r.Context(), v.ID); err == nil {
				v = analyzed
			} else {
				slog.Warn("识别表情失败", "error", err)
			}
		}
		respond(w, r, map[string]any{"sticker": v, "created": created}, err)
	})
	save(s, "PUT /v1/admin/stickers/{id}", 16<<10, func(ctx context.Context, r *http.Request, in sticker.Sticker) (*sticker.Sticker, error) {
		return s.Stickers.Save(ctx, r.PathValue("id"), in)
	})
	s.admin("POST /v1/admin/stickers/{id}/analyze", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.Stickers.Analyze(r.Context(), r.PathValue("id"))
		respond(w, r, v, err)
	})
	s.remove("DELETE /v1/admin/stickers/{id}", s.Stickers.Delete)
	s.admin("POST /v1/admin/sticker-packs", func(w http.ResponseWriter, r *http.Request) {
		pack, added, skipped, err := s.Stickers.ImportZip(r.Context(), r.URL.Query().Get("name"), r.Body)
		respond(w, r, map[string]any{"pack": pack, "added": added, "skipped": skipped}, err)
	})
	s.remove("DELETE /v1/admin/sticker-packs/{id}", s.Stickers.DeleteLocalPack)
	save(s, "PUT /v1/admin/sticker-settings", 64<<10, func(ctx context.Context, _ *http.Request, in sticker.Settings) (sticker.Settings, error) {
		return in, s.Stickers.SaveSettings(ctx, in)
	})
}
