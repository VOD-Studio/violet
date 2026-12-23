package mofubot

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/require"

	"violet-api/config"
	app "violet-api/internal/application/mofubot"
	"violet-api/internal/middleware"
)

func TestDispatcherUsesTheSameMiddlewareAsBrowsers(t *testing.T) {
	cookie := config.CookieConfig{SessionName: "session", CSRFName: "csrf"}
	r := chi.NewRouter()
	r.Route("/api/v1", func(v1 chi.Router) {
		v1.Use(middleware.CSRF(cookie, nil))
		v1.Post("/items/{id}", func(w http.ResponseWriter, r *http.Request) {
			session := ""
			if c, err := r.Cookie("session"); err == nil {
				session = c.Value
			}
			body, _ := io.ReadAll(r.Body)
			_ = json.NewEncoder(w).Encode(map[string]string{
				"session": session, "ip": middleware.GetClientIP(r), "agent": r.UserAgent(), "body": string(body), "id": chi.URLParam(r, "id"), "q": r.URL.Query().Get("q"),
			})
		})
		v1.Get("/away", func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, "https://example.com", http.StatusFound)
		})
	})
	d := NewDispatcher(cookie)
	_, err := d.Do(t.Context(), app.Request{Method: "GET", Path: "/away"})
	require.Error(t, err, "路由绑定前不能执行")
	d.Bind(r)

	resp, err := d.Do(t.Context(), app.Request{Method: "POST", Path: "/items/42", Query: map[string][]string{"q": {"a&b"}}, Body: json.RawMessage(`{"x":1}`),
		SessionID: "s1", ClientIP: "2001:db8::1", UserAgent: "test"})
	require.NoError(t, err)
	require.Equal(t, 200, resp.Status)
	var got map[string]string
	require.NoError(t, json.Unmarshal(resp.Body, &got))
	require.Equal(t, map[string]string{"session": "s1", "ip": "2001:db8::1", "agent": "test", "body": `{"x":1}`, "id": "42", "q": "a&b"}, got)

	// 从另一个请求的处理过程中发起时，不能受外层路由影响。
	outer := chi.NewRouter()
	outer.Post("/api/v1/confirm/{id}", func(_ http.ResponseWriter, r *http.Request) {
		resp, err = d.Do(r.Context(), app.Request{Method: "POST", Path: "/items/7", SessionID: "s2"})
	})
	outer.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("POST", "/api/v1/confirm/9", nil))
	require.NoError(t, err)
	require.Equal(t, 200, resp.Status)
	require.NoError(t, json.Unmarshal(resp.Body, &got))
	require.Equal(t, "7", got["id"])

	_, err = d.Do(t.Context(), app.Request{Method: "GET", Path: "/away"})
	require.Error(t, err)
	resp, err = d.Do(t.Context(), app.Request{Method: "GET", Path: "/missing"})
	require.NoError(t, err)
	require.Equal(t, 404, resp.Status)
}
