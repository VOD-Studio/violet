package mofubot

import (
	"cmp"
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
	"violet-api/internal/domain/shared"
)

const (
	// grantsLookup 限制向一个站点查询权限的时间，慢的站点不拖住其他站点。
	grantsLookup = 8 * time.Second
	// 与接入协议的上限一致。
	maxGrantSites     = 200
	maxGrantRooms     = 200
	maxGrantFunctions = 100
	maxGrantReason    = 200
	// grantCooldown 是 Kizuna 协议规定的被拒绝后再次申请的间隔。
	grantCooldown = 24 * time.Hour
)

// PeerSites 让管理员在 MofuBot 后台管理自动账号在互通站点的权限。
type PeerSites interface {
	// Sites 返回互通的站点域名，不含已经屏蔽的。
	Sites(ctx context.Context) ([]string, error)
	SiteGrants(ctx context.Context, site string, bot shared.ID) (PeerGrants, error)
	// SharedRooms 按持有方列出自动账号已加入的非只读群，不查询对端权限。
	SharedRooms(ctx context.Context, sites []string, bot shared.ID, limit int) (map[string][]GrantRoom, error)
	HasSharedRoom(ctx context.Context, site string, room, bot shared.ID) (bool, error)
	// GrantCard 按联邦 ID 返回 bot 发出的一张申请卡片，本站没有收到时返回空。
	GrantCard(ctx context.Context, card string, bot shared.ID) (*appchat.FederationCard, error)
	// SharedRoom 返回对方持有、自动账号也在里面的一个群，没有时返回 false。
	SharedRoom(ctx context.Context, site string, bot shared.ID) (shared.ID, bool, error)
	// 撤回只影响所指定范围内还没答复的申请，已经获准的权限不变。
	WithdrawGrants(ctx context.Context, site string, bot shared.ID) error
	WithdrawRoomGrants(ctx context.Context, room, bot shared.ID) error
	ReleaseGrants(ctx context.Context, site string, room, bot shared.ID, functions []string) (PeerGrants, error)
}

// GrantsRequest 是管理员在 MofuBot 后台查看、申请或撤回权限，字段与接入协议一致。
type GrantsRequest struct {
	ID string `json:"id"`
	// Action 是 list、room、request、withdraw、withdraw_room、release、pause 或 resume。
	Action    string    `json:"action"`
	Site      string    `json:"site"`
	RoomID    string    `json:"room_id"`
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
	ID   string `json:"id"`
	Name string `json:"name"`
	// RoomID 只在单群查询时回显；Rooms 只在列出站点时提供。
	RoomID     string          `json:"room_id,omitempty"`
	Rooms      []GrantRoom     `json:"rooms,omitempty"`
	Functions  []GrantFunction `json:"functions"`
	Request    *GrantTicket    `json:"request,omitempty"`
	CanRelease bool            `json:"can_release"`
	CanPause   bool            `json:"can_pause"`
	// Problem 说明为什么查不到。
	Problem string `json:"problem,omitempty"`
}

type GrantRoom struct {
	ID   string `json:"id"` // 本站的房间 ID。
	Name string `json:"name"`
	// PendingUntil 是本群最近一次申请的答复期限，没有待答复的申请时为空。只看本站收到的卡片，不为列表逐群查询对端。
	PendingUntil *time.Time `json:"pending_until,omitempty"`
}

type GrantFunction struct {
	Name        string     `json:"name"`
	Title       string     `json:"title"`
	Description string     `json:"description,omitempty"`
	Category    string     `json:"category,omitempty"`
	Ask         string     `json:"ask,omitempty"`
	Revision    string     `json:"revision,omitempty"`
	Approval    bool       `json:"approval,omitempty"`
	Delegation  bool       `json:"delegation,omitempty"`
	Confirm     bool       `json:"confirm,omitempty"`
	Granted     bool       `json:"granted,omitempty"`
	ExpiresAt   *time.Time `json:"expires_at,omitempty"`
	Permanent   bool       `json:"permanent,omitempty"`
	SiteOnly    bool       `json:"site_only,omitempty"`
	GrantScope  string     `json:"grant_scope,omitempty"`
	RoomGranted bool       `json:"room_granted,omitempty"`
	Delegated   bool       `json:"delegated,omitempty"`
	Paused      bool       `json:"paused,omitempty"`
	SitePaused  bool       `json:"site_paused,omitempty"`
}

type GrantTicket struct {
	Status    string    `json:"status"`
	Functions []string  `json:"functions"`
	Reason    string    `json:"reason,omitempty"`
	CreatedAt time.Time `json:"created_at"`
	ExpiresAt time.Time `json:"expires_at"`
	// RequestedBy 是发起申请的人显示的名字；RetryAt 是被拒绝后可以再次申请的时间。取不到时为空。
	RequestedBy string     `json:"requested_by,omitempty"`
	RetryAt     *time.Time `json:"retry_at,omitempty"`
	// ContinueUntil 是申请背后那件事的截止时间，此前获准会接着办。
	ContinueUntil *time.Time `json:"continue_until,omitempty"`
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
		return r.grantSites(ctx, sites, bot.UserID(), now)
	}
	if !slices.Contains(sites, want.Site) {
		return nil, refuse("not_found", "没有和这个网站互通")
	}
	if want.RoomID != "" && (want.Action == "request" || want.Action == "withdraw") {
		return nil, refuse("invalid_arguments", "这个操作仅用于全站授权，请勿指定聊天室")
	}
	switch want.Action {
	case "request":
		return nil, r.requestSite(ctx, want, bot.UserID(), now)
	case "withdraw":
		if err := r.sites.WithdrawGrants(ctx, want.Site, bot.UserID()); err != nil {
			return nil, peerRefusal(err, "对方的跨站服务不允许撤回全站权限申请")
		}
		return nil, nil
	case "room", "withdraw_room":
		return r.manageRoomGrants(ctx, want, bot.UserID(), now)
	case "pause", "resume", "release":
		if want.RoomID != "" {
			return r.manageRoomGrants(ctx, want, bot.UserID(), now)
		}
		return nil, r.changeGrantPolicy(ctx, want, bot.UserID(), shared.ID{}, now)
	}
	return nil, refuse("invalid_arguments", "不支持这个操作")
}

func (r *Rooms) manageRoomGrants(ctx context.Context, want GrantsRequest, bot shared.ID, now time.Time) ([]GrantSite, error) {
	room, err := shared.ParseID(want.RoomID)
	if err != nil || room.IsZero() {
		return nil, refuse("invalid_arguments", "请指定聊天室")
	}
	ok, err := r.sites.HasSharedRoom(ctx, want.Site, room, bot)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, refuse("no_shared_room", "这个群不属于该站点、机器人不在群里，或群已设为只读")
	}
	switch want.Action {
	case "withdraw_room":
		if err := r.sites.WithdrawRoomGrants(ctx, room, bot); err != nil {
			return nil, peerRefusal(err, "对方的跨站服务不允许撤回这个群的权限申请")
		}
		return nil, nil
	case "pause", "resume", "release":
		return nil, r.changeGrantPolicy(ctx, want, bot, room, now)
	}
	ctx, cancel := context.WithTimeout(ctx, grantsLookup)
	defer cancel()
	out := GrantSite{ID: want.Site, Name: want.Site, RoomID: want.RoomID}
	grants, err := r.peers.Grants(ctx, room, bot)
	if err != nil {
		out.Problem = grantProblem(err)
	} else {
		r.fillGrantSite(ctx, &out, room, bot, grants, now)
	}
	return []GrantSite{out}, nil
}

// grantSites 同时向各个站点查询站点级权限；群清单只查本地。一个站点查不到时不影响其他站点。
func (r *Rooms) grantSites(ctx context.Context, sites []string, bot shared.ID, now time.Time) ([]GrantSite, error) {
	sites = sites[:min(len(sites), maxGrantSites)]
	rooms, err := r.sites.SharedRooms(ctx, sites, bot, maxGrantRooms)
	if err != nil {
		return nil, err
	}
	out := make([]GrantSite, len(sites))
	slots := make(chan struct{}, concurrency)
	var wait sync.WaitGroup
	for i, site := range sites {
		wait.Go(func() {
			slots <- struct{}{}
			defer func() { <-slots }()
			ctx, cancel := context.WithTimeout(ctx, grantsLookup)
			defer cancel()
			out[i] = GrantSite{ID: site, Name: site, Rooms: rooms[site]}
			grants, err := r.sites.SiteGrants(ctx, site, bot)
			if err != nil {
				out[i].Problem = grantProblem(err)
				return
			}
			r.fillGrantSite(ctx, &out[i], shared.ID{}, bot, grants, now)
		})
	}
	wait.Wait()
	return out, nil
}

// describeTicket 从本站收到的卡片补上发起人和再次申请的时间。卡片只供显示，取不到时照常返回权限。
func (r *Rooms) describeTicket(ctx context.Context, out *GrantTicket, ticket *PeerTicket, bot shared.ID) {
	if out == nil || ticket.CardID == "" {
		return
	}
	card, err := r.sites.GrantCard(ctx, ticket.CardID, bot)
	if err != nil {
		log.Warn().Err(err).Msg("读取权限申请卡片失败")
	}
	if err != nil || card == nil {
		return
	}
	asker := card.Content.RequestedBy
	if next := card.Content.Continue; next != nil {
		out.ContinueUntil = &next.Until
		// 发起人来自别的站点时，地址只写在 Continue 里。
		asker = cmp.Or(asker, next.AskedBy)
	}
	out.RequestedBy = card.People[asker].Name
	if result := card.Content.Result; out.Status == string(v1.CardRejected) && result != nil && result.At != nil {
		at := result.At.Add(grantCooldown)
		out.RetryAt = &at
	}
}

func grantProblem(err error) string {
	status, detail := appchat.FederationStatus(err)
	if status == http.StatusConflict && (detail.Code == "" || detail.Code == v1.ErrorCodeCapabilityUnsupported) {
		return "对方的跨站服务还不支持给机器人权限。"
	}
	if known, ok := errors.AsType[refusal](peerRefusal(err, "对方的跨站服务不允许查询机器人的权限")); ok {
		return known.message
	}
	return "现在连不上对方，稍后再试。"
}

func (r *Rooms) fillGrantSite(ctx context.Context, g *GrantSite, room, bot shared.ID, grants PeerGrants, now time.Time) {
	pauses, err := r.peerPauses(ctx, bot, g.ID, room)
	if err != nil {
		log.Warn().Err(err).Str("peer", g.ID).Msg("读取跨站功能暂停设置失败")
		g.Problem = "暂时无法核对本站的功能暂停状态。"
	} else {
		g.CanPause = r.pauses != nil
		g.CanRelease = g.CanPause && grants.CanRelease
	}
	functions := grants.Functions[:min(len(grants.Functions), maxGrantFunctions)]
	g.Functions = make([]GrantFunction, 0, len(functions))
	for _, f := range functions {
		pause := pauses[f.Name]
		function := GrantFunction{
			Name: f.Name, Title: f.Title, Description: f.Description, Confirm: f.Risk != v1.FunctionRiskWrite,
			Category: f.Category, Ask: string(f.Ask), Revision: f.Revision, Approval: f.Approval, Delegation: f.Delegation,
			SiteOnly: f.Scope == v1.FunctionScopeSite, Paused: pause.Room || (room.IsZero() && pause.Site),
			SitePaused: !room.IsZero() && pause.Site,
		}
		if grant := grants.grant(f.Name, now); grant != nil {
			function.Granted = true
			function.ExpiresAt = grant.ExpiresAt
			function.GrantScope, function.RoomGranted, function.Delegated = grant.Scope, grant.RoomGranted, grant.Delegated
			// Kizuna 的有效授权不带到期时间时，表示直到被收回。
			function.Permanent = function.ExpiresAt == nil
		} else if i := slices.IndexFunc(grants.Granted, func(v PeerGranted) bool { return v.Name == f.Name }); i >= 0 {
			function.ExpiresAt = grants.Granted[i].ExpiresAt
		}
		g.Functions = append(g.Functions, function)
	}
	if t := grants.Request; t != nil {
		status := t.Status
		if status == string(v1.CardPending) && !grants.waiting(now) {
			status = string(v1.CardExpired)
		}
		g.Request = &GrantTicket{Status: status, Functions: t.Functions, Reason: t.Reason, CreatedAt: t.CreatedAt, ExpiresAt: t.ExpiresAt}
		r.describeTicket(ctx, g.Request, t, bot)
	}
}

// requestSite 申请对方全部聊天室里的权限。申请卡片要发在对方的群里，站长才看得到。
func (r *Rooms) requestSite(ctx context.Context, want GrantsRequest, bot shared.ID, now time.Time) error {
	if len(want.Functions) > maxGrantFunctions {
		return refuse("invalid_arguments", "一次最多申请 %d 项功能", maxGrantFunctions)
	}
	grants, err := r.sites.SiteGrants(ctx, want.Site, bot)
	if err != nil {
		return peerRefusal(err, "对方的跨站服务不允许查询机器人的站点权限，未发送申请")
	}
	if grants.waiting(now) {
		return refuse("already_asked", "上一次申请还在等%s答复，可以先撤回再申请", peerAdmin)
	}
	for _, name := range want.Functions {
		if !slices.ContainsFunc(grants.Functions, func(f PeerFunction) bool { return f.Name == name }) {
			return refuse("invalid_arguments", "对方没有开放 %s", clip(name, maxFunctionName))
		}
	}
	in := PeerGrantRequest{Scope: string(v1.FunctionScopeSite), Functions: want.Functions, Reason: clip(want.Reason, maxGrantReason)}
	if want.All {
		// 只申请后台展示的功能，不能交给对端把 all 展开为自己的完整清单。
		in.Functions = nil
		for _, f := range grants.Functions[:min(len(grants.Functions), maxGrantFunctions)] {
			in.Functions = append(in.Functions, f.Name)
		}
		if len(in.Functions) == 0 {
			return refuse("invalid_arguments", "没有可申请的功能")
		}
	} else if len(in.Functions) == 0 {
		return refuse("invalid_arguments", "要说明申请哪些功能")
	}
	room, ok, err := r.sites.SharedRoom(ctx, want.Site, bot)
	if err != nil {
		return err
	}
	if !ok {
		return refuse("no_shared_room", "机器人还不在对方网站的群里，申请卡片没有地方发。先请对方把它邀请进一个群")
	}
	state, err := r.peers.RequestGrants(ctx, room, bot, in)
	if err != nil {
		return peerRefusal(err, "对方的跨站服务不允许发送这次权限申请")
	}
	if !state.waiting(now) {
		return fmt.Errorf("%s 没有记下申请", want.Site)
	}
	return nil
}
