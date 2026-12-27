package mofubot

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	"violet-api/internal/domain/shared"
)

func TestPeersRoomGrantScope(t *testing.T) {
	room, other, bot := shared.NewID(), shared.NewID(), shared.NewID()
	router := http.NewServeMux()
	path := "/local/v1/bots/" + bot.String() + "/peer-grants"
	router.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "local_room_id="+room.String(), r.URL.RawQuery)
		_, _ = io.WriteString(w, `{"granted":[{"name":"message.redact","expires_at":"2027-01-02T03:04:05Z"}],"request":{"status":"pending","functions":["member.kick"]}}`)
	})
	router.HandleFunc("DELETE "+path, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.RawQuery {
		case "local_room_id=" + room.String():
			_, _ = io.WriteString(w, `{"request":{"status":"withdrawn"}}`)
		case "local_room_id=" + other.String():
			w.WriteHeader(http.StatusForbidden)
			_, _ = io.WriteString(w, `{"error":{"code":"SENDER_NOT_MEMBER","message":"private peer details"}}`)
		default:
			http.Error(w, "withdrawal must target the selected room", http.StatusBadRequest)
		}
	})
	sidecar := httptest.NewServer(router)
	t.Cleanup(sidecar.Close)
	peers := NewPeers(nil, sidecar.URL, "test-sidecar-token", "local.example")

	grants, err := peers.Grants(t.Context(), room, bot)
	require.NoError(t, err)
	require.Len(t, grants.Granted, 1)
	require.NotNil(t, grants.Granted[0].ExpiresAt)
	assert.Equal(t, time.Date(2027, time.January, 2, 3, 4, 5, 0, time.UTC), *grants.Granted[0].ExpiresAt)
	require.NotNil(t, grants.Request)
	assert.Equal(t, []string{"member.kick"}, grants.Request.Functions)
	require.NoError(t, peers.WithdrawRoomGrants(t.Context(), room, bot))

	err = peers.WithdrawRoomGrants(t.Context(), other, bot)
	require.Error(t, err)
	status, detail := appchat.FederationStatus(err)
	assert.Equal(t, http.StatusForbidden, status)
	assert.EqualValues(t, "SENDER_NOT_MEMBER", detail.Code)
	assert.NotContains(t, err.Error(), "private peer details")
}
