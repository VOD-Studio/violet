package mofubot

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"

	appchat "violet-api/internal/application/chat"
	app "violet-api/internal/application/mofubot"
	"violet-api/internal/domain/shared"
)

// PeerDirectory 读取跨站聊天室在本站的记录。
type PeerDirectory interface {
	Room(ctx context.Context, room uuid.UUID) (v1.Room, error)
	Members(ctx context.Context, room uuid.UUID) (v1.RoomMemberListResponse, error)
	MessageAddress(ctx context.Context, room, message uuid.UUID) (string, error)
	// SharedRoom 返回 owner 持有、member 也在里面的一个群，没有时返回 uuid.Nil。
	SharedRoom(ctx context.Context, owner string, member uuid.UUID) (uuid.UUID, error)
	SharedRooms(ctx context.Context, owners []string, member uuid.UUID, limit int) (map[string][]app.GrantRoom, error)
	HasSharedRoom(ctx context.Context, owner string, room, member uuid.UUID) (bool, error)
	GrantCard(ctx context.Context, address string, bot uuid.UUID) (*appchat.FederationCard, error)
}

// Peers 经 Kizuna 边车的本地接口查询、申请和使用其他站点开放给机器人的功能。
type Peers struct {
	directory             PeerDirectory
	local, secret, domain string
	http                  *http.Client
}

func NewPeers(directory PeerDirectory, local, secret, domain string) *Peers {
	return &Peers{directory: directory, local: strings.TrimRight(local, "/"), secret: secret, domain: domain, http: &http.Client{
		Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

var (
	_ app.PeerRooms = (*Peers)(nil)
	_ app.PeerSites = (*Peers)(nil)
)

func (p *Peers) Host(ctx context.Context, room shared.ID) (string, error) {
	found, err := p.directory.Room(ctx, room.UUID())
	if status, _ := appchat.FederationStatus(err); err != nil && status == http.StatusNotFound {
		return "", nil
	}
	if err != nil || !found.Federated || found.ReadOnly || found.OwnerDomain == p.domain {
		return "", err
	}
	return found.OwnerDomain, nil
}

// LocalAddress 返回本站用户在联邦中的完整地址（用于私聊指令或自动邀请已被移出群聊的本站成员）。
func (p *Peers) LocalAddress(localUserID string) string {
	if p.domain == "" || localUserID == "" {
		return ""
	}
	return localUserID + "@" + p.domain
}

// IsReadOnly 判断跨站镜像群是否已进入只读归档状态。
func (p *Peers) IsReadOnly(ctx context.Context, room shared.ID) (bool, error) {
	found, err := p.directory.Room(ctx, room.UUID())
	if status, _ := appchat.FederationStatus(err); err != nil && status == http.StatusNotFound {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return found.Federated && found.ReadOnly, nil
}

func (p *Peers) Members(ctx context.Context, room shared.ID) ([]app.PeerMember, error) {
	list, err := p.directory.Members(ctx, room.UUID())
	if err != nil {
		return nil, err
	}
	out := make([]app.PeerMember, 0, len(list.Items))
	for _, m := range list.Items {
		if !m.Active {
			continue
		}
		member := app.PeerMember{UserID: m.LocalUserID, Address: m.FederationID, Local: !m.IsShadow, Bot: m.IsBot, Role: m.Role}
		if member.Local {
			member.Address = m.LocalUserID + "@" + p.domain
		}
		out = append(out, member)
	}
	return out, nil
}

func (p *Peers) MessageAddress(ctx context.Context, room, message shared.ID) (string, error) {
	return p.directory.MessageAddress(ctx, room.UUID(), message.UUID())
}

func (p *Peers) Grants(ctx context.Context, room, bot shared.ID) (out app.PeerGrants, err error) {
	err = p.do(ctx, http.MethodGet, roomGrantsPath(room, bot), nil, &out)
	return
}

func (p *Peers) RequestGrants(ctx context.Context, room, bot shared.ID, in app.PeerGrantRequest) (out app.PeerGrants, err error) {
	err = p.do(ctx, http.MethodPut, grantsPath(bot), struct {
		LocalRoomID string `json:"local_room_id"`
		app.PeerGrantRequest
	}{room.String(), in}, &out)
	return
}

func (p *Peers) Sites(ctx context.Context) ([]string, error) {
	var list struct {
		Items []struct {
			Domain  string `json:"domain"`
			Blocked bool   `json:"blocked"`
		} `json:"items"`
	}
	if err := p.do(ctx, http.MethodGet, "/local/v1/peers", nil, &list); err != nil {
		return nil, err
	}
	out := make([]string, 0, len(list.Items))
	for _, peer := range list.Items {
		if !peer.Blocked {
			out = append(out, peer.Domain)
		}
	}
	slices.Sort(out)
	return out, nil
}

func (p *Peers) SiteGrants(ctx context.Context, site string, bot shared.ID) (out app.PeerGrants, err error) {
	err = p.do(ctx, http.MethodGet, grantsPath(bot)+"?peer="+url.QueryEscape(site), nil, &out)
	return
}

func (p *Peers) WithdrawGrants(ctx context.Context, site string, bot shared.ID) error {
	return p.do(ctx, http.MethodDelete, grantsPath(bot)+"?peer="+url.QueryEscape(site), nil, nil)
}

func (p *Peers) WithdrawRoomGrants(ctx context.Context, room, bot shared.ID) error {
	return p.do(ctx, http.MethodDelete, roomGrantsPath(room, bot), nil, nil)
}

func (p *Peers) ReleaseGrants(ctx context.Context, site string, room, bot shared.ID, functions []string) (out app.PeerGrants, err error) {
	in := struct {
		Peer        string   `json:"peer,omitempty"`
		LocalRoomID string   `json:"local_room_id,omitempty"`
		Functions   []string `json:"functions"`
	}{Peer: site, Functions: functions}
	if !room.IsZero() {
		in.Peer, in.LocalRoomID = "", room.String()
	}
	err = p.do(ctx, http.MethodPost, grantsPath(bot)+"/release", in, &out)
	return
}

func (p *Peers) SharedRooms(ctx context.Context, sites []string, bot shared.ID, limit int) (map[string][]app.GrantRoom, error) {
	return p.directory.SharedRooms(ctx, sites, bot.UUID(), limit)
}

func (p *Peers) HasSharedRoom(ctx context.Context, site string, room, bot shared.ID) (bool, error) {
	return p.directory.HasSharedRoom(ctx, site, room.UUID(), bot.UUID())
}

func (p *Peers) GrantCard(ctx context.Context, card string, bot shared.ID) (*appchat.FederationCard, error) {
	return p.directory.GrantCard(ctx, card, bot.UUID())
}

func (p *Peers) SharedRoom(ctx context.Context, site string, bot shared.ID) (shared.ID, bool, error) {
	room, err := p.directory.SharedRoom(ctx, site, bot.UUID())
	return shared.IDFromUUID(room), room != uuid.Nil, err
}

func (p *Peers) Call(ctx context.Context, room, bot shared.ID, in app.PeerCall) (out app.PeerCallState, err error) {
	err = p.do(ctx, http.MethodPost, "/local/v1/rooms/"+room.String()+"/bot-calls", struct {
		ActorLocalUserID string `json:"actor_local_user_id"`
		app.PeerCall
	}{bot.String(), in}, &out)
	return
}

func grantsPath(bot shared.ID) string { return "/local/v1/bots/" + bot.String() + "/peer-grants" }

func roomGrantsPath(room, bot shared.ID) string {
	return grantsPath(bot) + "?local_room_id=" + room.String()
}

func (p *Peers) do(ctx context.Context, method, path string, in, out any) error {
	var body io.Reader
	if in != nil {
		raw, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, p.local+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+p.secret)
	req.Header.Set("Content-Type", "application/json")
	resp, err := p.http.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	switch {
	case resp.StatusCode >= 200 && resp.StatusCode < 300:
		if out == nil {
			return nil
		}
		return json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(out)
	case resp.StatusCode >= 400 && resp.StatusCode < 500:
		var known v1.ErrorResponse
		_ = json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(&known)
		return appchat.FederationError{Status: resp.StatusCode, Code: known.Error.Code}
	}
	return fmt.Errorf("边车本地接口返回 HTTP %d", resp.StatusCode)
}
