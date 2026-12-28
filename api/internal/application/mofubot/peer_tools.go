package mofubot

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/rs/zerolog/log"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/domain/shared"
)

// peerFunctions 让模型既能看到可提议的操作，也能区分空目录和资格、授权或兼容限制。
func (r *Rooms) peerFunctions(ctx context.Context, room, bot shared.ID, host, asker string, admin bool) ([]ChatFunction, string) {
	ctx, cancel := context.WithTimeout(ctx, peerLookup)
	defer cancel()
	members, err := r.peers.Members(ctx, room)
	if err != nil {
		log.Warn().Err(err).Str("room_id", room.String()).Msg("查询跨站聊天室成员失败")
		return nil, "现在查不到群成员，无法核对跨站操作资格。"
	}
	member, ok := peerAsker(members, asker)
	if !ok {
		return nil, "无法核实发话人是这个群的在籍真人成员。"
	}
	var out []ChatFunction
	limit, budget := maxChatFunctions, maxToolSchemaBytes
	var leave ChatFunction
	if member.Local {
		leave = localLeaveFunction()
		limit-- // 本站成员始终保留自己退出聊天室的工具。
		budget -= len(leave.Description) + len(leave.Parameters)
	}
	var notes []string
	grants, err := r.peers.Grants(ctx, room, bot)
	if err != nil {
		if status, _ := appchat.FederationStatus(err); status >= http.StatusInternalServerError {
			log.Warn().Err(err).Str("room_id", room.String()).Msg("查询 MofuBot 在其他站点的权限失败")
		}
		notes = append(notes, grantProblem(err))
	} else if len(grants.Functions) == 0 {
		notes = append(notes, "群所属站点没有开放跨站机器人功能。")
	} else if pauses, err := r.peerPauses(ctx, bot, host, room); err != nil {
		log.Warn().Err(err).Str("room_id", room.String()).Msg("查询跨站功能暂停状态失败")
		notes = append(notes, "现在查不到本站的跨站功能暂停状态，暂不提供跨站操作。")
	} else {
		now := time.Now()
		names := peerToolNames(grants.Functions)
		for _, f := range grants.Functions {
			grant := grants.grant(f.Name, now)
			fallback, err := peerEligibility(f, host, member, admin, grant, pauses)
			if err != nil {
				notes = append(notes, clip(f.Title, 40)+"："+err.Error())
				continue
			}
			if grant == nil && grants.waiting(now) {
				notes = append(notes, clip(f.Title, 40)+"：尚未授权，本群已有其他待回复的申请。")
				continue
			}
			name := peerName(f.Name, f.Revision)
			if names[name] != 1 {
				notes = append(notes, clip(f.Title, 40)+"：对端目录中的工具标识重复，无法安全选择。")
				continue
			}
			if len(out) == limit {
				notes = append(notes, "对方功能多于单条消息能附带的数量，未列出的功能不一定未开放。")
				break
			}
			note := askNote(f.Ask)
			if fallback {
				switch {
				case grant != nil && grant.Delegated && member.Local && admin && f.supportsDelegation():
					note = "发话人可按对方明确授予的委托，以本人身份确认操作"
				case f.supportsApproval():
					note = "发话人不能直接执行，需要群主或站长单次审批"
				default:
					note = "发话人不能直接执行，对方明确给本站管理员委托后才能由本人确认"
				}
			}
			if grant == nil {
				note += "。有人明确要求这项操作时直接用它，网站会先在本群申请这一项权限，获准后再办理"
			}
			risk := "confirm"
			if f.Risk == v1.FunctionRiskWrite && !fallback {
				risk = "write"
			}
			tool := ChatFunction{
				Name: name, Title: f.Title, Description: fmt.Sprintf("由「%s」提供，%s。对方的说明：%s", host, note, about(f.BotFunction)),
				Parameters: peerParameters(f.BotFunction), Risk: risk,
			}
			size := len(tool.Description) + len(tool.Parameters)
			if size > budget {
				notes = append(notes, clip(f.Title, 40)+"：参数说明超过本条消息的工具字数限制。")
				continue
			}
			budget -= size
			out = append(out, tool)
		}
	}
	if member.Local {
		out = append(out, leave)
	}
	return out, clip(strings.Join(notes, "\n"), maxFunctionNotes)
}

func about(f v1.BotFunction) string {
	if f.Description == "" {
		return f.Title
	}
	return f.Description
}
