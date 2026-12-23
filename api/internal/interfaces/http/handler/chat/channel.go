package chat

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	appchat "violet-api/internal/application/chat"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
)

// ListChannels GET /chat/channels：频道目录。
func (h *Handler) ListChannels(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	items, err := h.svc.ListChannels(r.Context(), userID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, items)
}

// GetChannel GET /chat/channels/{channelId}：频道资料与查看者的加入状态。
func (h *Handler) GetChannel(w http.ResponseWriter, r *http.Request) {
	userID, channelID, ok := h.channelTarget(w, r)
	if !ok {
		return
	}
	dto, err := h.svc.GetChannel(r.Context(), userID, channelID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// PreviewChannelMessages GET /chat/channels/{channelId}/messages：未加入也能预览最近的消息。
func (h *Handler) PreviewChannelMessages(w http.ResponseWriter, r *http.Request) {
	userID, channelID, ok := h.channelTarget(w, r)
	if !ok {
		return
	}
	result, err := h.svc.PreviewChannelMessages(r.Context(), userID, channelID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCursor(w, result.Items, len(result.Items), false, "")
}

// JoinChannel POST /chat/channels/{channelId}/join：加入频道，返回会话详情。
func (h *Handler) JoinChannel(w http.ResponseWriter, r *http.Request) {
	userID, channelID, ok := h.channelTarget(w, r)
	if !ok {
		return
	}
	dto, err := h.svc.JoinChannel(r.Context(), userID, channelID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

func (h *Handler) channelTarget(w http.ResponseWriter, r *http.Request) (domainshared.ID, domainshared.ID, bool) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return domainshared.ID{}, domainshared.ID{}, false
	}
	channelID, err := parsePathID(chi.URLParam(r, "channelId"))
	if err != nil {
		response.RespondError(w, r, err)
		return domainshared.ID{}, domainshared.ID{}, false
	}
	return userID, channelID, true
}

// --- 后台 ---

type channelRequest struct {
	Title       string    `json:"title"`
	Description string    `json:"description"`
	BotIDs      *[]string `json:"bot_ids"`
}

func (req channelRequest) input() (appchat.ChannelInput, error) {
	in := appchat.ChannelInput{Title: req.Title, Description: req.Description}
	if req.BotIDs != nil {
		in.BotIDs = make([]domainshared.ID, 0, len(*req.BotIDs))
		for _, raw := range *req.BotIDs {
			id, err := domainshared.ParseID(raw)
			if err != nil {
				return in, domainshared.BadRequest("Bot ID 无效")
			}
			in.BotIDs = append(in.BotIDs, id)
		}
	}
	return in, nil
}

// AdminListChannels GET /admin/chat-channels：全部频道，含已归档与在场 Bot。
func (h *Handler) AdminListChannels(w http.ResponseWriter, r *http.Request) {
	items, err := h.svc.AdminListChannels(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, items)
}

// AdminListChannelBots GET /admin/chat-channels/bots：可以加进频道的机器人。
func (h *Handler) AdminListChannelBots(w http.ResponseWriter, r *http.Request) {
	items, err := h.svc.ChannelBotOptions(r.Context())
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, items)
}

// AdminCreateChannel POST /admin/chat-channels。
func (h *Handler) AdminCreateChannel(w http.ResponseWriter, r *http.Request) {
	adminID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req channelRequest
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	in, err := req.input()
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	dto, err := h.svc.CreateChannel(r.Context(), adminID, in)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

// AdminUpdateChannel PATCH /admin/chat-channels/{channelId}：改名称、简介与在场 Bot。
func (h *Handler) AdminUpdateChannel(w http.ResponseWriter, r *http.Request) {
	channelID, err := parsePathID(chi.URLParam(r, "channelId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req channelRequest
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	in, err := req.input()
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	dto, err := h.svc.UpdateChannel(r.Context(), channelID, in)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// AdminArchiveChannel POST /admin/chat-channels/{channelId}/archive 与 /unarchive。
func (h *Handler) AdminArchiveChannel(archived bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		channelID, err := parsePathID(chi.URLParam(r, "channelId"))
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
		dto, err := h.svc.SetChannelArchived(r.Context(), channelID, archived)
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
		response.RespondOK(w, dto)
	}
}
