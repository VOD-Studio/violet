package chat

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
)

func videoQualityInput(r *http.Request) (appchat.VideoQualityInput, error) {
	to, err := parseTarget(r)
	return appchat.VideoQualityInput{
		UserID: to.userID, ConversationID: to.conversationID, MessageID: to.messageID,
		Quality: domainchat.VideoQuality(chi.URLParam(r, "quality")),
	}, err
}

// AttachVideoQuality 给自己发的视频补上一档清晰度。
func (h *Handler) AttachVideoQuality(w http.ResponseWriter, r *http.Request) {
	in, err := videoQualityInput(r)
	var req struct {
		MediaID string `json:"media_id" validate:"required"`
	}
	if err == nil {
		err = decodeJSON(r, &req)
	}
	if err == nil {
		mediaID, parseErr := parsePathID(req.MediaID)
		if err = parseErr; err == nil {
			err = h.svc.AttachVideoQuality(r.Context(), in, mediaID)
		}
	}
	respondDone(w, r, err)
}

// DropVideoQuality 放弃还没传的一档清晰度。
func (h *Handler) DropVideoQuality(w http.ResponseWriter, r *http.Request) {
	in, err := videoQualityInput(r)
	if err == nil {
		err = h.svc.DropVideoQuality(r.Context(), in)
	}
	respondDone(w, r, err)
}
