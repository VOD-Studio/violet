package chat

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/domain/permission"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
	"violet-api/internal/middleware"
)

// target 是路径里写明的操作人、会话和消息。
type target struct {
	userID, conversationID, messageID domainshared.ID
}

// parseTarget 读取当前用户和路径里的会话、消息；路由没有 messageId 时该项为空。
func parseTarget(r *http.Request) (target, error) {
	var out target
	var err error
	if out.userID, err = currentUserID(r); err != nil {
		return out, err
	}
	if out.conversationID, err = parsePathID(chi.URLParam(r, "conversationId")); err != nil {
		return out, err
	}
	if value := chi.URLParam(r, "messageId"); value != "" {
		out.messageID, err = parsePathID(value)
	}
	return out, err
}

func (h *Handler) canManageChat(r *http.Request) bool {
	return h.perm != nil && h.perm.HasPermission(middleware.GetUserRole(r.Context()), middleware.GetUserIsRoot(r.Context()), permission.ChatManage.String())
}

// DeleteMessage 撤回自己的消息；有 chat:manage 权限时可以删除任何人的。
func (h *Handler) DeleteMessage(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	if err == nil {
		err = h.svc.DeleteMessage(r.Context(), to.userID, to.conversationID, to.messageID, h.canManageChat(r))
	}
	respondDone(w, r, err)
}

// ForwardMessage 把消息转发到几个会话。
func (h *Handler) ForwardMessage(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		ConversationIDs []string `json:"conversation_ids"`
		Comment         string   `json:"comment"`
		WithSource      bool     `json:"with_source"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	targets, err := parseIDs(req.ConversationIDs)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	sent, err := h.svc.ForwardMessage(r.Context(), appchat.ForwardMessageInput{
		UserID: to.userID, ConversationID: to.conversationID, MessageID: to.messageID,
		TargetIDs: targets, Comment: req.Comment, WithSource: req.WithSource,
		IdempotencyKey: strings.TrimSpace(r.Header.Get("Idempotency-Key")),
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, sent)
}

// CollectMessage 把消息放进自己的收藏。
func (h *Handler) CollectMessage(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	message, err := h.svc.CollectMessage(r.Context(), to.userID, to.conversationID, to.messageID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, message)
}

// CollectBotPick 把推荐里的一样东西放进自己的收藏。
func (h *Handler) CollectBotPick(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	if err == nil {
		index, parseErr := strconv.Atoi(chi.URLParam(r, "index"))
		if parseErr != nil {
			err = domainshared.BadRequest("序号无效")
		} else {
			err = h.svc.CollectBotPick(r.Context(), to.userID, to.conversationID, to.messageID, index)
		}
	}
	respondDone(w, r, err)
}

// StopBotReply 让灵伴停下正在写的回复。
func (h *Handler) StopBotReply(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	if err == nil {
		err = h.svc.StopBotReply(r.Context(), to.userID, to.conversationID, to.messageID, h.canManageChat(r))
	}
	respondDone(w, r, err)
}

// AnswerNext 让灵伴停下正在写的，先回应自己排队的一条。
func (h *Handler) AnswerNext(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	if err == nil {
		err = h.svc.AnswerNext(r.Context(), to.userID, to.conversationID, to.messageID)
	}
	respondDone(w, r, err)
}

// DecideBotApproval 决定灵伴正在等的一件事。
func (h *Handler) DecideBotApproval(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	var req struct {
		Decision appchat.BotDecision `json:"decision"`
	}
	if err == nil {
		err = decodeJSON(r, &req)
	}
	if err == nil {
		err = h.svc.DecideBotApproval(r.Context(), to.userID, to.conversationID, to.messageID, chi.URLParam(r, "approvalId"), req.Decision)
	}
	respondDone(w, r, err)
}

// ListPins 列出会话的置顶消息。
func (h *Handler) ListPins(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	pins, err := h.svc.ListPins(r.Context(), to.userID, to.conversationID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, pins)
}

// PinMessage 置顶一条消息。
func (h *Handler) PinMessage(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	if err == nil {
		err = h.svc.PinMessage(r.Context(), to.userID, to.conversationID, to.messageID, h.canManageChat(r))
	}
	respondDone(w, r, err)
}

// UnpinMessage 取消置顶；路径不带消息时取消全部。
func (h *Handler) UnpinMessage(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	if err == nil {
		var ids []domainshared.ID
		if !to.messageID.IsZero() {
			ids = append(ids, to.messageID)
		}
		err = h.svc.UnpinMessages(r.Context(), to.userID, to.conversationID, ids, h.canManageChat(r))
	}
	respondDone(w, r, err)
}

// SetPinned 置顶会话或取消，只影响自己的列表。
func (h *Handler) SetPinned(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	var req struct {
		Pinned bool `json:"pinned"`
	}
	if err == nil {
		err = decodeJSON(r, &req)
	}
	if err == nil {
		err = h.svc.SetConversationPinned(r.Context(), to.userID, to.conversationID, req.Pinned)
	}
	respondDone(w, r, err)
}

// CreatePoll 发起投票。
func (h *Handler) CreatePoll(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		Question    string   `json:"question"`
		Options     []string `json:"options"`
		MultiSelect bool     `json:"multi_select"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	message, err := h.svc.CreatePoll(r.Context(), appchat.CreatePollInput{
		UserID: to.userID, ConversationID: to.conversationID, Question: req.Question, Options: req.Options,
		MultiSelect: req.MultiSelect, IdempotencyKey: strings.TrimSpace(r.Header.Get("Idempotency-Key")),
	})
	if err != nil {
		respondFederationError(w, r, err)
		return
	}
	response.RespondCreated(w, message)
}

// VotePoll 记下自己的选择；选项为空时收回。
func (h *Handler) VotePoll(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	var req struct {
		OptionIDs []string `json:"option_ids"`
	}
	if err == nil {
		err = decodeJSON(r, &req)
	}
	if err == nil {
		err = h.svc.VotePoll(r.Context(), to.userID, to.conversationID, to.messageID, req.OptionIDs)
	}
	respondPollDone(w, r, err)
}

// ClosePoll 结束投票。
func (h *Handler) ClosePoll(w http.ResponseWriter, r *http.Request) {
	to, err := parseTarget(r)
	if err == nil {
		err = h.svc.ClosePoll(r.Context(), to.userID, to.conversationID, to.messageID, h.canManageChat(r))
	}
	respondPollDone(w, r, err)
}

func respondPollDone(w http.ResponseWriter, r *http.Request, err error) {
	if err != nil {
		respondFederationError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

// respondDone 没有内容要返回时，按结果回 204 或错误。
func respondDone(w http.ResponseWriter, r *http.Request, err error) {
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}
