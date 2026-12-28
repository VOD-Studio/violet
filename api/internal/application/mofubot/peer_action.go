package mofubot

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/rs/zerolog/log"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/domain/shared"
)

// PeerAction 只保留续办所需的身份、原消息和已解析的参数，不保留对话内容。授权不会延长原消息的有效期。
type PeerAction struct {
	Asker                                Asker
	Host, BotID, SenderID, SenderAddress string
	Revision                             string
	Input                                PeerCall
	MuteMinutes                          int
	Deadline                             time.Time
}

func (r *Rooms) callPeer(ctx context.Context, call Call, now time.Time) Result {
	result, err := r.usePeer(ctx, call, nil, now)
	if err != nil {
		return peerFailure(call.ID, err)
	}
	return result
}

func peerFailure(callID string, err error) Result {
	if known, ok := errors.AsType[refusal](err); ok {
		return failure(known.code, known.message)
	}
	log.Warn().Err(err).Str("call_id", callID).Msg("使用其他站点的功能失败")
	return failure("unavailable", "没有收到对方站点的结果，请先查看群里的卡片和实际状态，不要重复操作")
}

// usePeer 首次办理和获批后走相同的资格检查。续办只认保存的操作，权限失效时不会再发起申请。
func (r *Rooms) usePeer(ctx context.Context, call Call, saved *PeerAction, now time.Time) (Result, error) {
	none := Result{}
	if r.peers == nil {
		return none, refuse("unknown_function", "网站没有开放该功能")
	}
	message, reason, err := r.askedBy(ctx, *call.Asker, now)
	if err != nil {
		return none, err
	}
	if message == nil {
		return none, refuse("forbidden", "%s", reason)
	}
	room := message.ConversationID()
	deadline := message.CreatedAt().Add(peerAskWindow)
	if message.EditedAt() != nil || !now.Before(deadline) || room.String() != call.Asker.RoomID {
		return none, refuse("expired", "原消息已修改或超过 10 分钟，没有执行，请本人重新在群里提出要求")
	}
	bot, err := r.member(ctx, room)
	if err != nil {
		return none, err
	}
	host, err := r.peers.Host(ctx, room)
	if err != nil {
		return none, err
	}
	if bot == nil || host == "" {
		return none, refuse("unknown_function", "这个聊天室没有其他站点的功能可用")
	}
	grants, err := r.peers.Grants(ctx, room, bot.UserID())
	if err != nil {
		return none, peerRefusal(err, "对方站点不允许查询本群权限")
	}
	i := slices.IndexFunc(grants.Functions, func(f PeerFunction) bool {
		if saved != nil {
			return f.Name == saved.Input.Function
		}
		return peerName(f.Name, f.Revision) == call.Function
	})
	if i < 0 {
		return none, refuse("unknown_function", "对方没有开放这项功能，或功能版本已经变化，请重新提出要求")
	}
	f := grants.Functions[i]
	if peerToolNames(grants.Functions)[peerName(f.Name, f.Revision)] != 1 {
		return none, refuse("conflict", "对方目录中的工具标识重复，不能安全使用这项功能")
	}
	members, err := r.peers.Members(ctx, room)
	if err != nil {
		return none, err
	}
	member, ok := peerAsker(members, message.SenderID().String())
	if !ok {
		return none, refuse("forbidden", "发话人已不是本群的在籍真人成员")
	}
	admin, err := r.checkPeerPolicy(ctx, host, member, f.supportsDelegation())
	if err != nil {
		return none, err
	}
	pauses, err := r.peerPauses(ctx, bot.UserID(), host, room)
	if err != nil {
		log.Warn().Err(err).Str("room_id", room.String()).Msg("核对跨站功能暂停状态失败")
		return none, refuse("unavailable", "无法核对本站的功能暂停状态，没有执行")
	}
	grant := grants.grant(f.Name, now)
	fallback, err := peerEligibility(f, host, member, admin, grant, pauses)
	if err != nil {
		return none, err
	}
	address, err := r.messageAddress(ctx, room, message.ID())
	if err != nil {
		return none, err
	}
	action := PeerAction{
		Asker: *call.Asker, Host: host, BotID: bot.UserID().String(), SenderID: member.UserID, SenderAddress: member.Address,
		Revision: f.Revision, Input: PeerCall{Function: f.Name, MessageID: address}, Deadline: deadline,
	}
	if saved != nil {
		if grant == nil || f.Scope != v1.FunctionScopeRoom || f.Revision != saved.Revision || f.Name != saved.Input.Function ||
			host != saved.Host || bot.UserID().String() != saved.BotID || member.UserID != saved.SenderID ||
			member.Address != saved.SenderAddress || address != saved.Input.MessageID {
			return none, refuse("forbidden", "群、成员、功能或授权已经变化，没有执行，请重新提出要求")
		}
		action = *saved
	} else {
		if grant == nil && grants.waiting(now) {
			return none, refuse("already_asked", "本群已有申请在等群主或对方站长答复，没有替换原申请，也没有安排这次操作。请等答复后再提出要求")
		}
		action.Input.Arguments, err = r.peerArguments(ctx, room, f.BotFunction, call.Arguments, members, &action.MuteMinutes)
		if err != nil {
			return none, err
		}
	}
	if fallback && (f.Name == "member.kick" || f.Name == "member.mute") {
		var target struct {
			Address string `json:"target"`
		}
		_ = json.Unmarshal(action.Input.Arguments, &target)
		if slices.ContainsFunc(members, func(m PeerMember) bool { return m.Address == target.Address && m.Role == v1.MemberRoleOwner }) {
			return none, refuse("forbidden", "不能通过单次审批或委托处置群主")
		}
	}
	if grant != nil {
		action.Input.Revision = f.Revision
		action.Input.RequestApproval = fallback || f.supportsApproval() || admin && f.supportsDelegation()
		if admin && f.supportsDelegation() {
			action.Input.OperatorLocalUserID = member.UserID
		}
		return r.performPeer(ctx, room, bot.UserID(), call.ID, f.BotFunction, action, now)
	}
	in := PeerGrantRequest{
		Scope: string(v1.FunctionScopeRoom), Functions: []string{f.Name}, Reason: r.peerReason(ctx, f.BotFunction, member, action, members),
		Continue: &PeerContinue{Until: deadline.UTC(), AskedBy: member.Address},
	}
	if member.Local {
		in.RequestedBy = member.UserID
	}
	state, err := r.peers.RequestGrants(ctx, room, bot.UserID(), in)
	if err != nil {
		return none, peerRefusal(err, "对方站点不允许本次权限申请")
	}
	ticket := state.Request
	if !state.waiting(now) || ticket.CardID == "" || len(ticket.Functions) != 1 || ticket.Functions[0] != f.Name {
		return none, refuse("rejected_by_site", "没有收到这项权限的申请卡片，未安排后续操作")
	}
	if err := r.cards.SavePeerAction(ctx, ticket.CardID, call.ID, ticket.ExpiresAt.Sub(now)+time.Hour, action); err != nil {
		log.Warn().Err(err).Str("call_id", call.ID).Msg("保存待授权的跨站操作失败")
		return none, refuse("unavailable", "权限卡已发出，但没有保存好原操作。请先查看群里进度，不要重复操作")
	}
	return Result{Status: "confirmation_required", Confirmation: &ResultConfirmation{
		ID: ticket.CardID, Title: f.Title, Approver: peerOwner, ExpiresAt: ticket.ExpiresAt,
	}}, nil
}

func (r *Rooms) checkPeerPolicy(ctx context.Context, host string, member PeerMember, needsAdmin bool) (bool, error) {
	policy, err := r.client.ChatPolicy(ctx)
	if err != nil {
		log.Warn().Err(err).Msg("核对 MofuBot 聊天室设置失败")
		return false, refuse("unavailable", "无法核对当前的指挥权限，没有执行")
	}
	if !policy.Enabled {
		return false, refuse("forbidden", "聊天室功能已关闭，没有执行")
	}
	only := policy.adminsOnly(host)
	var admin bool
	if member.Local && (only || needsAdmin) {
		admin, err = r.allowed(ctx, member.UserID, r.IsAdmin)
		if err != nil {
			return false, err
		}
	}
	if only && !admin {
		return false, refuse("forbidden", "当前只有本站管理员能指挥机器人，没有执行")
	}
	return admin, nil
}

func (r *Rooms) performPeer(ctx context.Context, room, bot shared.ID, callID string, f v1.BotFunction, action PeerAction, now time.Time) (Result, error) {
	if action.MuteMinutes > 0 {
		var args map[string]json.RawMessage
		if err := json.Unmarshal(action.Input.Arguments, &args); err != nil {
			return Result{}, err
		}
		if peerMuteDuration(f.Parameters.Properties, action.MuteMinutes) == "minutes" {
			// 确认卡可能过半小时才有人点，时长交给对方从执行时算起。
			args["minutes"], _ = json.Marshal(action.MuteMinutes)
		} else {
			until := now.Add(time.Duration(action.MuteMinutes) * time.Minute).UTC()
			args["muted_until"], _ = json.Marshal(until.Format(time.RFC3339))
		}
		action.Input.Arguments, _ = json.Marshal(args)
	}
	state, err := r.peers.Call(ctx, room, bot, action.Input)
	if err != nil {
		return Result{}, peerRefusal(err, "对方站点没有允许："+askNote(f.Ask)+"，要在消息里 @ 你或回复你的消息")
	}
	switch v1.CardStatus(state.Status) {
	case v1.CardDone:
		return peerDone(state.Note), nil
	case v1.CardPending, v1.CardAnswering:
		if state.CardID == "" {
			return Result{}, refuse("unavailable", "对方没有返回确认卡编号，请查看群里的进度")
		}
		if err := r.cards.SavePeerCard(ctx, state.CardID, callID, askedTTL+time.Hour); err != nil {
			// 卡片已经发出，不能重做一次操作。
			log.Warn().Err(err).Str("call_id", callID).Msg("保存跨站确认卡片对应的调用失败")
		}
		return Result{Status: "confirmation_required", Confirmation: &ResultConfirmation{
			ID: state.CardID, Title: f.Title, Danger: f.Risk == v1.FunctionRiskDanger, ExpiresAt: now.Add(askedTTL), Approver: state.Approver,
		}}, nil
	case v1.CardRejected:
		return Result{Status: "rejected"}, nil
	case v1.CardExpired:
		return failure("expired", cardNote(state.Note, "对方的确认已经过期")), nil
	case v1.CardWithdrawn:
		return failure("withdrawn", cardNote(state.Note, "对方的确认已经撤回")), nil
	}
	return failure("rejected_by_site", cardNote(state.Note, "对方站点没有办成")), nil
}

func peerDone(note string) Result {
	raw, _ := json.Marshal(struct {
		Done bool   `json:"done"`
		Note string `json:"note,omitempty"`
	}{true, note})
	return Result{Status: "ok", Content: raw}
}

// finishPeerCard 先取走关联再续办，重复推送、撤回、断线重连都不能重复执行写操作。
func (r *Rooms) finishPeerCard(room string, card appchat.FederationCard) func(context.Context) error {
	return func(ctx context.Context) error {
		answer := card.Content.Result
		if answer == nil || answer.Status == v1.CardPending || answer.Status == v1.CardAnswering {
			return nil
		}
		callID, err := r.cards.ClaimPeerCard(ctx, card.ID)
		if err != nil || callID == "" {
			return err
		}
		var result Result
		switch answer.Status {
		case v1.CardApproved:
			result = r.resumePeer(ctx, room, callID, card, time.Now())
		case v1.CardDone:
			result = peerDone(answer.Note)
		case v1.CardRejected:
			result = Result{Status: "rejected"}
		case v1.CardExpired:
			result = failure("expired", "没有人答复，已经过期")
		case v1.CardWithdrawn:
			result = failure("withdrawn", cardNote(answer.Note, "申请已经撤回"))
		case v1.CardRevoked:
			result = failure("revoked", "权限已被收回")
		default:
			result = failure("rejected_by_site", cardNote(answer.Note, "对方站点没有办成"))
		}
		return r.sendPeerResult(room, callID, result, cardRetries)(ctx)
	}
}

func (r *Rooms) resumePeer(ctx context.Context, room, callID string, card appchat.FederationCard, now time.Time) Result {
	action, err := r.cards.ClaimPeerAction(ctx, card.ID)
	if err != nil {
		return peerFailure(callID, err)
	}
	if action == nil || !now.Before(action.Deadline) {
		return failure("expired", "权限已获批，但原操作已过期，没有执行。仍需要的话，请本人在群里重新提出")
	}
	answer := card.Content.Result
	var names []string
	if room != action.Asker.RoomID || card.Content.Kind != v1.CardKindGrant || !now.Before(card.Content.ExpiresAt) ||
		answer.ExpiresAt != nil && !now.Before(*answer.ExpiresAt) || json.Unmarshal(answer.Values[v1.CardValueFunctions], &names) != nil ||
		!slices.Contains(names, action.Input.Function) {
		return failure("forbidden", "没有获得本群这项操作需要的有效权限，没有执行")
	}
	call := Call{ID: callID, Asker: &action.Asker}
	result, err := r.usePeer(ctx, call, action, now)
	if err != nil {
		return peerFailure(callID, err)
	}
	return result
}

// 只重送已经得出的结果，不能放回卡片关联再执行一次。
func (r *Rooms) sendPeerResult(room, callID string, result Result, retries int) func(context.Context) error {
	return func(ctx context.Context) error {
		err := r.client.Finish(ctx, callID, result)
		if err != nil && retries > 0 {
			r.later(cardRetryDelay, func() { r.enqueue(room, r.sendPeerResult(room, callID, result, retries-1)) })
		}
		return err
	}
}

func cardNote(note, fallback string) string {
	if note == "" {
		return fallback
	}
	return clip(note, 300)
}
