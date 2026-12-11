package chat

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/go-chi/chi/v5"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/interfaces/http/response"
)

const federationMediaLimit = 10 << 20

func adapterMedia(repo appchat.FederationStore, uploadDir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		image, err := repo.LocalMedia(r.Context(), chi.URLParam(r, "mediaID"))
		if err == nil && serveLocalFederationImage(w, r, uploadDir, image) {
			return
		}
		if err == nil {
			err = appchat.FederationError{Status: http.StatusNotFound, Code: v1.ErrorCodeNotFound}
		}
		status, detail := appchat.FederationStatus(err)
		writeAdapter(w, v1.ErrorResponse{Error: detail}, status)
	}
}

func serveLocalFederationImage(w http.ResponseWriter, r *http.Request, uploadDir string, image appchat.FederationMediaFile) bool {
	if !appchat.FederationImageMIME(image.MIMEType) {
		return false
	}
	rootPath, err := filepath.Abs(uploadDir)
	if err != nil {
		return false
	}
	imagePath := image.Path
	if image.UploadRelative {
		slashed := filepath.ToSlash(imagePath)
		if !filepath.IsLocal(imagePath) || (!strings.HasPrefix(slashed, "emojis/") &&
			!strings.HasPrefix(slashed, "avatar/") && !strings.HasPrefix(slashed, "avatars/")) {
			return false
		}
		imagePath = filepath.Join(rootPath, imagePath)
	}
	path, err := filepath.Abs(imagePath)
	if err != nil {
		return false
	}
	relative, err := filepath.Rel(rootPath, path)
	if err != nil || !filepath.IsLocal(relative) {
		return false
	}
	root, err := os.OpenRoot(rootPath)
	if err != nil {
		return false
	}
	defer root.Close()
	file, err := root.Open(relative)
	if err != nil {
		return false
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > federationMediaLimit {
		return false
	}
	w.Header().Set("Content-Type", image.MIMEType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeContent(w, r, "", info.ModTime(), file)
	return true
}

func (h *Handler) serveFederatedMedia(w http.ResponseWriter, r *http.Request) {
	viewer, err := currentUserID(r)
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
	item, err := h.svc.FederationMediaForMember(r.Context(), viewer, room, message, chi.URLParam(r, "mediaID"))
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	h.proxyFederatedImage(w, r, item.MediaID, "private, no-store")
}

func (h *Handler) serveFederatedAvatar(w http.ResponseWriter, r *http.Request) {
	viewer, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	rawID := chi.URLParam(r, "mediaID")
	if decoded, err := url.PathUnescape(rawID); err == nil {
		rawID = decoded
	}
	mediaID, err := h.federation.repo.ShadowAvatarMedia(r.Context(), viewer.UUID(), rawID)
	if err != nil {
		respondFederationError(w, r, err)
		return
	}
	h.proxyFederatedImage(w, r, mediaID, "private, max-age=300")
}

func (h *Handler) proxyFederatedImage(w http.ResponseWriter, r *http.Request, mediaID, cacheControl string) {
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, h.federation.mediaURL(mediaID, time.Now()), nil)
	if err != nil {
		http.Error(w, "联邦图片暂不可用", http.StatusBadGateway)
		return
	}
	res, err := h.federation.client.Do(req)
	if err != nil {
		http.Error(w, "联邦图片暂不可用", http.StatusBadGateway)
		return
	}
	defer res.Body.Close()
	contentType, _, _ := mime.ParseMediaType(res.Header.Get("Content-Type"))
	if res.StatusCode != http.StatusOK || !appchat.FederationImageMIME(contentType) || res.ContentLength > federationMediaLimit {
		http.Error(w, "联邦图片暂不可用", http.StatusBadGateway)
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", cacheControl)
	_, _ = io.Copy(w, io.LimitReader(res.Body, federationMediaLimit))
}

// The v0.1.0 sidecar signs adapter URLs at delivery time. Refresh the private
// signature after authorizing the viewer so archived messages still have images.
func (c *federationControls) mediaURL(mediaID string, now time.Time) string {
	key := hmac.New(sha256.New, []byte(c.secret))
	_, _ = key.Write([]byte("kizuna-media-proxy-v1|" + c.domain))
	expiry := strconv.FormatInt(now.Add(time.Minute).Unix(), 10)
	sig := hmac.New(sha256.New, key.Sum(nil))
	_, _ = fmt.Fprintf(sig, "%s|%s", mediaID, expiry)
	return c.url + "/local/v1/media/" + url.PathEscape(mediaID) + "?exp=" + expiry + "&sig=" + hex.EncodeToString(sig.Sum(nil))
}
