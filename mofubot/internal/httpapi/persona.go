package httpapi

import (
	"context"
	"log/slog"
	"net/http"

	"github.com/VOD-Studio/mofubot/internal/mood"
	"github.com/VOD-Studio/mofubot/internal/persona"
	"github.com/VOD-Studio/mofubot/protocol"
)

// duty 是一个网站现在由谁当值，和他的心情。
type duty struct {
	Persona string    `json:"persona"`
	Mood    mood.Mood `json:"mood"`
}

func (s *Server) personaRoutes() {
	a := s.Assistant
	s.admin("GET /v1/admin/personas", func(w http.ResponseWriter, r *http.Request) {
		library, err := a.Personas.Library(r.Context())
		if err != nil {
			respond(w, r, nil, err)
			return
		}
		onDuty, err := s.duties(r.Context())
		respond(w, r, struct {
			*persona.Library
			OnDuty map[string]duty `json:"on_duty"`
		}{library, onDuty}, err)
	})
	save(s, "PUT /v1/admin/personas", 1<<20, func(ctx context.Context, _ *http.Request, in struct {
		persona.Persona
		// Replaces 是另存之前的人设，正在用它的网站一起换成新的这份。
		Replaces string `json:"replaces"`
	}) (*persona.Persona, error) {
		saved, err := a.Personas.Save(ctx, in.Persona)
		if err != nil {
			return nil, err
		}
		onDuty, err := s.duties(ctx)
		if err != nil {
			return nil, err
		}
		for siteID, v := range onDuty {
			switch v.Persona {
			case saved.ID:
				s.introduce(ctx, siteID)
			case in.Replaces:
				if err := s.appoint(ctx, siteID, saved.ID); err != nil {
					return nil, err
				}
			}
		}
		return saved, nil
	})
	save(s, "PUT /v1/admin/sites/{id}/persona", 1<<10, func(ctx context.Context, r *http.Request, in struct {
		PersonaID string `json:"persona_id"`
	}) (map[string]any, error) {
		return map[string]any{}, s.appoint(ctx, r.PathValue("id"), in.PersonaID)
	})
}

func (s *Server) duties(ctx context.Context) (map[string]duty, error) {
	sites, err := s.Sites.List(ctx)
	if err != nil {
		return nil, err
	}
	out := map[string]duty{}
	for _, v := range sites {
		config, err := s.Assistant.Settings.Get(ctx, v.ID)
		if err != nil {
			return nil, err
		}
		p, err := s.Assistant.Personas.Get(ctx, config.PersonaID)
		if err != nil {
			return nil, err
		}
		out[v.ID] = duty{p.ID, s.Assistant.Moods.Current(ctx, v.ID, p)}
	}
	return out, nil
}

// appoint 让一个人设在网站当值。
func (s *Server) appoint(ctx context.Context, siteID, personaID string) error {
	if err := s.Assistant.Settings.SetPersona(ctx, siteID, personaID); err != nil {
		return err
	}
	s.introduce(ctx, siteID)
	s.preparePersonaStickers(ctx, personaID)
	return nil
}

// preparePersonaStickers 切到带默认套组的人设时自动登记其套组，不阻塞切换。
func (s *Server) preparePersonaStickers(ctx context.Context, personaID string) {
	if s.Stickers == nil {
		return
	}
	p, err := s.Assistant.Personas.Get(ctx, personaID)
	if err != nil {
		return
	}
	if err := s.Stickers.EnsurePersonaKit(ctx, p); err != nil {
		slog.Warn("没有登记人设默认表情套组", "persona", personaID, "error", err)
	}
}

// introduce 请网站把聊天账号的名字和头像换成当值人设的。网站没有连上时不换，不影响保存。
func (s *Server) introduce(ctx context.Context, siteID string) {
	config, err := s.Assistant.Settings.Get(ctx, siteID)
	if err != nil || !config.FollowPersona {
		return
	}
	p, err := s.Assistant.Personas.Get(ctx, config.PersonaID)
	if err == nil {
		err = s.Broker.Introduce(siteID, protocol.Profile{Name: p.Name, Avatar: p.Avatar})
	}
	if err != nil {
		slog.Warn("没有换成人设的名字和头像", "site", siteID, "error", err)
	}
}
