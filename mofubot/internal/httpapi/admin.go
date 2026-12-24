package httpapi

import (
	"context"
	"database/sql"
	"encoding/base64"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/chat"
	"github.com/VOD-Studio/mofubot/internal/connect"
	"github.com/VOD-Studio/mofubot/internal/journal"
	"github.com/VOD-Studio/mofubot/internal/knowledge"
	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/models"
	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/internal/voice"
)

// respond 输出结果；v 为 nil 时返回 204。
func respond(w http.ResponseWriter, r *http.Request, v any, err error) {
	switch {
	case err != nil:
		fail(w, r, err)
	case v == nil:
		w.WriteHeader(http.StatusNoContent)
	default:
		writeJSON(w, http.StatusOK, v)
	}
}

// save 注册一个读取请求体并保存的后台接口。
func save[In, Out any](s *Server, pattern string, limit int64, h func(context.Context, *http.Request, In) (Out, error)) {
	s.admin(pattern, func(w http.ResponseWriter, r *http.Request) {
		var in In
		if !decode(w, r, limit, &in) {
			return
		}
		out, err := h(r.Context(), r, in)
		respond(w, r, out, err)
	})
}

func (s *Server) remove(pattern string, h func(context.Context, string) error) {
	s.admin(pattern, func(w http.ResponseWriter, r *http.Request) { respond(w, r, nil, h(r.Context(), r.PathValue("id"))) })
}

// respondModel 把模型服务的错误原样交给后台。
func respondModel(w http.ResponseWriter, r *http.Request, v any, err error) {
	if err == nil || errors.Is(err, store.ErrNotFound) || errors.Is(err, models.ErrInvalid) {
		respond(w, r, v, err)
		return
	}
	writeError(w, http.StatusBadGateway, "model_error", err.Error())
}

func (s *Server) assistantAdminRoutes() {
	a := s.Assistant
	s.admin("GET /v1/admin/models", func(w http.ResponseWriter, r *http.Request) {
		providers, err := a.Models.Providers(r.Context())
		if err != nil {
			fail(w, r, err)
			return
		}
		list, err := a.Models.Models(r.Context())
		if err != nil {
			fail(w, r, err)
			return
		}
		routes, err := a.Models.Routes(r.Context())
		if err != nil {
			fail(w, r, err)
			return
		}
		summary, err := a.Models.Summary(r.Context(), 30)
		if err != nil {
			fail(w, r, err)
			return
		}
		untouched, err := a.Models.Untouched(r.Context())
		respond(w, r, map[string]any{"spend": summary.Spend, "speed": summary.Speed, "faults": summary.Faults, "kinds": llm.Kinds(), "vendors": llm.Vendors(), "untouched": untouched, "tasks": models.Tasks, "providers": providers, "models": list, "routes": routes}, err)
	})
	save(s, "PUT /v1/admin/providers", 256<<10, func(ctx context.Context, _ *http.Request, in models.Provider) (*models.Provider, error) {
		return a.Models.SaveProvider(ctx, in)
	})
	s.remove("DELETE /v1/admin/providers/{id}", a.Models.DeleteProvider)
	s.admin("POST /v1/admin/providers/{id}/merge", func(w http.ResponseWriter, r *http.Request) {
		out, err := a.Models.MergeProviders(r.Context(), r.PathValue("id"))
		a.Knowledge.Wake()
		respond(w, r, out, err)
	})
	// 后台需要看到供应商的原始说明才能排查配置，因此下面两项不隐藏错误。
	s.admin("GET /v1/admin/providers/{id}/catalog", func(w http.ResponseWriter, r *http.Request) {
		list, err := a.Models.Catalog(r.Context(), r.PathValue("id"))
		respondModel(w, r, map[string]any{"models": list, "pricing": a.Models.Pricing()}, err)
	})
	s.admin("GET /v1/admin/providers/{id}/balance", func(w http.ResponseWriter, r *http.Request) {
		list, err := a.Models.Balances(r.Context(), r.PathValue("id"))
		respondModel(w, r, map[string]any{"keys": list}, err)
	})
	s.admin("POST /v1/admin/providers/{id}/detect", func(w http.ResponseWriter, r *http.Request) {
		out, err := a.Models.Detect(context.WithoutCancel(r.Context()), r.PathValue("id"))
		a.Knowledge.Wake()
		respondModel(w, r, out, err)
	})
	save(s, "PUT /v1/admin/models", 64<<10, func(ctx context.Context, _ *http.Request, in models.Model) (*models.Model, error) {
		return a.Models.SubmitModel(ctx, in)
	})
	s.remove("DELETE /v1/admin/models/{id}", a.Models.DeleteModel)
	s.admin("POST /v1/admin/models/{id}/test", func(w http.ResponseWriter, r *http.Request) {
		reply, err := a.Models.TestModel(r.Context(), r.PathValue("id"))
		if err != nil {
			// 后台需要看到供应商的原始说明才能排查配置。
			writeError(w, http.StatusBadGateway, "model_error", err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"reply": reply})
	})
	save(s, "PUT /v1/admin/routes/{task}", 16<<10, func(ctx context.Context, r *http.Request, in struct {
		Models []string `json:"models"`
	}) (map[string]bool, error) {
		err := a.Models.SetRoute(ctx, r.PathValue("task"), in.Models)
		a.Knowledge.Wake()
		return map[string]bool{"ready": a.Models.Ready(ctx, r.PathValue("task"))}, err
	})
	s.admin("GET /v1/admin/usage", func(w http.ResponseWriter, r *http.Request) {
		days, _ := strconv.Atoi(r.URL.Query().Get("days"))
		if days <= 0 || days > 366 {
			days = 30
		}
		// 浏览器所在时区与 UTC 相差的分钟数
		offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
		offset = max(-14*60, min(offset, 14*60))
		rows, failures, err := a.Models.Usage(r.Context(), days, time.Duration(offset)*time.Minute)
		respond(w, r, map[string]any{"usage": rows, "failures": failures}, err)
	})

	s.personaRoutes()
	s.remove("DELETE /v1/admin/personas/{id}", a.Personas.Delete)
	save(s, "PUT /v1/admin/personas/{id}/voices", 64<<10, func(ctx context.Context, r *http.Request, in struct {
		Voices map[string]string `json:"voices"`
	}) (map[string]any, error) {
		return map[string]any{}, a.Personas.SetVoices(ctx, r.PathValue("id"), in.Voices)
	})
	s.admin("GET /v1/admin/models/{id}/voices", func(w http.ResponseWriter, r *http.Request) {
		list, err := a.Models.Voices(r.Context(), r.PathValue("id"))
		if list == nil {
			list = []llm.Voice{}
		}
		respondModel(w, r, map[string]any{"voices": list}, err)
	})
	// 没有选音色时会自动用哪个。人设可以还没有保存。
	s.admin("POST /v1/admin/models/{id}/voice-match", func(w http.ResponseWriter, r *http.Request) {
		var in persona.Persona
		if !decode(w, r, 1<<20, &in) {
			return
		}
		match, err := a.Models.MatchFor(r.Context(), r.PathValue("id"), voice.Of(in))
		respondModel(w, r, map[string]any{"voice": match}, err)
	})
	// 用还没有保存的人设试听，说它的开场白。
	s.admin("POST /v1/admin/auditions", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Model   string          `json:"model"`
			Persona persona.Persona `json:"persona"`
		}
		if !decode(w, r, 1<<20, &in) {
			return
		}
		if err := in.Persona.ValidateVoice(); err != nil {
			respond(w, r, nil, err)
			return
		}
		sound, err := a.Models.Audition(r.Context(), in.Model, voice.Sample(in.Persona), voice.Of(in.Persona))
		if err != nil {
			respondModel(w, r, nil, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"voice": "data:" + sound.MIME + ";base64," + base64.StdEncoding.EncodeToString(sound.Data)})
	})
	s.admin("POST /v1/admin/rehearsals", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Site     string          `json:"site"`
			Persona  persona.Persona `json:"persona"`
			Messages []chat.Line     `json:"messages"`
			// Room 不为空时在这个群里试，使用网站选用的人设。
			Room string `json:"room"`
		}
		if !decode(w, r, 1<<20, &in) {
			return
		}
		current, err := s.Sites.Get(r.Context(), in.Site)
		if err != nil {
			respond(w, r, nil, err)
			return
		}
		var out *chat.Rehearsal
		if in.Room != "" {
			out, err = s.Chat.RehearseIn(r.Context(), current, in.Room, in.Messages)
		} else {
			out, err = s.Chat.Rehearse(r.Context(), current, in.Persona, in.Messages)
		}
		if errors.Is(err, persona.ErrInvalid) || errors.Is(err, chat.ErrInvalid) {
			respond(w, r, nil, err)
			return
		}
		respondModel(w, r, out, err)
	})
	// 下面两个接口供 mofubot exam 检查回答质量，会消耗模型额度，不留下记录。
	s.admin("POST /v1/admin/sites/{id}/answers", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Text string `json:"text"`
		}
		if !decode(w, r, 64<<10, &in) {
			return
		}
		current, err := s.Sites.Get(r.Context(), r.PathValue("id"))
		if err != nil {
			respond(w, r, nil, err)
			return
		}
		text, sources, err := a.Answer(r.Context(), current, in.Text)
		out := map[string]any{"text": text, "sources": []string{}}
		for _, v := range sources {
			out["sources"] = append(out["sources"].([]string), v.URL)
		}
		respondModel(w, r, out, err)
	})
	s.admin("POST /v1/admin/sites/{id}/judgements", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Lines []chat.NamedLine `json:"lines"`
		}
		if !decode(w, r, 256<<10, &in) {
			return
		}
		current, err := s.Sites.Get(r.Context(), r.PathValue("id"))
		if err != nil {
			respond(w, r, nil, err)
			return
		}
		out, err := s.Chat.Judge(r.Context(), current, in.Lines)
		if errors.Is(err, chat.ErrInvalid) {
			respond(w, r, nil, err)
			return
		}
		respondModel(w, r, out, err)
	})
	s.admin("POST /v1/admin/persona-drafts", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Idea string           `json:"idea"`
			Base *persona.Persona `json:"base"`
		}
		if !decode(w, r, 1<<20, &in) {
			return
		}
		out, err := a.DraftPersona(r.Context(), in.Idea, in.Base)
		if errors.Is(err, persona.ErrInvalid) {
			respond(w, r, nil, err)
			return
		}
		respondModel(w, r, out, err)
	})

	s.admin("GET /v1/admin/logs", func(w http.ResponseWriter, r *http.Request) {
		respond(w, r, map[string]any{"lines": s.Logs.Lines()}, nil)
	})
	s.admin("GET /v1/admin/backup", s.backup)
	s.admin("GET /v1/admin/sites/{id}/export", s.exportSite)
	s.admin("POST /v1/admin/sites/{id}/import", s.importSite)
	s.admin("GET /v1/admin/status", s.status)
	s.admin("GET /v1/admin/sites/{id}/traces", func(w http.ResponseWriter, r *http.Request) {
		list, err := a.Traces(r.Context(), r.PathValue("id"))
		respond(w, r, map[string]any{"traces": list}, err)
	})
	s.admin("GET /v1/admin/sites/{id}/traces/{trace}", func(w http.ResponseWriter, r *http.Request) {
		t, err := a.Trace(r.Context(), r.PathValue("id"), r.PathValue("trace"))
		respond(w, r, t, err)
	})

	connections := func() map[string]any {
		return map[string]any{"settings": s.Connections.Settings(), "status": s.Connections.Status(), "search_kinds": connect.SearchKinds()}
	}
	s.admin("GET /v1/admin/connections", func(w http.ResponseWriter, r *http.Request) { respond(w, r, connections(), nil) })
	save(s, "PUT /v1/admin/connections", 256<<10, func(ctx context.Context, _ *http.Request, in connect.Settings) (map[string]any, error) {
		_, err := s.Connections.Save(ctx, in)
		return connections(), err
	})
	s.admin("GET /v1/admin/connections/runs", func(w http.ResponseWriter, r *http.Request) {
		list, err := s.Connections.Runs(r.Context())
		respond(w, r, map[string]any{"runs": list}, err)
	})
	s.admin("POST /v1/admin/connections/search", func(w http.ResponseWriter, r *http.Request) {
		result, err := s.Connections.TestSearch(r.Context())
		if err != nil {
			// 后台需要看到各个服务的原始说明才能排查。
			writeError(w, http.StatusBadGateway, "search_error", err.Error())
			return
		}
		writeJSON(w, http.StatusOK, result)
	})

	s.admin("GET /v1/admin/sites/{id}/settings", func(w http.ResponseWriter, r *http.Request) {
		v, err := a.Settings.Get(r.Context(), r.PathValue("id"))
		respond(w, r, v, err)
	})
	save(s, "PUT /v1/admin/sites/{id}/settings", 256<<10, func(ctx context.Context, r *http.Request, in settings.Settings) (settings.Settings, error) {
		siteID := r.PathValue("id")
		before, err := a.Settings.Get(ctx, siteID)
		if err != nil {
			return in, err
		}
		if err := a.Settings.Save(ctx, siteID, in); err != nil {
			return in, err
		}
		if in.PersonaID != before.PersonaID || in.FollowPersona && !before.FollowPersona {
			s.introduce(ctx, siteID)
		}
		if in.PersonaID != before.PersonaID {
			s.preparePersonaStickers(ctx, in.PersonaID)
		}
		return a.Settings.Get(ctx, siteID)
	})
	s.admin("GET /v1/admin/prompts", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{
			settings.PromptWindow: assistant.WindowRules, settings.PromptGroup: chat.GroupRules, settings.PromptDirect: chat.DirectRules,
			settings.PromptComment: chat.CommentRules, settings.PromptConsider: chat.ConsiderRules,
		})
	})
	s.admin("GET /v1/admin/sites/{id}/rooms", func(w http.ResponseWriter, r *http.Request) {
		list, err := s.Chat.Rooms(r.Context(), r.PathValue("id"))
		respond(w, r, map[string]any{"rooms": list}, err)
	})
	// 聊天室的编号由网站决定，可能含有斜杠，因此放在查询参数里。
	s.admin("GET /v1/admin/sites/{id}/observation", func(w http.ResponseWriter, r *http.Request) {
		out, err := s.Chat.Observe(r.Context(), r.PathValue("id"), r.URL.Query().Get("room"))
		respond(w, r, out, err)
	})
	save(s, "PUT /v1/admin/sites/{id}/rooms", 4<<10, func(ctx context.Context, r *http.Request, in chat.Room) (*chat.Room, error) {
		return s.Chat.SaveRoom(ctx, r.PathValue("id"), in)
	})
	s.admin("GET /v1/admin/sites/{id}/learned", func(w http.ResponseWriter, r *http.Request) {
		list, err := s.Chat.Learned(r.Context(), r.PathValue("id"))
		respond(w, r, map[string]any{"learned": list}, err)
	})
	save(s, "PUT /v1/admin/sites/{id}/learned", 4<<10, func(ctx context.Context, r *http.Request, in chat.Learned) (*chat.Learned, error) {
		return s.Chat.SaveLearned(ctx, r.PathValue("id"), in)
	})
	s.admin("DELETE /v1/admin/sites/{id}/learned/{learned}", func(w http.ResponseWriter, r *http.Request) {
		err := s.Chat.DeleteLearned(r.Context(), r.PathValue("id"), r.PathValue("learned"))
		respond(w, r, map[string]any{}, err)
	})
	s.admin("GET /v1/admin/sites/{id}/memories", func(w http.ResponseWriter, r *http.Request) {
		list, err := s.Chat.Memories(r.Context(), r.PathValue("id"))
		respond(w, r, map[string]any{"memories": list}, err)
	})
	save(s, "PUT /v1/admin/sites/{id}/memories", 4<<10, func(ctx context.Context, r *http.Request, in chat.RoomMemory) (*chat.RoomMemory, error) {
		return s.Chat.SaveMemory(ctx, r.PathValue("id"), in)
	})
	s.admin("POST /v1/admin/sites/{id}/memories/revisions", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			RoomID string `json:"room_id"`
			Text   string `json:"text"`
		}
		if !decode(w, r, 8<<10, &in) {
			return
		}
		list, err := s.Chat.Revise(r.Context(), r.PathValue("id"), in.RoomID, in.Text)
		if errors.Is(err, chat.ErrInvalid) {
			respond(w, r, nil, err)
			return
		}
		respondModel(w, r, map[string]any{"changes": list}, err)
	})
	s.admin("DELETE /v1/admin/sites/{id}/memories/{memory}", func(w http.ResponseWriter, r *http.Request) {
		err := s.Chat.DeleteMemory(r.Context(), r.PathValue("id"), r.PathValue("memory"))
		respond(w, r, map[string]any{}, err)
	})
	s.admin("GET /v1/admin/sites/{id}/journal", func(w http.ResponseWriter, r *http.Request) {
		type function struct {
			Name  string `json:"name"`
			Title string `json:"title"`
		}
		list, err := s.Journal.Functions(r.Context(), r.PathValue("id"))
		functions := make([]function, len(list))
		for i, f := range list {
			functions[i] = function{f.Name, f.Title}
		}
		entries := []journal.Entry{}
		if err == nil {
			entries, err = s.Journal.Entries(r.Context(), r.PathValue("id"), 30)
		}
		respond(w, r, map[string]any{"functions": functions, "entries": entries}, err)
	})
	s.admin("POST /v1/admin/sites/{id}/journal/{kind}", func(w http.ResponseWriter, r *http.Request) {
		err := s.Journal.WriteNow(r.Context(), r.PathValue("id"), r.PathValue("kind"))
		respond(w, r, map[string]any{}, err)
	})
	s.admin("GET /v1/admin/sites/{id}/documents", func(w http.ResponseWriter, r *http.Request) {
		list, err := s.Sites.AddedList(r.Context(), r.PathValue("id"))
		respond(w, r, map[string]any{"documents": list}, err)
	})
	s.admin("GET /v1/admin/sites/{id}/documents/{document}", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.Sites.Added(r.Context(), r.PathValue("id"), r.PathValue("document"))
		respond(w, r, v, err)
	})
	save(s, "PUT /v1/admin/sites/{id}/documents", 2<<20, func(ctx context.Context, r *http.Request, in site.Added) (*site.Added, error) {
		return s.Sites.SaveAdded(ctx, r.PathValue("id"), in)
	})
	s.admin("DELETE /v1/admin/sites/{id}/documents/{document}", func(w http.ResponseWriter, r *http.Request) {
		err := s.Sites.DeleteAdded(r.Context(), r.PathValue("id"), r.PathValue("document"))
		respond(w, r, map[string]any{}, err)
	})
	s.admin("GET /v1/admin/sites/{id}/search", func(w http.ResponseWriter, r *http.Request) {
		hits, err := a.Knowledge.Search(r.Context(), r.PathValue("id"), knowledge.Query{Text: r.URL.Query().Get("q"), Limit: 10})
		respond(w, r, map[string]any{"hits": hits}, err)
	})
	s.admin("GET /v1/admin/sites/{id}/calls", func(w http.ResponseWriter, r *http.Request) {
		type entry struct {
			ID         string    `json:"id"`
			Function   string    `json:"function"`
			UserID     string    `json:"user_id"`
			Risk       string    `json:"risk"`
			Arguments  string    `json:"arguments"`
			Status     string    `json:"status"`
			Message    string    `json:"message"`
			CreatedAt  time.Time `json:"created_at"`
			DurationMS int64     `json:"duration_ms"`
		}
		list, err := store.Query(r.Context(), a.DB.Read, func(rows *sql.Rows) (e entry, err error) {
			var created, finished int64
			err = rows.Scan(&e.ID, &e.Function, &e.UserID, &e.Risk, &e.Arguments, &e.Status, &e.Message, &created, &finished)
			e.CreatedAt = time.Unix(created, 0).UTC()
			if finished > 0 {
				e.DurationMS = (finished - created) * 1000
			}
			return e, err
		}, `SELECT id, function, user_id, risk, arguments, status, message, created_at, finished_at FROM call_log WHERE site_id = ? ORDER BY created_at DESC, id LIMIT 200`, r.PathValue("id"))
		respond(w, r, map[string]any{"calls": list}, err)
	})
}
