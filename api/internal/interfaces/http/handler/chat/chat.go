package chat

import (
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	appchat "violet-api/internal/application/chat"
	appappearance "violet-api/internal/application/chatappearance"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/permission"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
	"violet-api/internal/middleware"
)

// Handler 聊天 HTTP 适配器。
type Handler struct {
	svc        *appchat.Service
	appearance *appappearance.Service
	federation *federationControls
	perm       middleware.PermissionChecker
	uploadDir  string
	fileLinks  *appchat.FileLinks
}

// NewHandler 构造聊天 handler。
func NewHandler(svc *appchat.Service) *Handler { return &Handler{svc: svc} }

// WithPermissions 注入权限检查器，用于公开频道内的成员禁言等需要双重鉴权的操作。
func (h *Handler) WithPermissions(perm middleware.PermissionChecker) *Handler {
	h.perm = perm
	return h
}

// ListConversations 列出当前用户会话。
func (h *Handler) ListConversations(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	result, err := h.svc.ListConversations(r.Context(), userID, r.URL.Query().Get("cursor"), response.ParseLimit(r, 20, 50))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCursor(w, result.Items, response.ParseLimit(r, 20, 50), result.HasMore, result.NextCursor)
}

// CreateConversation 创建私聊或私有房间。
func (h *Handler) CreateConversation(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		Kind           string   `json:"kind" validate:"required"`
		Title          string   `json:"title"`
		ParticipantIDs []string `json:"participant_ids"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	participants, err := parseIDs(req.ParticipantIDs)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	dto, err := h.svc.CreateConversation(r.Context(), appchat.CreateConversationInput{UserID: userID, Kind: domainchat.ConversationKind(req.Kind), Title: req.Title, ParticipantIDs: participants})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

// GetConversation 获取会话详情。
func (h *Handler) GetConversation(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	dto, err := h.svc.GetConversation(r.Context(), userID, conversationID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// RenameConversation 修改房间名称。
func (h *Handler) RenameConversation(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		Title string `json:"title" validate:"required"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	dto, err := h.svc.RenameConversation(r.Context(), appchat.RenameConversationInput{UserID: userID, ConversationID: conversationID, Title: req.Title})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// ListMembers 列出当前有效成员。
func (h *Handler) ListMembers(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	members, err := h.svc.ListMembers(r.Context(), userID, conversationID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, members)
}

// ListBotCommands 列出会话里机器人接受的命令。
func (h *Handler) ListBotCommands(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	commands, err := h.svc.ListBotCommands(r.Context(), userID, conversationID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, commands)
}

// InviteMember 邀请成员加入房间。
func (h *Handler) InviteMember(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		UserID string `json:"user_id" validate:"required"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	inviteeID, err := parsePathID(req.UserID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.svc.InviteMember(r.Context(), userID, conversationID, inviteeID); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusCreated, "成员已加入房间")
}

// SetBotSpeaking 房主设置机器人成员能否在本会话发言。
func (h *Handler) SetBotSpeaking(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	botUserID, err := parsePathID(chi.URLParam(r, "userId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		Allowed bool `json:"allowed"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.svc.SetBotSilenced(r.Context(), userID, conversationID, botUserID, !req.Allowed); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, map[string]any{"user_id": botUserID.String(), "can_speak": req.Allowed})
}

// SetMemberSilenced 禁言或解除禁言会话成员（支持真人、机器人与跨站成员）。
func (h *Handler) SetMemberSilenced(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	targetID, err := parsePathID(chi.URLParam(r, "userId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		Silenced        *bool  `json:"silenced"`
		DurationSeconds *int64 `json:"duration_seconds"`
		Reason          string `json:"reason"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if req.Silenced == nil {
		response.RespondError(w, r, domainshared.BadRequest("请指定是否禁言"))
		return
	}
	canManageChannel := h.perm != nil && h.perm.HasPermission(middleware.GetUserRole(r.Context()), middleware.GetUserIsRoot(r.Context()), permission.ChatManage.String())
	member, err := h.svc.SetMemberSilenced(r.Context(), appchat.SetMemberSilencedInput{
		ActorID:          userID,
		ConversationID:   conversationID,
		TargetUserID:     targetID,
		Silenced:         *req.Silenced,
		DurationSeconds:  req.DurationSeconds,
		Reason:           req.Reason,
		CanManageChannel: canManageChannel,
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, member)
}

// SetMemberRole 由房主授予或撤销房间管理员角色。
func (h *Handler) SetMemberRole(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	targetID, err := parsePathID(chi.URLParam(r, "userId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		Role string `json:"role"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	member, err := h.svc.SetMemberRole(r.Context(), appchat.SetMemberRoleInput{
		ActorID:        userID,
		ConversationID: conversationID,
		TargetUserID:   targetID,
		Role:           domainchat.MemberRole(strings.TrimSpace(req.Role)),
	})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, member)
}

// RemoveMember 房主移除成员。
func (h *Handler) RemoveMember(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	targetID, err := parsePathID(chi.URLParam(r, "userId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.svc.RemoveMember(r.Context(), userID, conversationID, targetID); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

// LeaveConversation 当前用户离开会话。
func (h *Handler) LeaveConversation(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.svc.LeaveConversation(r.Context(), userID, conversationID); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

// ListMessages 列出会话消息历史。
func (h *Handler) ListMessages(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	result, err := h.svc.ListMessages(r.Context(), userID, conversationID, r.URL.Query().Get("cursor"), response.ParseLimit(r, 20, 50))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCursor(w, result.Items, response.ParseLimit(r, 20, 50), result.HasMore, result.NextCursor)
}

// ListMessageReactions 获取聊天消息反应。
func (h *Handler) ListMessageReactions(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	messageID, err := parsePathID(chi.URLParam(r, "messageId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	reactions, err := h.svc.ListMessageReactions(r.Context(), userID, conversationID, messageID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, reactions)
}

// AddMessageReaction 添加聊天消息反应。
func (h *Handler) AddMessageReaction(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	messageID, err := parsePathID(chi.URLParam(r, "messageId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		EmojiID int32 `json:"emoji_id"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.svc.AddMessageReaction(r.Context(), appchat.AddMessageReactionInput{
		UserID: userID, ConversationID: conversationID, MessageID: messageID, EmojiID: req.EmojiID,
	}); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusOK, "反应已添加")
}

// RemoveMessageReaction 移除聊天消息反应。
func (h *Handler) RemoveMessageReaction(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	messageID, err := parsePathID(chi.URLParam(r, "messageId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	emojiID, err := strconv.Atoi(chi.URLParam(r, "emojiId"))
	if err != nil {
		response.RespondError(w, r, domainshared.BadRequest("表情 ID 无效"))
		return
	}
	if err := h.svc.RemoveMessageReaction(r.Context(), appchat.RemoveMessageReactionInput{
		UserID: userID, ConversationID: conversationID, MessageID: messageID, EmojiID: int32(emojiID),
	}); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

// SendMessage 发送文本或图片消息。
func (h *Handler) SendMessage(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		Type          string   `json:"type" validate:"required"`
		Content       string   `json:"content"`
		MediaIDs      []string `json:"media_ids"`
		SharedTweetID string   `json:"shared_tweet_id"`
		MusicTrackID  string   `json:"music_track_id"`
		ReplyToID     string   `json:"reply_to_id"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	mediaIDs := make([]domainshared.ID, 0, len(req.MediaIDs))
	for _, raw := range req.MediaIDs {
		mediaID, parseErr := parsePathID(raw)
		if parseErr != nil {
			response.RespondError(w, r, parseErr)
			return
		}
		mediaIDs = append(mediaIDs, mediaID)
	}
	var sharedTweetID, replyToID domainshared.ID
	if req.SharedTweetID != "" {
		sharedTweetID, err = parsePathID(req.SharedTweetID)
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	if req.ReplyToID != "" {
		replyToID, err = parsePathID(req.ReplyToID)
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	dto, err := h.svc.SendMessage(r.Context(), appchat.SendMessageInput{UserID: userID, ConversationID: conversationID, Type: domainchat.MessageType(req.Type), Content: req.Content, MediaIDs: mediaIDs, SharedTweetID: sharedTweetID, MusicTrackID: req.MusicTrackID, ReplyToID: replyToID, IdempotencyKey: strings.TrimSpace(r.Header.Get("Idempotency-Key"))})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCreated(w, dto)
}

// MarkRead 更新会话阅读位置。
func (h *Handler) MarkRead(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		MessageID string `json:"message_id"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	var messageID domainshared.ID
	if req.MessageID != "" {
		messageID, err = parsePathID(req.MessageID)
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	unread, err := h.svc.MarkRead(r.Context(), userID, conversationID, messageID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, map[string]any{"conversation_id": conversationID.String(), "unread_count": unread})
}

// ListReadPositions 列出会话成员的阅读位置。
func (h *Handler) ListReadPositions(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	positions, err := h.svc.ListReadPositions(r.Context(), userID, conversationID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, positions)
}

// MessageReaders 列出发送者本人消息的已读成员名单。
func (h *Handler) MessageReaders(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	messageID, err := parsePathID(chi.URLParam(r, "messageId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	readers, err := h.svc.ListMessageReaders(r.Context(), userID, conversationID, messageID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, readers)
}

// SetMuted 更新当前用户的会话通知静音状态。
func (h *Handler) SetMuted(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		Muted bool `json:"muted"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.svc.SetConversationMuted(r.Context(), userID, conversationID, req.Muted); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, map[string]any{"conversation_id": conversationID.String(), "is_muted": req.Muted})
}

// GetSettings 读取当前用户的聊天设置。
func (h *Handler) GetSettings(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	settings, err := h.svc.ChatSettings(r.Context(), userID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, settings)
}

// UpdateSettings 保存当前用户的聊天设置，字段缺省表示不改。
func (h *Handler) UpdateSettings(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		HideOnline *bool `json:"hide_online"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if req.HideOnline != nil {
		if err := h.svc.SetHideOnline(r.Context(), userID, *req.HideOnline); err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	settings, err := h.svc.ChatSettings(r.Context(), userID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, settings)
}

// SetTyping 上报当前用户在会话中的输入状态。
func (h *Handler) SetTyping(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		IsTyping bool `json:"is_typing"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.svc.SetTyping(r.Context(), appchat.SetTypingInput{UserID: userID, ConversationID: conversationID, IsTyping: req.IsTyping}); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

// DeleteMessage 管理员删除违规消息。
func (h *Handler) DeleteMessage(w http.ResponseWriter, r *http.Request) {
	adminID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	messageID, err := parsePathID(chi.URLParam(r, "messageId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.svc.DeleteMessage(r.Context(), adminID, conversationID, messageID); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

// EditMessage 编辑当前用户自己的消息。
func (h *Handler) EditMessage(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	conversationID, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	messageID, err := parsePathID(chi.URLParam(r, "messageId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		Content  string   `json:"content"`
		MediaIDs []string `json:"media_ids"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	mediaIDs := make([]domainshared.ID, 0, len(req.MediaIDs))
	for _, raw := range req.MediaIDs {
		mediaID, parseErr := parsePathID(raw)
		if parseErr != nil {
			response.RespondError(w, r, parseErr)
			return
		}
		mediaIDs = append(mediaIDs, mediaID)
	}
	dto, err := h.svc.EditMessage(r.Context(), appchat.EditMessageInput{UserID: userID, ConversationID: conversationID, MessageID: messageID, Content: req.Content, MediaIDs: mediaIDs})
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// FindUserByUsername 精确查询可聊天用户。
func (h *Handler) FindUserByUsername(w http.ResponseWriter, r *http.Request) {
	dto, err := h.svc.FindUserByUsername(r.Context(), chi.URLParam(r, "username"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, dto)
}

// ListContacts 返回当前用户可发起私聊的联系人。
func (h *Handler) ListContacts(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	limit := response.ParseLimit(r, 20, 50)
	result, err := h.svc.ListContacts(r.Context(), userID, r.URL.Query().Get("q"), r.URL.Query().Get("cursor"), limit)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondCursor(w, result.Items, limit, result.HasMore, result.NextCursor)
}

// UnreadCount 返回当前用户全部未读数。
func (h *Handler) UnreadCount(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	count, err := h.svc.UnreadCount(r.Context(), userID)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var mentionCount int64
	if count > 0 {
		mentionCount, err = h.svc.UnreadMentionCount(r.Context(), userID)
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
	}
	response.RespondOK(w, map[string]any{
		"unread_count":         count,
		"unread_mention_count": mentionCount,
	})
}

// PushConfig 返回 Web Push 配置与当前用户的浏览器订阅状态。
func (h *Handler) PushConfig(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	subscribed, err := h.svc.HasPushSubscription(r.Context(), userID, r.URL.Query().Get("endpoint_hash"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondOK(w, map[string]any{
		"public_key": h.svc.PushPublicKey(),
		"enabled":    h.svc.PushPublicKey() != "",
		"subscribed": subscribed,
	})
}

// SavePushSubscription 保存浏览器推送订阅。
func (h *Handler) SavePushSubscription(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		Endpoint string `json:"endpoint" validate:"required"`
		Keys     struct {
			P256DH string `json:"p256dh" validate:"required"`
			Auth   string `json:"auth" validate:"required"`
		} `json:"keys"`
		ShowPreview bool `json:"show_preview"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.svc.SavePushSubscription(r.Context(), userID, req.Endpoint, req.Keys.P256DH, req.Keys.Auth, r.UserAgent(), req.ShowPreview); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondMessage(w, http.StatusCreated, "浏览器通知已启用")
}

// DeletePushSubscription 删除浏览器推送订阅。
func (h *Handler) DeletePushSubscription(w http.ResponseWriter, r *http.Request) {
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var req struct {
		Endpoint string `json:"endpoint" validate:"required"`
	}
	if err := decodeJSON(r, &req); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.svc.DeletePushSubscription(r.Context(), userID, req.Endpoint); err != nil {
		response.RespondError(w, r, err)
		return
	}
	response.RespondNoContent(w)
}

func currentUserID(r *http.Request) (domainshared.ID, error) {
	value := middleware.GetUserID(r.Context())
	if value == "" {
		return domainshared.ID{}, domainshared.Unauthorized("请先登录")
	}
	return domainshared.ParseID(value)
}

func parsePathID(value string) (domainshared.ID, error) {
	id, err := domainshared.ParseID(strings.TrimSpace(value))
	if err != nil {
		return domainshared.ID{}, domainshared.BadRequest("ID 格式非法")
	}
	return id, nil
}

func parseIDs(values []string) ([]domainshared.ID, error) {
	ids := make([]domainshared.ID, 0, len(values))
	for _, value := range values {
		id, err := parsePathID(value)
		if err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, nil
}

func decodeJSON(r *http.Request, target any) error {
	decoder := json.NewDecoder(io.LimitReader(r.Body, 2<<20))
	if err := decoder.Decode(target); err != nil {
		return domainshared.BadRequest("请求体格式非法")
	}
	return nil
}
