package httpapi

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"net/http"
	"sync"
	"time"
)

const (
	loginCodeTTL    = time.Minute
	adminSessionTTL = 8 * time.Hour
	maxLoginEntries = 1000
)

// logins 让持有后台凭据的服务端把已登录的管理员带进后台，浏览器不接触凭据本身。
// 只存在内存里：重启后需要重新登录。
type logins struct {
	mu       sync.Mutex
	codes    map[[32]byte]time.Time
	sessions map[[32]byte]time.Time
}

func newLogins() *logins {
	return &logins{codes: map[[32]byte]time.Time{}, sessions: map[[32]byte]time.Time{}}
}

func issue(entries map[[32]byte]time.Time, ttl time.Duration, now time.Time) string {
	for key, expires := range entries {
		if !now.Before(expires) || len(entries) >= maxLoginEntries {
			delete(entries, key)
		}
	}
	raw := make([]byte, 32)
	_, _ = rand.Read(raw)
	token := hex.EncodeToString(raw)
	entries[sha256.Sum256([]byte(token))] = now.Add(ttl)
	return token
}

// code 签发一次性登录码。
func (l *logins) code(now time.Time) string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return issue(l.codes, loginCodeTTL, now)
}

// exchange 用登录码换取限时会话，每个登录码只能使用一次。
func (l *logins) exchange(code string, now time.Time) (string, bool) {
	key := sha256.Sum256([]byte(code))
	l.mu.Lock()
	defer l.mu.Unlock()
	expires, ok := l.codes[key]
	delete(l.codes, key)
	if !ok || !now.Before(expires) {
		return "", false
	}
	return issue(l.sessions, adminSessionTTL, now), true
}

func (l *logins) valid(session string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	expires, ok := l.sessions[sha256.Sum256([]byte(session))]
	return ok && now.Before(expires)
}

func (l *logins) end(session string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.sessions, sha256.Sum256([]byte(session)))
}

func (s *Server) ownsAdminToken(r *http.Request) bool {
	return subtle.ConstantTimeCompare([]byte(bearer(r)), []byte(s.AdminToken)) == 1
}

func (s *Server) loginRoutes() {
	s.mux.HandleFunc("POST /v1/admin/logins", func(w http.ResponseWriter, r *http.Request) {
		// 会话不能再签发登录码，否则可以无限续期。
		if !s.ownsAdminToken(r) {
			writeError(w, http.StatusUnauthorized, "unauthorized", "后台凭据无效")
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{"code": s.logins.code(time.Now()), "expires_in": int(loginCodeTTL.Seconds())})
	})
	s.mux.HandleFunc("POST /v1/admin/session", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Code string `json:"code"`
		}
		if !decode(w, r, 1<<10, &in) {
			return
		}
		token, ok := s.logins.exchange(in.Code, time.Now())
		if !ok {
			writeError(w, http.StatusUnauthorized, "invalid_code", "登录链接已失效，请从网站重新打开")
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusCreated, map[string]string{"token": token})
	})
	s.admin("DELETE /v1/admin/session", func(w http.ResponseWriter, r *http.Request) {
		s.logins.end(bearer(r))
		w.WriteHeader(http.StatusNoContent)
	})
}
