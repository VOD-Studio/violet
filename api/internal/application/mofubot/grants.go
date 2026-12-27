package mofubot

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"sync"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/rs/zerolog/log"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

const (
	// grantsLookup 限制向一个站点查询权限的时间，慢的站点不拖住其他站点。
	grantsLookup = 8 * time.Second
	// 与接入协议的上限一致。
	maxGrantSites     = 200
	maxGrantFunctions = 100
	maxGrantReason    = 200
)

// PeerSites 让管理员在 MofuBot 后台查看和申请自动账号在其他站点的权限，范围是对方持有的全部聊天室。
type PeerSites interface {
	// Sites 返回互通的站点域名，不含已经屏蔽的。
	Sites(ctx context.Context) ([]string, error)
	SiteGrants(ctx context.Context, site string, bot shared.ID) (PeerGrants, error)
	// WithdrawGrants 撤回还没答复的申请，已经获准的权限不变。
	WithdrawGrants(ctx context.Context, site string, bot shared.ID) error
	// SharedRoom 返回对方持有、自动账号也在里面的一个群，没有时返回 false。
	SharedRoom(ctx context.Context, site string, bot shared.ID) (shared.ID, bool, error)
}

// GrantsRequest 是管理员在 MofuBot 后台查看、申请或撤回权限，字段与接入协议一致。
type GrantsRequest struct {
	ID string `json:"id"`
	// Action 是 list、request 或 withdraw。
	Action    string    `json:"action"`
	Site      string    `json:"site"`
	Functions []string  `json:"functions"`
	All       bool      `json:"all"`
	Reason    string    `json:"reason"`
	ExpiresAt time.Time `json:"expires_at"`
}

// GrantsResult 是对 GrantsRequest 的答复。
type GrantsResult struct {
	Sites []GrantSite  `json:"sites,omitempty"`
	Error *ResultError `json:"error,omitempty"`
}

// GrantSite 是一个互通的站点，以及自动账号在那里的权限。
type GrantSite struct {
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Functions []GrantFunction `json:"functions"`
	Request   *GrantTicket    `json:"request,omitempty"`
	// Problem 说明为什么查不到。
	Problem string `json:"problem,omitempty"`
}

type GrantFunction struct {
	Name        string `json:"name"`
	Title       string `json:"title"`
	Description string `json:"description,omitempty"`
	Confirm     bool   `json:"confirm,omitempty"`
	Granted     bool   `json:"granted,omitempty"`
}

type GrantTicket struct {
	Status    string    `json:"status"`
	Functions []string  `json:"functions"`
	Reason    string    `json:"reason,omitempty"`
	CreatedAt time.Time `json:"created_at"`
	ExpiresAt time.Time `json:"expires_at"`
}

// WithPeerSites 让管理员能在 MofuBot 后台管理自动账号在其他站点的权限。
func (r *Rooms) WithPeerSites(sites PeerSites) *Rooms {
	r.sites = sites
	return r
}

// answerGrants 办理 MofuBot 后台的一次查看、申请或撤回，并把结果送回去。
//
// 申请可能已经在对方那里生效，因此和调用一样不随连接中断而取消，只受有效期限制。
func (s *Service) answerGrants(ctx context.Context, want GrantsRequest) {
	ctx = context.WithoutCancel(ctx)
	work, cancel := context.WithDeadline(ctx, want.ExpiresAt)
	defer cancel()
	result := GrantsResult{}
	sites, err := s.rooms.manageGrants(work, want, time.Now())
	if err != nil {
		result.Error = &ResultError{Code: "unavailable", Message: "本站现在办不了，稍后再试"}
		if known, ok := errors.AsType[refusal](err); ok {
			result.Error = &ResultError{Code: known.code, Message: known.message}
		} else {
			log.Warn().Err(err).Str("action", want.Action).Str("site", want.Site).Msg("办理 MofuBot 在其他站点的权限失败")
		}
	}
	result.Sites = sites
	send, stop := context.WithTimeout(ctx, 30*time.Second)
	defer stop()
	if err := s.client.FinishGrants(send, want.ID, result); err != nil {
		log.Warn().Err(err).Str("action", want.Action).Msg("向 MofuBot 回传权限失败")
	}
}

func (r *Rooms) manageGrants(ctx context.Context, want GrantsRequest, now time.Time) ([]GrantSite, error) {
	bot, err := r.account(ctx)
	if err != nil {
		return nil, err
	}
	if bot == nil {
		return nil, refuse("unavailable", "智能助手的账号已停用，或用户名被其他账号占用")
	}
	sites, err := r.sites.Sites(ctx)
	if err != nil {
		return nil, err
	}
	if want.Action == "list" {
		return r.grantSites(ctx, sites, bot, now), nil
	}
	if !slices.Contains(sites, want.Site) {
		return nil, refuse("not_found", "没有和这个网站互通")
	}
	switch want.Action {
	case "request":
		return nil, r.requestSite(ctx, want, bot, now)
	case "withdraw":
		if err := r.sites.WithdrawGrants(ctx, want.Site, bot.UserID()); err != nil {
			return nil, peerRefusal(err, "对方站点没有接受")
		}
		return nil, nil
	}
	return nil, refuse("invalid_arguments", "不支持这个操作")
}

// grantSites 同时向各个站点查询。一个站点查不到时写明原因，不影响其他站点。
func (r *Rooms) grantSites(ctx context.Context, sites []string, bot *domainchat.Bot, now time.Time) []GrantSite {
	sites = sites[:min(len(sites), maxGrantSites)]
	out := make([]GrantSite, len(sites))
	slots := make(chan struct{}, concurrency)
	var wait sync.WaitGroup
	for i, site := range sites {
		wait.Go(func() {
			slots <- struct{}{}
			defer func() { <-slots }()
			ctx, cancel := context.WithTimeout(ctx, grantsLookup)
			defer cancel()
			out[i] = GrantSite{ID: site, Name: site, Functions: []GrantFunction{}}
			grants, err := r.sites.SiteGrants(ctx, site, bot.UserID())
			if err != nil {
				out[i].Problem = siteProblem(err)
				return
			}
			out[i].fill(grants, now)
		})
	}
	wait.Wait()
	return out
}

func siteProblem(err error) string {
	switch status, _ := appchat.FederationStatus(err); status {
	case http.StatusConflict:
		return "对方的跨站服务还不支持给机器人权限。"
	case http.StatusForbidden:
		return "对方没有允许和本站互通。"
	}
	return "现在连不上对方，稍后再试。"
}

func (g *GrantSite) fill(grants PeerGrants, now time.Time) {
	for _, f := range grants.Functions {
		if !peerUsable(f) || len(g.Functions) == maxGrantFunctions {
			continue
		}
		g.Functions = append(g.Functions, GrantFunction{
			Name: f.Name, Title: f.Title, Description: f.Description, Confirm: f.Risk != v1.FunctionRiskWrite, Granted: grants.granted(f.Name),
		})
	}
	if t := grants.Request; t != nil {
		status := t.Status
		if status == string(v1.CardPending) && !grants.waiting(now) {
			status = string(v1.CardExpired)
		}
		names := make([]string, 0, len(t.Functions))
		for _, name := range t.Functions {
			if slices.ContainsFunc(g.Functions, func(f GrantFunction) bool { return f.Name == name }) {
				names = append(names, name)
			}
		}
		g.Request = &GrantTicket{Status: status, Functions: names, Reason: t.Reason, CreatedAt: t.CreatedAt, ExpiresAt: t.ExpiresAt}
	}
}

// requestSite 申请对方全部聊天室里的权限。申请卡片要发在对方的群里，站长才看得到。
func (r *Rooms) requestSite(ctx context.Context, want GrantsRequest, bot *domainchat.Bot, now time.Time) error {
	grants, err := r.sites.SiteGrants(ctx, want.Site, bot.UserID())
	if err != nil {
		return peerRefusal(err, "对方站点没有接受申请")
	}
	if grants.waiting(now) {
		return refuse("already_asked", "上一次申请还在等%s答复，可以先撤回再申请", peerAdmin)
	}
	for _, name := range want.Functions {
		if !slices.ContainsFunc(grants.Functions, func(f v1.BotFunction) bool { return f.Name == name && peerUsable(f) }) {
			return refuse("invalid_arguments", "对方没有开放 %s", clip(name, maxFunctionName))
		}
	}
	in := PeerGrantRequest{Scope: string(v1.FunctionScopeSite), Functions: want.Functions, All: want.All, Reason: clip(want.Reason, maxGrantReason)}
	if in.All {
		in.Functions = nil
	} else if len(in.Functions) == 0 {
		return refuse("invalid_arguments", "要说明申请哪些功能")
	}
	room, ok, err := r.sites.SharedRoom(ctx, want.Site, bot.UserID())
	if err != nil {
		return err
	}
	if !ok {
		return refuse("no_shared_room", "机器人还不在对方网站的群里，申请卡片没有地方发。先请对方把它邀请进一个群")
	}
	state, err := r.peers.RequestGrants(ctx, room, bot.UserID(), in)
	if err != nil {
		return peerRefusal(err, "对方站点没有接受申请")
	}
	if !state.waiting(now) {
		return fmt.Errorf("%s 没有记下申请", want.Site)
	}
	return nil
}
