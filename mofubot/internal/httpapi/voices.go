package httpapi

import (
	"bytes"
	"context"
	"encoding/base64"
	"io"
	"net/http"
	"time"

	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/models"
)

func (s *Server) voiceRoutes() {
	service := s.Assistant.Models
	s.admin("GET /v1/admin/voices", func(w http.ResponseWriter, r *http.Request) {
		list, err := service.OwnVoices(r.Context())
		if list == nil {
			list = []models.OwnVoice{}
		}
		respond(w, r, map[string]any{"voices": list}, err)
	})
	// 要逐个账号去问，和列表分开读。
	s.admin("GET /v1/admin/voices/strays", func(w http.ResponseWriter, r *http.Request) {
		list, err := service.StrayVoices(r.Context())
		respondModel(w, r, map[string]any{"voices": list}, err)
	})
	s.admin("GET /v1/admin/voices/{id}/audio", func(w http.ResponseWriter, r *http.Request) {
		sound, err := service.VoiceSample(r.Context(), r.PathValue("id"))
		if err != nil {
			fail(w, r, err)
			return
		}
		w.Header().Set("Content-Type", sound.MIME)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(sound.Data))
	})
	sketch := func(w http.ResponseWriter, r *http.Request, brief llm.VoiceBrief, recording []byte) {
		type draft struct {
			ID    string `json:"id"`
			Voice string `json:"voice"`
		}
		list, err := service.SketchVoice(r.Context(), brief, recording)
		out := make([]draft, len(list))
		for i, v := range list {
			out[i] = draft{v.ID, "data:" + v.Sound.MIME + ";base64," + base64.StdEncoding.EncodeToString(v.Sound.Data)}
		}
		respondModel(w, r, map[string]any{"drafts": out}, err)
	}
	s.admin("POST /v1/admin/voices/designs", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Look     string `json:"look"`
			Line     string `json:"line"`
			Language string `json:"language"`
		}
		if decode(w, r, 16<<10, &in) {
			sketch(w, r, llm.VoiceBrief{Look: in.Look, Line: in.Line, Language: in.Language}, nil)
		}
	})
	s.admin("POST /v1/admin/voices/clones", func(w http.ResponseWriter, r *http.Request) {
		// 多读一个字节，超过上限时说明原因。
		data, err := io.ReadAll(io.LimitReader(r.Body, llm.MaxVoiceSample+1))
		if err != nil {
			fail(w, r, err)
			return
		}
		q := r.URL.Query()
		sketch(w, r, llm.VoiceBrief{Name: "候选", Language: q.Get("language"), Denoise: q.Get("denoise") == "1"}, data)
	})
	s.admin("POST /v1/admin/voices", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Draft string `json:"draft"`
			models.OwnVoice
		}
		if !decode(w, r, 16<<10, &in) {
			return
		}
		v, err := service.KeepVoice(r.Context(), in.Draft, in.OwnVoice)
		respondModel(w, r, v, err)
	})
	s.admin("POST /v1/admin/voices/strays/{id}", func(w http.ResponseWriter, r *http.Request) {
		v, err := service.AdoptVoice(r.Context(), r.PathValue("id"))
		respondModel(w, r, v, err)
	})
	s.admin("POST /v1/admin/voices/{id}/copies/{account}", func(w http.ResponseWriter, r *http.Request) {
		v, err := service.SyncVoice(r.Context(), r.PathValue("id"), r.PathValue("account"))
		respondModel(w, r, v, err)
	})
	save(s, "PUT /v1/admin/voices/{id}", 16<<10, func(ctx context.Context, r *http.Request, in models.OwnVoice) (*models.OwnVoice, error) {
		return service.SaveVoice(ctx, r.PathValue("id"), in)
	})
	s.remove("DELETE /v1/admin/voices/{id}", service.DeleteVoice)
}
