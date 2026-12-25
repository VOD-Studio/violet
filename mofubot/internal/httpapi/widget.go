package httpapi

import (
	"cmp"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/chat"
	"github.com/VOD-Studio/mofubot/internal/connect"
	"github.com/VOD-Studio/mofubot/internal/cover"
	"github.com/VOD-Studio/mofubot/internal/files"
	"github.com/VOD-Studio/mofubot/internal/journal"
	"github.com/VOD-Studio/mofubot/internal/memory"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/internal/platform"
	"github.com/VOD-Studio/mofubot/internal/plugin"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/internal/songbook"
	"github.com/VOD-Studio/mofubot/internal/sticker"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

// visitor 是窗口请求的发起者。
type visitor struct {
	site     *site.Site
	settings settings.Settings
	identity *protocol.Identity
	token    string
	owner    string
}

// guestID 由窗口随机生成，长度足以防止猜到别人的对话。
var guestID = regexp.MustCompile(`^[0-9a-f]{32}$`)

var errForbidden = errors.New("该页面不能使用这个聊天窗口")

// quota 按天计数。只存在内存里：重启后清零，不影响数据安全。
type quota struct {
	mu   sync.Mutex
	day  string
	used map[string]int
}

func (q *quota) take(key, day string, limit int) bool {
	if limit <= 0 {
		return true
	}
	q.mu.Lock()
	defer q.mu.Unlock()
	if q.day != day {
		q.day, q.used = day, map[string]int{}
	}
	if q.used[key] >= limit {
		return false
	}
	q.used[key]++
	return true
}

func (s *Server) clientIP(r *http.Request) string {
	if s.TrustProxy {
		if v := strings.TrimSpace(r.Header.Get("X-Real-IP")); v != "" {
			return v
		}
		// 最后一项由最近的代理写入，前面的内容可以被客户端伪造。
		if parts := strings.Split(r.Header.Get("X-Forwarded-For"), ","); parts[len(parts)-1] != "" {
			return strings.TrimSpace(parts[len(parts)-1])
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func (s *Server) widgetRoutes() {
	const base = "/v1/widget/{site}"
	open := func(w http.ResponseWriter, r *http.Request) (*visitor, error) {
		current, err := s.Sites.Get(r.Context(), r.PathValue("site"))
		if err != nil {
			return nil, err
		}
		w.Header().Add("Vary", "Origin")
		if origin := r.Header.Get("Origin"); origin != "" {
			// 同源部署时浏览器也会带 Origin，因此与登记的来源使用同一规则。
			if !current.AllowsOrigin(origin) {
				return nil, errForbidden
			}
			w.Header().Set("Access-Control-Allow-Origin", origin)
		}
		if !current.Enabled {
			return nil, errForbidden
		}
		return &visitor{site: current}, nil
	}
	handle := func(pattern string, h func(http.ResponseWriter, *http.Request, *visitor)) {
		method, path, _ := strings.Cut(pattern, " ")
		s.mux.HandleFunc(method+" "+base+path, func(w http.ResponseWriter, r *http.Request) {
			v, err := open(w, r)
			if err == nil {
				v.settings, err = s.Assistant.Settings.Get(r.Context(), v.site.ID)
			}
			if err != nil {
				fail(w, r, err)
				return
			}
			if token := bearer(r); token != "" {
				id, err := s.Sites.Identify(r.Context(), v.site, token)
				if errors.Is(err, protocol.ErrInvalidIdentity) {
					writeError(w, http.StatusUnauthorized, "invalid_identity", err.Error())
					return
				}
				if err != nil {
					fail(w, r, err)
					return
				}
				v.identity, v.token, v.owner = id, token, "user:"+id.Subject
			} else if guest := r.Header.Get("X-Mofubot-Guest"); guestID.MatchString(guest) {
				v.owner = "guest:" + guest
			}
			if v.owner == "" && path != "/config" {
				writeError(w, http.StatusUnauthorized, "unauthorized", "缺少用户身份")
				return
			}
			h(w, r, v)
		})
	}
	s.mux.HandleFunc("OPTIONS "+base+"/", func(w http.ResponseWriter, r *http.Request) {
		if _, err := open(w, r); err != nil {
			fail(w, r, err)
			return
		}
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE")
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Mofubot-Guest")
		w.Header().Set("Access-Control-Max-Age", "600")
		w.WriteHeader(http.StatusNoContent)
	})

	handle("GET /config", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		p, err := s.Assistant.Personas.Get(r.Context(), v.settings.PersonaID)
		if err != nil {
			fail(w, r, err)
			return
		}
		pictures := 0
		if s.Assistant.CanSee(r.Context()) {
			pictures = assistant.MaxImages
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ready":          v.settings.Widget.Enabled && s.Assistant.Models.Ready(r.Context(), models.TaskChat),
			"guests_allowed": v.settings.GuestsAllowed,
			"widget":         v.settings.Widget,
			"persona":        personaView(p),
			"site":           cmp.Or(v.site.Hello.Name, v.site.Name),
			"max_length":     assistant.MaxMessageRunes,
			"pictures":       pictures,
		})
	})
	handle("GET /pictures/{id}", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		data, mime, err := s.Assistant.Picture(r.Context(), v.site.ID, v.owner, r.PathValue("id"))
		if err != nil {
			fail(w, r, err)
			return
		}
		w.Header().Set("Content-Type", mime)
		// 同一个浏览器可能换人登录，不能让后来的人从缓存里看到。
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		_, _ = w.Write(data)
	})
	handle("GET /conversations", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		list, err := s.Assistant.Conversations(r.Context(), v.site.ID, v.owner)
		if err != nil {
			fail(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"conversations": list})
	})
	handle("GET /conversations/{id}", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		c, err := s.Assistant.Conversation(r.Context(), v.site.ID, v.owner, r.PathValue("id"))
		if err != nil {
			fail(w, r, err)
			return
		}
		list, err := s.Assistant.Messages(r.Context(), c.ID, 200)
		if err != nil {
			fail(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"conversation": c, "messages": list, "active": s.Assistant.Active(c.ID) != nil})
	})
	handle("DELETE /conversations/{id}", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		if err := s.Assistant.DeleteConversation(r.Context(), v.site.ID, v.owner, r.PathValue("id")); err != nil {
			fail(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	handle("POST /conversations/{id}/read", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		respond(w, r, nil, s.Assistant.MarkRead(r.Context(), v.site.ID, v.owner, r.PathValue("id")))
	})
	handle("GET /notices", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		unread, err := s.Assistant.Unread(r.Context(), v.site.ID, v.owner)
		if err != nil {
			fail(w, r, err)
			return
		}
		out := map[string]any{"conversation_id": unread}
		next, err := s.Reminders.Next(r.Context(), v.site.ID, v.owner)
		if !next.IsZero() {
			// 窗口据此安排下一次查询，不需要持续轮询。时钟可能不准，所以给出间隔而不是时刻。
			out["next_in"] = max(int(time.Until(next).Seconds()), 0)
		}
		respond(w, r, out, err)
	})
	active := func(w http.ResponseWriter, r *http.Request, v *visitor) *assistant.Turn {
		c, err := s.Assistant.Conversation(r.Context(), v.site.ID, v.owner, r.PathValue("id"))
		if err != nil {
			fail(w, r, err)
			return nil
		}
		turn := s.Assistant.Active(c.ID)
		if turn == nil {
			w.WriteHeader(http.StatusNoContent)
		}
		return turn
	}
	handle("GET /conversations/{id}/stream", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		if turn := active(w, r, v); turn != nil {
			from, _ := strconv.Atoi(r.URL.Query().Get("from"))
			follow(w, r, turn, from)
		}
	})
	handle("POST /conversations/{id}/stop", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		if turn := active(w, r, v); turn != nil {
			turn.Stop()
			w.WriteHeader(http.StatusNoContent)
		}
	})
	handle("POST /calls/{id}/result", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		var in protocol.CallResult
		if !decode(w, r, 256<<10, &in) {
			return
		}
		if err := in.Validate(); err != nil {
			fail(w, r, fmt.Errorf("%w: %w", site.ErrInvalid, err))
			return
		}
		if err := s.Broker.FinishPage(v.site.ID, v.owner, r.PathValue("id"), in); err != nil {
			fail(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	memories := func(v *visitor) memory.Owner { return memory.Owner{SiteID: v.site.ID, ID: v.owner} }
	handle("GET /memories", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		state, err := s.Memory.State(r.Context(), memories(v))
		if err != nil {
			fail(w, r, err)
			return
		}
		list, err := s.Memory.List(r.Context(), memories(v))
		respond(w, r, map[string]any{"available": state.Available, "enabled": state.Enabled, "shared": state.Shared, "rooms": state.Rooms, "profile": state.Profile, "memories": list}, err)
	})
	handle("PUT /memories", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		var in struct {
			Enabled *bool `json:"enabled"`
			Shared  *bool `json:"shared"`
		}
		if !decode(w, r, 4<<10, &in) {
			return
		}
		if v.identity == nil {
			fail(w, r, errForbidden)
			return
		}
		var err error
		if in.Enabled != nil {
			err = s.Memory.SetEnabled(r.Context(), memories(v), *in.Enabled)
		}
		if err == nil && in.Shared != nil {
			err = s.Memory.SetShared(r.Context(), memories(v), *in.Shared)
		}
		respond(w, r, nil, err)
	})
	handle("DELETE /memories", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		respond(w, r, nil, s.Memory.Clear(r.Context(), memories(v)))
	})
	handle("DELETE /memories/{id}", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		respond(w, r, nil, s.Memory.Delete(r.Context(), memories(v), r.PathValue("id")))
	})
	handle("GET /commands", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		writeJSON(w, http.StatusOK, map[string]any{"commands": s.Assistant.Commands(r.Context(), assistant.Scope{SiteID: v.site.ID, Owner: v.owner, Identity: v.identity, Admin: v.identity != nil && v.identity.Admin})})
	})
	handle("POST /confirmations/{id}", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		var in struct {
			Approve bool `json:"approve"`
		}
		if !decode(w, r, 4<<10, &in) {
			return
		}
		respond(w, r, nil, s.Assistant.Decide(v.site.ID, v.owner, r.PathValue("id"), in.Approve))
	})
	handle("POST /messages", func(w http.ResponseWriter, r *http.Request, v *visitor) {
		var in struct {
			ConversationID string   `json:"conversation_id"`
			Text           string   `json:"text"`
			Images         []string `json:"images"`
			PageURL        string   `json:"page_url"`
			PageTitle      string   `json:"page_title"`
		}
		if !v.settings.Widget.Enabled {
			fail(w, r, errForbidden)
			return
		}
		if v.identity == nil && !v.settings.GuestsAllowed {
			writeError(w, http.StatusForbidden, "login_required", "登录后才能对话")
			return
		}
		limit := int64(128 << 10)
		if v.identity != nil {
			limit += assistant.MaxImages * int64(base64.StdEncoding.EncodedLen(assistant.MaxImageSize)+64)
		}
		if !decode(w, r, limit, &in) {
			return
		}
		if err := s.takeQuota(r, v); err != nil {
			fail(w, r, err)
			return
		}
		turn, err := s.Assistant.Start(r.Context(), assistant.Request{
			Site: v.site, Owner: v.owner, Identity: v.identity, Token: v.token,
			ConversationID: in.ConversationID, Text: in.Text, Images: in.Images, PageURL: in.PageURL, PageTitle: in.PageTitle,
		})
		if err != nil {
			fail(w, r, err)
			return
		}
		follow(w, r, turn, 0)
	})
}

var errQuota = errors.New("今天的使用次数已经用完，明天再来吧")

func (s *Server) takeQuota(r *http.Request, v *visitor) error {
	now := time.Now().In(v.settings.Location())
	if limit := v.settings.Limits.Tokens; limit > 0 {
		midnight := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
		used, err := s.Assistant.Models.TokensSince(r.Context(), v.site.ID, midnight)
		if err != nil {
			return err
		}
		if used >= limit {
			return errQuota
		}
	}
	// 访客编号可以随意更换，因此按来源地址计数。
	key, limit := v.site.ID+"|ip:"+s.clientIP(r), v.settings.Limits.GuestMessages
	if v.identity != nil {
		key, limit = v.site.ID+"|"+v.owner, v.settings.Limits.UserMessages
	}
	if !s.quota.take(key, now.Format(time.DateOnly), limit) {
		return errQuota
	}
	return nil
}

func personaView(p persona.Persona) map[string]any {
	return map[string]any{"name": p.Name, "avatar": p.Avatar, "greeting": p.Greeting, "suggestions": p.Suggestions}
}

// follow 用 SSE 输出一轮对话。事件编号用于断线后续传。
func follow(w http.ResponseWriter, r *http.Request, turn *assistant.Turn, from int) {
	h := w.Header()
	h.Set("Content-Type", "text/event-stream; charset=utf-8")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	rc := http.NewResponseController(w)
	// 暂时没有事件时也要立即发出响应头，否则窗口会一直以为没有连上。
	_ = rc.Flush()
	var mu sync.Mutex
	stop := make(chan struct{})
	var wg sync.WaitGroup
	wg.Go(func() {
		// 等待确认可能长达数分钟，定期发送注释行防止代理断开空闲连接。
		tick := time.NewTicker(15 * time.Second)
		defer tick.Stop()
		for {
			select {
			case <-stop:
				return
			case <-r.Context().Done():
				return
			case <-tick.C:
				mu.Lock()
				_, _ = w.Write([]byte(": ping\n\n"))
				_ = rc.Flush()
				mu.Unlock()
			}
		}
	})
	_ = turn.Follow(r.Context(), from, func(i int, e assistant.Event) error {
		raw, err := json.Marshal(e)
		if err != nil {
			return err
		}
		mu.Lock()
		defer mu.Unlock()
		if _, err := fmt.Fprintf(w, "id: %d\ndata: %s\n\n", i, raw); err != nil {
			return err
		}
		return rc.Flush()
	})
	close(stop)
	wg.Wait()
}

func widgetError(err error) (status int, code string, ok bool) {
	switch {
	case errors.Is(err, errForbidden):
		return http.StatusForbidden, "forbidden", true
	case errors.Is(err, errQuota):
		return http.StatusTooManyRequests, "quota_exceeded", true
	case errors.Is(err, assistant.ErrBusy):
		return http.StatusConflict, "busy", true
	case errors.Is(err, models.ErrNotConfigured):
		return http.StatusServiceUnavailable, "not_configured", true
	case errors.Is(err, journal.ErrUnavailable):
		return http.StatusConflict, "journal_unavailable", true
	case errors.Is(err, chat.ErrDisabled):
		return http.StatusConflict, "chat_disabled", true
	case errors.Is(err, chat.ErrInvalid), errors.Is(err, assistant.ErrInvalid), errors.Is(err, models.ErrInvalid), errors.Is(err, persona.ErrInvalid), errors.Is(err, settings.ErrInvalid), errors.Is(err, plugin.ErrInvalid), errors.Is(err, sticker.ErrInvalid), errors.Is(err, songbook.ErrInvalid), errors.Is(err, cover.ErrInvalid), errors.Is(err, memory.ErrInvalid), errors.Is(err, connect.ErrInvalid), errors.Is(err, platform.ErrInvalid), errors.Is(err, files.ErrInvalid):
		return http.StatusBadRequest, "invalid_request", true
	case errors.Is(err, platform.ErrRefused):
		return http.StatusBadGateway, "platform_error", true
	case errors.Is(err, store.ErrNotFound):
		return http.StatusNotFound, "not_found", true
	}
	return 0, "", false
}
