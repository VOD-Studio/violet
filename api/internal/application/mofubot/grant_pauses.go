package mofubot

import (
	"context"
	"regexp"
	"slices"
	"time"

	"github.com/rs/zerolog/log"

	"violet-api/internal/domain/shared"
)

// GrantPause 区分当前群暂停和从持有站继承的暂停。全站查询只返回 Site。
type GrantPause struct {
	Site, Room bool
}

// PeerGrantPauses 按机器人、对端、群和功能保留本站的停用决定。
type PeerGrantPauses interface {
	Pauses(ctx context.Context, bot shared.ID, peer string, room shared.ID) (map[string]GrantPause, error)
	SetPaused(ctx context.Context, bot shared.ID, peer string, room shared.ID, functions []string, paused bool) error
}

func (r *Rooms) WithGrantPauses(pauses PeerGrantPauses) *Rooms {
	r.pauses = pauses
	return r
}

func (r *Rooms) peerPauses(ctx context.Context, bot shared.ID, site string, room shared.ID) (map[string]GrantPause, error) {
	if r.pauses == nil {
		return nil, nil
	}
	return r.pauses.Pauses(ctx, bot, site, room)
}

var grantFunctionName = regexp.MustCompile(`^[a-z][a-z0-9_.]{1,63}$`)

func (r *Rooms) changeGrantPolicy(ctx context.Context, want GrantsRequest, bot, room shared.ID, now time.Time) error {
	if r.pauses == nil {
		return refuse("unavailable", "本站没有启用跨站功能暂停设置")
	}
	if want.All || len(want.Functions) == 0 || len(want.Functions) > maxGrantFunctions {
		return refuse("invalid_arguments", "请明确列出要操作的功能")
	}
	for _, name := range want.Functions {
		if !grantFunctionName.MatchString(name) {
			return refuse("invalid_arguments", "功能名称不符合对方协议")
		}
	}
	functions := slices.Compact(slices.Sorted(slices.Values(want.Functions)))
	if want.Action == "release" {
		var state PeerGrants
		var err error
		if room.IsZero() {
			state, err = r.sites.SiteGrants(ctx, want.Site, bot)
		} else {
			state, err = r.peers.Grants(ctx, room, bot)
		}
		if err != nil {
			return peerRefusal(err, "对方不允许查询该范围的权限，未交还任何功能")
		}
		if !state.CanRelease {
			return refuse("unavailable", "跨站服务还不支持交还授权，仍可在本站暂停使用")
		}
		for _, name := range functions {
			grant := state.grant(name, now)
			if grant == nil || (room.IsZero() && grant.Scope != "site") || (!room.IsZero() && !grant.RoomGranted && grant.Scope != "room") {
				return refuse("conflict", "该范围没有「%s」的有效直接授权，未交还任何功能", name)
			}
		}
	}
	// 先禁止本站再次自动申请，避免远端已交还却在本站落库前重新申请。
	if err := r.pauses.SetPaused(ctx, bot, want.Site, room, functions, want.Action != "resume"); err != nil {
		return err
	}
	if want.Action != "release" {
		return nil
	}
	if _, err := r.sites.ReleaseGrants(ctx, want.Site, room, bot, functions); err != nil {
		log.Warn().Err(err).Str("peer", want.Site).Msg("交还跨站授权失败，已保留本站暂停")
		if known, ok := peerRefusal(err, "对方不允许交还该范围的权限").(refusal); ok {
			return refuse(known.code, "%s。本站已暂停这些功能，请核对对端授权状态后再恢复", known.message)
		}
		return refuse("unavailable", "没有收到对方的交还结果。本站已暂停这些功能，请先核对对端授权状态")
	}
	return nil
}
