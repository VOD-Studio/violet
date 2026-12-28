package chat

import (
	"fmt"
	"net/http"
	"strconv"
	"time"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/interfaces/http/response"
)

type StreamHandler struct {
	manager *appchat.ConnectionManager
	svc     *appchat.Service
}

// NewStreamHandler 构造聊天 SSE handler。
func NewStreamHandler(manager *appchat.ConnectionManager, svc *appchat.Service) *StreamHandler {
	return &StreamHandler{manager: manager, svc: svc}
}

// Stream 建立当前用户聊天事件流。
func (h *StreamHandler) Stream(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		response.RespondError(w, r, fmt.Errorf("当前响应不支持 SSE"))
		return
	}
	userID, err := currentUserID(r)
	if err != nil {
		response.RespondError(w, r, err)
		return
	}
	lastSequence := int64(0)
	if value := r.Header.Get("Last-Event-ID"); value != "" {
		lastSequence, err = strconv.ParseInt(value, 10, 64)
		if err != nil || lastSequence < 0 {
			lastSequence = 0
		}
	}

	// 先注册订阅通道再 Flush 响应头和补发历史，避免客户端 onopen 触发回查或补发期间漏掉实时事件。
	ch, cleanup := h.manager.Register(userID)
	defer cleanup()

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	flusher.Flush()

	maxReplayed := lastSequence
	// 首连（无有效 Last-Event-ID）不重放历史：登录后的会话列表与未读数由客户端
	// 全量拉取对账，从最老事件补发满额 limit 条只会让前端逐条失效查询，形成
	// 每次登录约百次的请求风暴。补发只服务断线重连的对账。
	if lastSequence > 0 {
		if events, replayErr := h.svc.EventsAfter(r.Context(), userID, lastSequence, 100); replayErr == nil {
			for _, event := range events {
				writeEvent(w, event)
				if seq, parseErr := strconv.ParseInt(event.ID, 10, 64); parseErr == nil && seq > maxReplayed {
					maxReplayed = seq
				}
			}
			flusher.Flush()
		}
	}

	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case event, open := <-ch:
			if !open {
				return
			}
			if maxReplayed > 0 && event.ID != "" {
				if seq, parseErr := strconv.ParseInt(event.ID, 10, 64); parseErr == nil && seq <= maxReplayed {
					continue
				}
			}
			writeEvent(w, event)
			flusher.Flush()
		case <-ticker.C:
			_, _ = fmt.Fprint(w, ": heartbeat\n\n")
			flusher.Flush()
			h.svc.RefreshFederatedPresence(r.Context(), userID)
		}
	}
}

// writeEvent 写一帧 SSE。空 ID（瞬态事件，如输入状态）不写 `id:` 行——
// 该字段驱动浏览器自动重连的 Last-Event-ID，写入瞬态事件会污染其他事件类型
// 依赖的补发序号。
func writeEvent(w http.ResponseWriter, event appchat.EventDTO) {
	if event.ID != "" {
		fmt.Fprintf(w, "id: %s\n", event.ID)
	}
	fmt.Fprintf(w, "event: chat\ndata: %s\n\n", appchat.MarshalEvent(event))
}
