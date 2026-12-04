package resumerenderer

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/rs/zerolog"
)

type httpRenderRequest struct {
	Payload   json.RawMessage `json:"payload"`
	PaperSize string          `json:"paper_size"`
	PrintPath string          `json:"print_path,omitempty"`
	TimeoutMS int64           `json:"timeout_ms,omitempty"`
}

type httpErrorBody struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

// NewHandler 构造内网渲染 HTTP 处理器（GET /health、POST /internal/render 与 POST /internal/restart）。
func NewHandler(pool *Pool, cfg Config, logger zerolog.Logger) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", handleHealth(pool))
	mux.HandleFunc("POST /internal/render", handleRender(pool, cfg, logger))
	mux.HandleFunc("POST /internal/restart", handleRestart(pool, cfg))
	return mux
}

func handleRestart(pool *Pool, cfg Config) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !verifyBearerToken(r.Header.Get("Authorization"), cfg.AuthToken) {
			writeJSON(w, http.StatusUnauthorized, httpErrorBody{
				Code:    "UNAUTHORIZED",
				Message: "missing or invalid renderer bearer token",
			})
			return
		}
		restarted := pool.TriggerRestart()
		writeJSON(w, http.StatusOK, map[string]bool{"restarted": restarted})
	}
}

func handleHealth(pool *Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		snap := pool.Health()
		status := http.StatusOK
		if !snap.OK {
			status = http.StatusServiceUnavailable
		}
		writeJSON(w, status, snap)
	}
}

func handleRender(pool *Pool, cfg Config, logger zerolog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		started := time.Now()

		if !verifyBearerToken(r.Header.Get("Authorization"), cfg.AuthToken) {
			writeJSON(w, http.StatusUnauthorized, httpErrorBody{
				Code:    "UNAUTHORIZED",
				Message: "missing or invalid renderer bearer token",
			})
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, MaxRequestBodyBytes)
		defer r.Body.Close()

		rawBody, err := io.ReadAll(r.Body)
		if err != nil {
			var maxBytesErr *http.MaxBytesError
			if errors.As(err, &maxBytesErr) {
				writeJSON(w, http.StatusRequestEntityTooLarge, httpErrorBody{
					Code:    "PAYLOAD_TOO_LARGE",
					Message: "render payload exceeds 512KB limit",
				})
				return
			}
			writeJSON(w, http.StatusBadRequest, httpErrorBody{
				Code:    "INVALID_BODY",
				Message: "failed to read render request body",
			})
			return
		}

		var reqBody httpRenderRequest
		if err := json.Unmarshal(rawBody, &reqBody); err != nil {
			writeJSON(w, http.StatusBadRequest, httpErrorBody{
				Code:    "INVALID_JSON",
				Message: "invalid render request json body",
			})
			return
		}

		timeout := cfg.DefaultRenderTimeout
		if reqBody.TimeoutMS > 0 {
			reqTimeout := time.Duration(reqBody.TimeoutMS) * time.Millisecond
			if reqTimeout < time.Second {
				reqTimeout = time.Second
			}
			if reqTimeout > cfg.MaxRenderTimeout {
				reqTimeout = cfg.MaxRenderTimeout
			}
			timeout = reqTimeout
		}

		res, err := pool.Render(r.Context(), RenderRequest{
			Payload:   reqBody.Payload,
			PaperSize: reqBody.PaperSize,
			PrintPath: reqBody.PrintPath,
			Timeout:   timeout,
		})
		if err != nil {
			status, code := mapRenderError(err)
			logger.Warn().
				Err(err).
				Int("status", status).
				Str("code", code).
				Int64("duration_ms", time.Since(started).Milliseconds()).
				Msg("resume pdf render failed")
			writeJSON(w, status, httpErrorBody{
				Code:    code,
				Message: err.Error(),
			})
			return
		}

		logger.Info().
			Int("page_count", res.PageCount).
			Int("pdf_bytes", len(res.PDF)).
			Int64("blocked_requests", res.BlockedRequests).
			Int64("duration_ms", time.Since(started).Milliseconds()).
			Msg("resume pdf rendered")

		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Length", strconv.Itoa(len(res.PDF)))
		w.Header().Set("X-Resume-Page-Count", strconv.Itoa(res.PageCount))
		w.Header().Set("X-Renderer-Version", cfg.RendererVersion)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(res.PDF)
	}
}

func verifyBearerToken(authHeader, expectedToken string) bool {
	if expectedToken == "" {
		return true
	}
	const prefix = "Bearer "
	if !strings.HasPrefix(authHeader, prefix) {
		return false
	}
	provided := authHeader[len(prefix):]
	if len(provided) != len(expectedToken) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(provided), []byte(expectedToken)) == 1
}

func mapRenderError(err error) (int, string) {
	switch {
	case errors.Is(err, ErrInvalidInput):
		return http.StatusBadRequest, "INVALID_INPUT"
	case errors.Is(err, ErrTooManyPages):
		return http.StatusUnprocessableEntity, "PDF_TOO_MANY_PAGES"
	case errors.Is(err, ErrQueueFull), errors.Is(err, ErrShuttingDown):
		return http.StatusServiceUnavailable, "RENDERER_BUSY"
	case errors.Is(err, ErrRenderTimeout):
		return http.StatusGatewayTimeout, "RENDER_TIMEOUT"
	default:
		return http.StatusInternalServerError, "RENDER_FAILED"
	}
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
