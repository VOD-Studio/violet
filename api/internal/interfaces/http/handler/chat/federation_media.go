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

func adapterMedia(repo appchat.FederationStore, uploadDir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		media, err := repo.LocalMedia(r.Context(), chi.URLParam(r, "mediaID"))
		if err == nil && serveLocalFederationMedia(w, r, uploadDir, media) {
			return
		}
		if err == nil {
			err = appchat.FederationError{Status: http.StatusNotFound, Code: v1.ErrorCodeNotFound}
		}
		status, detail := appchat.FederationStatus(err)
		writeAdapter(w, v1.ErrorResponse{Error: detail}, status)
	}
}

func serveLocalFederationMedia(w http.ResponseWriter, r *http.Request, uploadDir string, media appchat.FederationMediaFile) bool {
	mimeType := appchat.NormalizeFederationMIME(media.MIMEType)
	limit := appchat.FederationMediaMaxBytes(mimeType)
	if limit <= 0 {
		return false
	}
	rootPath, err := filepath.Abs(uploadDir)
	if err != nil {
		return false
	}
	mediaPath := media.Path
	if media.UploadRelative {
		slashed := filepath.ToSlash(mediaPath)
		if !filepath.IsLocal(mediaPath) || (!strings.HasPrefix(slashed, "emojis/") &&
			!strings.HasPrefix(slashed, "avatar/") && !strings.HasPrefix(slashed, "avatars/")) {
			return false
		}
		mediaPath = filepath.Join(rootPath, mediaPath)
	}
	path, err := filepath.Abs(mediaPath)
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
	if err != nil || !info.Mode().IsRegular() || info.Size() > limit {
		return false
	}
	w.Header().Set("Content-Type", mimeType)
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
	// 每次读取均校验房间成员身份，保持 private, no-store 防止退群/删消息后浏览器继续展示私密媒体。
	h.proxyFederatedMedia(w, r, item.MediaID, "private, no-store", true)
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
	h.proxyFederatedMedia(w, r, mediaID, "private, max-age=300", false)
}

func (h *Handler) proxyFederatedMedia(w http.ResponseWriter, r *http.Request, mediaID, cacheControl string, allowPlayback bool) {
	method := http.MethodGet
	if r.Method == http.MethodHead {
		method = http.MethodHead
	}
	req, err := http.NewRequestWithContext(r.Context(), method, h.federation.mediaURL(mediaID, time.Now()), nil)
	if err != nil {
		http.Error(w, "联邦媒体暂不可用", http.StatusBadGateway)
		return
	}
	// Kizuna v0.1.1 支持 Bearer 鉴权访问 /local/v1/media/{mediaID}，同时保留签名查询串兼容 v0.1.0 边车。
	if h.federation.secret != "" {
		req.Header.Set("Authorization", "Bearer "+h.federation.secret)
	}
	if rangeHeader := strings.TrimSpace(r.Header.Get("Range")); rangeHeader != "" && allowPlayback {
		req.Header.Set("Range", rangeHeader)
	}
	client := h.federation.mediaClient
	if client == nil {
		client = h.federation.client
	}
	res, err := client.Do(req)
	if err != nil {
		http.Error(w, "联邦媒体暂不可用", http.StatusBadGateway)
		return
	}
	defer res.Body.Close()
	if allowPlayback && res.StatusCode == http.StatusRequestedRangeNotSatisfiable {
		if contentRange := res.Header.Get("Content-Range"); contentRange != "" {
			w.Header().Set("Content-Range", contentRange)
		}
		w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
		return
	}
	contentType, _, _ := mime.ParseMediaType(res.Header.Get("Content-Type"))
	contentType = appchat.NormalizeFederationMIME(contentType)
	allowed := appchat.FederationImageMIME(contentType) || (allowPlayback && (appchat.FederationVideoMIME(contentType) || appchat.FederationAudioMIME(contentType)))
	limit := appchat.FederationMediaMaxBytes(contentType)
	statusOK := res.StatusCode == http.StatusOK || (allowPlayback && res.StatusCode == http.StatusPartialContent)
	if !statusOK || !allowed || limit <= 0 || res.ContentLength > limit {
		http.Error(w, "联邦媒体暂不可用", http.StatusBadGateway)
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", cacheControl)
	if acceptRanges := res.Header.Get("Accept-Ranges"); acceptRanges != "" {
		w.Header().Set("Accept-Ranges", acceptRanges)
	}
	if contentRange := res.Header.Get("Content-Range"); contentRange != "" {
		w.Header().Set("Content-Range", contentRange)
	}
	if res.ContentLength >= 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(res.ContentLength, 10))
	}
	w.WriteHeader(res.StatusCode)
	if method == http.MethodHead {
		return
	}
	_, _ = io.Copy(w, io.LimitReader(res.Body, limit))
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
