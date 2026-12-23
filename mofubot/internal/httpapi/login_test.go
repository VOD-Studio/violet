package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestLoginCodeWorksOnceAndExpires(t *testing.T) {
	l, now := newLogins(), time.Now()
	code := l.code(now)
	session, ok := l.exchange(code, now)
	if !ok || !l.valid(session, now) {
		t.Fatal("登录码应能换取会话")
	}
	if _, ok := l.exchange(code, now); ok {
		t.Fatal("登录码不能重复使用")
	}
	if _, ok := l.exchange(l.code(now), now.Add(loginCodeTTL)); ok {
		t.Fatal("过期的登录码不能使用")
	}
	if l.valid(session, now.Add(adminSessionTTL)) || l.valid("", now) || l.valid(code, now) {
		t.Fatal("过期或伪造的会话不能使用")
	}
	l.end(session)
	if l.valid(session, now) {
		t.Fatal("退出后会话应立即失效")
	}
}

func TestSessionCannotIssueLoginCodes(t *testing.T) {
	s := &Server{Deps: Deps{AdminToken: "admin-token-0123456789"}, mux: http.NewServeMux(), logins: newLogins()}
	s.loginRoutes()
	session, _ := s.logins.exchange(s.logins.code(time.Now()), time.Now())
	for token, want := range map[string]int{s.AdminToken: http.StatusCreated, session: http.StatusUnauthorized, "": http.StatusUnauthorized} {
		r := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/v1/admin/logins", strings.NewReader("{}"))
		r.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		s.mux.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("状态 %d，期望 %d", w.Code, want)
		}
	}
	r := httptest.NewRequestWithContext(t.Context(), http.MethodDelete, "/v1/admin/session", nil)
	r.Header.Set("Authorization", "Bearer "+session)
	w := httptest.NewRecorder()
	s.mux.ServeHTTP(w, r)
	if w.Code != http.StatusNoContent || s.logins.valid(session, time.Now()) {
		t.Fatalf("会话应能进入后台并退出，状态 %d", w.Code)
	}
}
