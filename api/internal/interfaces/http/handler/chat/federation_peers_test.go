package chat

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/require"
)

func TestFederationPeerControlsUseSidecarSecret(t *testing.T) {
	const secret = "test-adapter-secret"
	const domain = "peer.example"
	const endpoint = "http://[fd00::2]:8448"
	var saved, removed atomic.Bool
	sidecar := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+secret {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		switch r.Method + " " + r.URL.Path {
		case "POST /local/v1/peers":
			var peer federationPeer
			if err := json.NewDecoder(r.Body).Decode(&peer); err != nil || peer.Domain != domain || peer.Endpoint != endpoint || !peer.AllowInsecureHTTP {
				http.Error(w, "invalid peer", http.StatusBadRequest)
				return
			}
			saved.Store(true)
			_, _ = w.Write([]byte(`{"status":"ok"}`))
		case "GET /local/v1/peers":
			_, _ = w.Write([]byte(`{"items":[{"domain":"peer.example","endpoint":"http://[fd00::2]:8448","allow_insecure_http":true,"blocked":false}]}`))
		case "DELETE /local/v1/peers/peer.example":
			removed.Store(true)
			_, _ = w.Write([]byte(`{"status":"removed"}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer sidecar.Close()

	handler := NewHandler(nil)
	handler.WithFederation(nil, sidecar.URL, secret, "local.example")
	r := chi.NewRouter()
	r.Get("/peers", handler.FederationPeers)
	r.Post("/peers", handler.SaveFederationPeer)
	r.Delete("/peers/{domain}", handler.RemoveFederationPeer)

	request := func(method, path, body string) *httptest.ResponseRecorder {
		recorder := httptest.NewRecorder()
		r.ServeHTTP(recorder, httptest.NewRequest(method, path, strings.NewReader(body)))
		return recorder
	}
	result := request(http.MethodGet, "/peers", "")
	require.Equal(t, http.StatusOK, result.Code)
	require.Contains(t, result.Body.String(), endpoint)
	require.NotContains(t, result.Body.String(), secret)
	result = request(http.MethodPost, "/peers", `{"domain":"PEER.EXAMPLE","endpoint":"http://[fd00::2]:8448/","allow_insecure_http":true}`)
	require.Equal(t, http.StatusOK, result.Code)
	require.True(t, saved.Load())
	result = request(http.MethodDelete, "/peers/"+domain, "")
	require.Equal(t, http.StatusOK, result.Code)
	require.True(t, removed.Load())
}
