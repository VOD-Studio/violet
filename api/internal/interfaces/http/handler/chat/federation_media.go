package chat

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/go-chi/chi/v5"

	appchat "violet-api/internal/application/chat"
	domainupload "violet-api/internal/domain/upload"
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
	file, info, err := openUpload(rootPath, mediaPath)
	if err != nil {
		return false
	}
	defer file.Close()
	if info.Size() > limit {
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
	// 每次读取均校验房间成员身份，浏览器不能不经校验就使用缓存，防止退群/删消息后继续展示私密媒体。
	if appchat.IsFederationFile(item.MimeType) {
		h.proxyFederatedFile(w, r, item)
		return
	}
	if appchat.FederationImageMIME(appchat.NormalizeFederationMIME(item.MimeType)) {
		h.serveFederatedImage(w, r, item.MediaID)
		return
	}
	h.proxyFederatedMedia(w, r, item.MediaID, "private, no-store", "", true)
}

// serveFederatedImage 返回外站图片，调用前须已确认读者可以查看。
//
// 媒体标识对应的内容不会改变，因此用它生成 ETag：浏览器仍然每次来问，通过校验后不必重新下载。
func (h *Handler) serveFederatedImage(w http.ResponseWriter, r *http.Request, mediaID string) {
	sum := sha256.Sum256([]byte(mediaID))
	etag := `"` + hex.EncodeToString(sum[:16]) + `"`
	// 反向代理压缩响应时会把 ETag 改成弱校验，加上 W/ 前缀。
	if strings.Contains(r.Header.Get("If-None-Match"), etag) {
		w.Header().Set("ETag", etag)
		w.Header().Set("Cache-Control", "private, no-cache")
		w.WriteHeader(http.StatusNotModified)
		return
	}
	h.proxyFederatedMedia(w, r, mediaID, "private, no-cache", etag, true)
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
	h.proxyFederatedMedia(w, r, mediaID, "private, max-age=300", "", false)
}

// proxyFederatedFile 经边车下载跨站文件。边车只向互联白名单内的站点取文件，这里不会按消息内容访问任何地址。
func (h *Handler) proxyFederatedFile(w http.ResponseWriter, r *http.Request, item v1.MediaItem) {
	res, err := h.fetchFederatedMedia(r.Context(), http.MethodGet, item.MediaID, "")
	if err != nil {
		http.Error(w, "跨站文件暂不可用", http.StatusBadGateway)
		return
	}
	defer res.Body.Close()
	name := appchat.FederationFileName(item)
	head := make([]byte, domainupload.ChatFileHeadSize)
	n, err := io.ReadFull(res.Body, head)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) || res.StatusCode != http.StatusOK || res.ContentLength > domainupload.MaxChatFileSize {
		http.Error(w, "跨站文件暂不可用", http.StatusBadGateway)
		return
	}
	if _, err := domainupload.CheckChatFile(name, head[:n]); err != nil {
		response.RespondError(w, r, err)
		return
	}
	setDownloadHeaders(w.Header(), name)
	if res.ContentLength >= 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(res.ContentLength, 10))
	}
	if r.Method == http.MethodHead {
		return
	}
	body := io.MultiReader(bytes.NewReader(head[:n]), res.Body)
	_, _ = io.Copy(w, io.LimitReader(body, domainupload.MaxChatFileSize))
}

const (
	// federatedVoicePrefetchMax 与网页会整段下载的语音大小一致，更大的由播放器边下边放。
	federatedVoicePrefetchMax = 6 << 20
	// federatedPrefetches 是同时预先读取的外站语音和图片数，超出的等读者打开时再取。
	federatedPrefetches      = 4
	federatedPrefetchTimeout = 2 * time.Minute
)

// PrefetchFederatedMedia 让边车提前把外站发来的语音和图片存进它的缓存，读者打开时不必等对方站点。立即返回。
func (h *Handler) PrefetchFederatedMedia(message v1.WriteMessageRequest) {
	var content v1.MediaMessageContent
	if message.EventType != v1.EventMessageMedia || json.Unmarshal(message.Content, &content) != nil {
		return
	}
	for _, item := range content.Items {
		limit := int64(federatedVoicePrefetchMax)
		if appchat.FederationImageMIME(item.MimeType) {
			limit = appchat.MaxFederationImageSize
		} else if !appchat.FederationAudioMIME(item.MimeType) {
			continue
		}
		if item.Size > limit {
			continue
		}
		select {
		case h.federation.prefetches <- struct{}{}:
		default:
			return
		}
		go func() {
			defer func() { <-h.federation.prefetches }()
			ctx, cancel := context.WithTimeout(context.Background(), federatedPrefetchTimeout)
			defer cancel()
			res, err := h.fetchFederatedMedia(ctx, http.MethodGet, item.MediaID, "")
			if err != nil {
				return
			}
			defer res.Body.Close()
			_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, limit))
		}()
	}
}

func (h *Handler) fetchFederatedMedia(ctx context.Context, method, mediaID, byteRange string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, method, h.federation.mediaURL(mediaID, time.Now()), nil)
	if err != nil {
		return nil, err
	}
	// Kizuna v0.1.1 支持 Bearer 鉴权访问 /local/v1/media/{mediaID}，同时保留签名查询串兼容 v0.1.0 边车。
	if h.federation.secret != "" {
		req.Header.Set("Authorization", "Bearer "+h.federation.secret)
	}
	if byteRange != "" {
		req.Header.Set("Range", byteRange)
	}
	client := h.federation.mediaClient
	if client == nil {
		client = h.federation.client
	}
	return client.Do(req)
}

// proxyFederatedMedia 经边车读取外站媒体。etag 为空时不写，且只写在成功的响应上，否则浏览器会把错误页当成图片一直用。
func (h *Handler) proxyFederatedMedia(w http.ResponseWriter, r *http.Request, mediaID, cacheControl, etag string, allowPlayback bool) {
	method := http.MethodGet
	if r.Method == http.MethodHead {
		method = http.MethodHead
	}
	byteRange := ""
	if allowPlayback {
		byteRange = strings.TrimSpace(r.Header.Get("Range"))
	}
	res, err := h.fetchFederatedMedia(r.Context(), method, mediaID, byteRange)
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
	if etag != "" {
		w.Header().Set("ETag", etag)
	}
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
