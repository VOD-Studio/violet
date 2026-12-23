package httpapi

import (
	"context"
	"net/http"
	"time"

	"github.com/VOD-Studio/mofubot/internal/platform"
	"github.com/VOD-Studio/mofubot/protocol"
)

// platformRoutes 提供平台账号的后台接口，以及外部程序收发消息的接口。
func (s *Server) platformRoutes() {
	s.mux.HandleFunc("POST /v1/platform/chat", func(w http.ResponseWriter, r *http.Request) {
		var in protocol.ChatIncoming
		if decode(w, r, 32<<20, &in) {
			respond(w, r, nil, s.Platforms.Accept(r.Context(), bearer(r), in))
		}
	})
	s.mux.HandleFunc("POST /v1/platform/events", func(w http.ResponseWriter, r *http.Request) {
		var in protocol.PollRequest
		if !decode(w, r, 1<<10, &in) {
			return
		}
		limit := in.Max
		if limit <= 0 || limit > 50 {
			limit = 10
		}
		events, err := s.Platforms.Poll(r.Context(), bearer(r), time.Duration(in.WaitSeconds)*time.Second, limit)
		respond(w, r, protocol.PollResponse{Events: events}, err)
	})

	s.admin("GET /v1/admin/sites/{id}/platforms", func(w http.ResponseWriter, r *http.Request) {
		list, err := s.Platforms.List(r.Context(), r.PathValue("id"))
		respond(w, r, map[string]any{"kinds": platform.Kinds(), "platforms": list}, err)
	})
	save(s, "PUT /v1/admin/sites/{id}/platforms", 64<<10, func(ctx context.Context, r *http.Request, in platform.Account) (map[string]any, error) {
		// 浏览器断开时也要把连接换成新的设置。
		v, key, err := s.Platforms.Save(context.WithoutCancel(ctx), r.PathValue("id"), in)
		return map[string]any{"platform": v, "key": key}, err
	})
	s.admin("DELETE /v1/admin/sites/{id}/platforms/{platform}", func(w http.ResponseWriter, r *http.Request) {
		respond(w, r, nil, s.Platforms.Delete(context.WithoutCancel(r.Context()), r.PathValue("id"), r.PathValue("platform")))
	})
	s.admin("POST /v1/admin/sites/{id}/platforms/{platform}/key", func(w http.ResponseWriter, r *http.Request) {
		key, err := s.Platforms.RotateKey(context.WithoutCancel(r.Context()), r.PathValue("id"), r.PathValue("platform"))
		respond(w, r, map[string]string{"key": key}, err)
	})
	// 平台上的编号可能含有斜杠，因此放在查询参数里。
	s.admin("DELETE /v1/admin/sites/{id}/platforms/{platform}/links", func(w http.ResponseWriter, r *http.Request) {
		respond(w, r, nil, s.Platforms.Unlink(r.Context(), r.PathValue("id"), r.PathValue("platform"), r.URL.Query().Get("person")))
	})
	save(s, "POST /v1/admin/sites/{id}/scans", 4<<10, func(ctx context.Context, r *http.Request, in struct {
		Platform string `json:"platform"`
	}) (*platform.Scan, error) {
		return s.Platforms.StartScan(ctx, r.PathValue("id"), in.Platform)
	})
	save(s, "POST /v1/admin/sites/{id}/scans/{scan}", 4<<10, func(ctx context.Context, r *http.Request, in struct {
		Code string `json:"code"`
	}) (*platform.Scan, error) {
		return s.Platforms.PollScan(ctx, r.PathValue("id"), r.PathValue("scan"), in.Code)
	})
}
