package chat

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/domain/shared"
	"violet-api/internal/interfaces/http/response"
)

type federationControls struct {
	repo                appchat.FederationStore
	url, secret, domain string
	client              *http.Client
	mediaClient         *http.Client
	// prefetches 限制同时预先读取的外站语音和图片数。
	prefetches chan struct{}
}

func (h *Handler) WithFederation(repo appchat.FederationStore, url, secret, domain string) {
	noRedirect := func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	mediaTransport := http.DefaultTransport.(*http.Transport).Clone()
	mediaTransport.ResponseHeaderTimeout = 30 * time.Second
	h.federation = &federationControls{
		repo: repo, url: strings.TrimRight(url, "/"), secret: secret, domain: domain,
		client:      &http.Client{Timeout: 15 * time.Second, CheckRedirect: noRedirect},
		mediaClient: &http.Client{Transport: mediaTransport, CheckRedirect: noRedirect},
		prefetches:  make(chan struct{}, federatedPrefetches),
	}
	if h.svc != nil {
		h.svc.WithFederationEphemeral(h.federation.sendEphemeral)
		h.svc.WithFederatedBotCommands(h.federation.botCommands)
	}
}

// RegisterFederationControls mounts the authenticated browser API. The adapter uses a different listener.
func (h *Handler) RegisterFederationControls(r chi.Router, auth func(http.Handler) http.Handler) {
	if h == nil || h.federation == nil {
		return
	}
	r.With(auth).Get("/federation/settings", h.federationSettings)
	r.With(auth).Patch("/federation/settings", h.federationSettings)
	r.With(auth).Post("/federation/direct-messages", h.federatedDirectMessage)
	r.With(auth).Post("/conversations/{conversationId}/federation", h.changeRoomFederation)
	r.With(auth).Delete("/conversations/{conversationId}/federation", h.changeRoomFederation)
	r.With(auth).Post("/conversations/{conversationId}/federation/invitations", h.inviteFederatedMember)
	r.With(auth).Get("/conversations/{conversationId}/messages/{messageId}/federated-media/{mediaID}", h.serveFederatedMedia)
	r.With(auth).Head("/conversations/{conversationId}/messages/{messageId}/federated-media/{mediaID}", h.serveFederatedMedia)
	// 旧版本站点的成员没有本站账号，凭签名下载。
	r.Get("/federation/files/{conversationId}/{messageId}/{fileId}", h.DownloadLinkedFile)
	r.With(auth).Get("/federation/avatars/{mediaID}", h.serveFederatedAvatar)
	r.With(auth).Head("/federation/avatars/{mediaID}", h.serveFederatedAvatar)
	r.With(auth).Post("/conversations/{conversationId}/federation/actions", h.federationRichAction)
	for _, action := range []string{"withdraw", "revoke"} {
		r.With(auth).Post("/conversations/{conversationId}/federation/cards/{messageId}/"+action, h.changeFederationCard(action))
	}
}

func (h *Handler) federationRichAction(w http.ResponseWriter, r *http.Request) {
	user, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	room, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var in appchat.FederationRichAction
	if err := decodeJSON(r, &in); err != nil {
		response.RespondError(w, r, err)
		return
	}
	events, err := h.federation.repo.RichAction(r.Context(), room.UUID(), user.UUID(), in)
	if err != nil {
		if in.Kind == "card" {
			err = cardError(err)
		}
		respondFederationError(w, r, err)
		return
	}
	h.svc.PublishFederatedEvents(r.Context(), events)
	response.RespondOK(w, map[string]bool{"accepted": true})
}

// changeFederationCard 撤回一份申请，或收回已经同意的权限。谁有资格由边车按房间持有方的规则判断。
func (h *Handler) changeFederationCard(action string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		actor, err := currentUserID(r)
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
		room, err := parsePathID(chi.URLParam(r, "conversationId"))
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
		message, err := parsePathID(chi.URLParam(r, "messageId"))
		if err != nil {
			response.RespondError(w, r, err)
			return
		}
		if err := h.federation.repo.CanControl(r.Context(), room.UUID(), actor.UUID(), false); err != nil {
			respondFederationError(w, r, err)
			return
		}
		card, err := h.federation.repo.Card(r.Context(), room.UUID(), message.UUID())
		if err != nil {
			respondFederationError(w, r, err)
			return
		}
		if card == nil {
			response.RespondError(w, r, shared.NotFound("机器人卡片"))
			return
		}
		path := "/local/v1/cards/" + url.PathEscape(card.ID) + "/" + action
		if err := h.federation.request(r.Context(), http.MethodPost, path, map[string]string{"actor_local_user_id": actor.String()}, nil); err != nil {
			respondFederationError(w, r, cardError(err))
			return
		}
		response.RespondOK(w, map[string]bool{"accepted": true})
	}
}

func (h *Handler) federationSettings(w http.ResponseWriter, r *http.Request) {
	user, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if r.Method == http.MethodPatch {
		var patch struct {
			AllowDM      *bool `json:"allow_federated_dm"`
			ReadReceipts *bool `json:"share_read_receipts"`
			Presence     *bool `json:"share_presence"`
		}
		if err := decodeJSON(r, &patch); err != nil {
			response.RespondError(w, r, err)
			return
		}
		update := func() error {
			return h.federation.repo.UpdatePrivacy(r.Context(), user.UUID(), patch.AllowDM, patch.ReadReceipts, patch.Presence)
		}
		if h.svc != nil && patch.Presence != nil {
			err = h.svc.UpdateFederatedPresenceSharing(r.Context(), user, *patch.Presence, update)
		} else {
			err = update()
		}
		if err != nil {
			respondFederationError(w, r, err)
			return
		}
	}
	local, err := h.federation.repo.LocalUser(r.Context(), user.UUID())
	if err != nil {
		respondFederationError(w, r, err)
		return
	}
	response.RespondOK(w, struct {
		Address string `json:"address"`
		v1.UserPrivacySettings
	}{Address: user.String() + "@" + h.federation.domain, UserPrivacySettings: local.Privacy})
}

func (h *Handler) changeRoomFederation(w http.ResponseWriter, r *http.Request) {
	actor, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	room, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	if err := h.federation.repo.CanControl(r.Context(), room.UUID(), actor.UUID(), true); err != nil {
		respondFederationError(w, r, err)
		return
	}
	action := "/federate"
	if r.Method == http.MethodDelete {
		action = "/unfederate"
	}
	result, err := h.federation.call(r.Context(), "/local/v1/rooms/"+room.String()+action, map[string]string{"actor_local_user_id": actor.String()})
	if err != nil {
		respondFederationError(w, r, err)
		return
	}
	response.RespondOK(w, result)
}

func (h *Handler) inviteFederatedMember(w http.ResponseWriter, r *http.Request) {
	actor, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	room, err := parsePathID(chi.URLParam(r, "conversationId"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var in v1.InviteRemoteUserRequest
	if err := decodeJSON(r, &in); err != nil {
		response.RespondError(w, r, err)
		return
	}
	in.ActorLocalUserID = actor.String()
	result, err := h.federation.repo.Invite(r.Context(), room.UUID(), in)
	if err != nil {
		respondFederationError(w, r, err)
		return
	}
	response.RespondOK(w, result)
}

func (h *Handler) federatedDirectMessage(w http.ResponseWriter, r *http.Request) {
	actor, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	var in v1.OpenDirectMessageRequest
	if err := decodeJSON(r, &in); err != nil {
		response.RespondError(w, r, err)
		return
	}
	if in.TxnID == "" {
		in.TxnID = uuid.NewSHA1(uuid.NameSpaceURL, []byte(actor.String()+"@"+in.TargetFederationID)).String()
	}
	result, err := h.federation.call(r.Context(), "/local/v1/direct-messages", map[string]string{
		"initiator_local_user_id": actor.String(), "target_federation_id": in.TargetFederationID, "txn_id": in.TxnID,
	})
	if err != nil {
		respondFederationError(w, r, err)
		return
	}
	response.RespondOK(w, result)
}

func (c *federationControls) call(ctx context.Context, path string, input map[string]string) (v1.Room, error) {
	var room v1.Room
	err := c.request(ctx, http.MethodPost, path, input, &room)
	return room, err
}

func (c *federationControls) sendEphemeral(ctx context.Context, event appchat.FederationEphemeral) {
	ctx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	_ = c.request(ctx, http.MethodPost, "/local/v1/ephemeral", event, nil)
}

// botCommands 向机器人所在的站点查询它的命令。房间没有联邦、对方或边车还不支持时返回空。
func (c *federationControls) botCommands(ctx context.Context, conversationID shared.ID, federationID string) ([]appchat.BotCommand, error) {
	var out struct {
		Items []appchat.BotCommand `json:"items"`
	}
	err := c.request(ctx, http.MethodGet, "/local/v1/rooms/"+conversationID.String()+"/members/"+url.PathEscape(federationID)+"/commands", nil, &out)
	var known appchat.FederationError
	if errors.As(err, &known) && (known.Status == http.StatusNotFound || known.Status == http.StatusConflict) {
		return nil, nil
	}
	return out.Items, err
}

func (c *federationControls) request(ctx context.Context, method, path string, input, out any) error {
	var data []byte
	if input != nil {
		var err error
		data, err = json.Marshal(input)
		if err != nil {
			return err
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, c.url+path, bytes.NewReader(data))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.secret)
	req.Header.Set("Content-Type", "application/json")
	res, err := c.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	decoder := json.NewDecoder(io.LimitReader(res.Body, 512<<10))
	if res.StatusCode >= 200 && res.StatusCode < 300 {
		if out == nil {
			return nil
		}
		return decoder.Decode(out)
	}
	if res.StatusCode >= 400 && res.StatusCode < 500 {
		var body v1.ErrorResponse
		_ = decoder.Decode(&body)
		return appchat.FederationError{Status: res.StatusCode, Code: body.Error.Code}
	}
	return fmt.Errorf("边车 Local API 返回 HTTP %d", res.StatusCode)
}

// cardError 换成答复卡片的人看得懂的说法。
func cardError(err error) error {
	switch status, _ := appchat.FederationStatus(err); status {
	case http.StatusForbidden:
		return shared.Forbidden("这张卡片不归你处理")
	case http.StatusConflict:
		return shared.Conflict("这张卡片已经处理过，或者过期了")
	}
	return err
}

func respondFederationError(w http.ResponseWriter, r *http.Request, err error) {
	var known *shared.DomainError
	if errors.As(err, &known) {
		response.RespondError(w, r, err)
		return
	}
	status, detail := appchat.FederationStatus(err)
	switch status {
	case http.StatusBadRequest:
		err = shared.BadRequest("联邦请求参数无效")
	case http.StatusForbidden:
		message := "当前用户无权执行联邦操作"
		if detail.Code == v1.ErrorCodeDMForbidden {
			message = "跨站私聊需要共同的联邦房间，并由对方允许接收"
		}
		err = shared.Forbidden(message)
	case http.StatusNotFound:
		err = shared.NotFound("联邦房间或用户")
	case http.StatusConflict:
		err = shared.Conflict("房间当前的联邦状态不允许该操作")
	default:
		err = shared.Internal("联邦服务暂不可用", err)
	}
	response.RespondError(w, r, err)
}
