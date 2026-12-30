package chat

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	appchat "violet-api/internal/application/chat"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
)

// GetManagement 列出加入申请、举报、不能再加入的名单和操作记录。
func (h *Handler) GetManagement(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	management, err := h.svc.RoomManagement(r.Context(), to.userID, to.conversationID, h.canManageChat(r))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, management)
}

// SetRoomRules 修改全员禁言、慢速模式和进房审核，省略的项不变。
func (h *Handler) SetRoomRules(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		OnlyAdminsSpeak *bool `json:"only_admins_speak"`
		SlowModeSeconds *int  `json:"slow_mode_seconds"`
		JoinApproval    *bool `json:"join_approval"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversation, err := h.svc.SetRoomRules(r.Context(), appchat.SetRoomRulesInput{
		UserID: to.userID, ConversationID: to.conversationID,
		OnlyAdminsSpeak: req.OnlyAdminsSpeak, SlowModeSeconds: req.SlowModeSeconds, JoinApproval: req.JoinApproval,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, conversation)
}

// DecideJoinRequest 同意或拒绝加入申请。
func (h *Handler) DecideJoinRequest(w http.ResponseWriter, r *http.Request) {
	to, applicant, err := parseMemberTarget(r)
	var req struct {
		Accept *bool `json:"accept"`
	}
	if err == nil {
		err = decodeJSON(r, &req)
	}
	if err == nil && req.Accept == nil {
		err = domainshared.BadRequest("请指定是否同意")
	}
	if err == nil {
		err = h.svc.DecideJoinRequest(r.Context(), to.userID, to.conversationID, applicant, *req.Accept)
	}
	respondDone(w, r, err)
}

// UnbanMember 把一个人从不能再加入的名单里去掉。
func (h *Handler) UnbanMember(w http.ResponseWriter, r *http.Request) {
	to, member, err := parseMemberTarget(r)
	if err == nil {
		err = h.svc.UnbanMember(r.Context(), to.userID, to.conversationID, member)
	}
	respondDone(w, r, err)
}

// TransferOwner 房主把房间转给一位成员。
func (h *Handler) TransferOwner(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	var req struct {
		UserID string `json:"user_id" validate:"required"`
	}
	if err == nil {
		err = decodeJSON(r, &req)
	}
	var next domainshared.ID
	if err == nil {
		next, err = parsePathID(req.UserID)
	}
	if err == nil {
		err = h.svc.TransferOwner(r.Context(), to.userID, to.conversationID, next)
	}
	respondDone(w, r, err)
}

// ReportMessage 举报一条消息。
func (h *Handler) ReportMessage(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	var req struct {
		Reason string `json:"reason" validate:"required"`
	}
	if err == nil {
		err = decodeJSON(r, &req)
	}
	if err == nil {
		err = h.svc.ReportMessage(r.Context(), to.userID, to.conversationID, to.messageID, req.Reason)
	}
	respondDone(w, r, err)
}

// ResolveReports 把对一条消息的举报标为已处理。
func (h *Handler) ResolveReports(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	if err == nil {
		err = h.svc.ResolveReports(r.Context(), to.userID, to.conversationID, to.messageID, h.canManageChat(r))
	}
	respondDone(w, r, err)
}

func parseMemberTarget(r *http.Request) (target, domainshared.ID, error) {
	to, err := parseTarget(r)
	if err != nil {
		return to, domainshared.ID{}, err
	}
	member, err := parsePathID(chi.URLParam(r, "userId"))
	return to, member, err
}
