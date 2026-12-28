package mofubot

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	appchat "violet-api/internal/application/chat"
	app "violet-api/internal/application/mofubot"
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

func TestPeersExtendedGrantsAndCallsUseSidecarProtocol(t *testing.T) {
	room, bot, operator := shared.NewID(), shared.NewID(), shared.NewID()
	router := http.NewServeMux()
	path := "/local/v1/bots/" + bot.String() + "/peer-grants"
	router.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "peer=far.example", r.URL.RawQuery)
		_, _ = io.WriteString(w, `{"can_release":true,"functions":[{"name":"member.kick","title":"移出","category":"moderation","ask":"room_admin","scope":"room","revision":"rev-2","approval":true,"delegation":true}],"granted":[{"name":"member.kick","scope":"site","room_granted":true,"delegated":true}]}`)
	})
	router.HandleFunc("POST "+path+"/release", func(w http.ResponseWriter, r *http.Request) {
		var in map[string]json.RawMessage
		assert.NoError(t, json.NewDecoder(r.Body).Decode(&in))
		_, site := in["peer"]
		_, sharedRoom := in["local_room_id"]
		assert.NotEqual(t, site, sharedRoom, "只允许选全站或单群，不能同时送两个范围")
		if site {
			assert.Equal(t, `"far.example"`, string(in["peer"]))
		} else {
			assert.Equal(t, `"`+room.String()+`"`, string(in["local_room_id"]))
		}
		assert.JSONEq(t, `["member.kick"]`, string(in["functions"]))
		_, _ = io.WriteString(w, `{"can_release":true,"functions":[],"granted":[]}`)
	})
	router.HandleFunc("POST /local/v1/rooms/"+room.String()+"/bot-calls", func(w http.ResponseWriter, r *http.Request) {
		raw, err := io.ReadAll(r.Body)
		assert.NoError(t, err)
		assert.JSONEq(t, `{"actor_local_user_id":"`+bot.String()+`","function":"member.kick","message_id":"msg@far.example","revision":"rev-2","request_approval":true,"operator_local_user_id":"`+operator.String()+`","arguments":{"target":"guest@far.example"}}`, string(raw))
		_, _ = io.WriteString(w, `{"status":"pending","card_id":"pending-1","approver":"群主或对方站长"}`)
	})
	server := httptest.NewServer(router)
	t.Cleanup(server.Close)
	peers := NewPeers(nil, server.URL, "test-sidecar-token", "local.example")
	state, err := peers.SiteGrants(t.Context(), "far.example", bot)
	require.NoError(t, err)
	require.True(t, state.CanRelease)
	require.Len(t, state.Functions, 1)
	f := state.Functions[0]
	require.Equal(t, "member.kick", f.Name)
	require.Equal(t, "moderation", f.Category)
	require.Equal(t, "rev-2", f.Revision)
	require.True(t, f.Approval)
	require.True(t, f.Delegation)
	require.Equal(t, []app.PeerGranted{{Name: f.Name, Scope: "site", RoomGranted: true, Delegated: true}}, state.Granted)
	for _, scope := range []shared.ID{{}, room} {
		after, err := peers.ReleaseGrants(t.Context(), "far.example", scope, bot, []string{f.Name})
		require.NoError(t, err)
		require.NotNil(t, after.Functions)
		require.Empty(t, after.Granted)
	}
	got, err := peers.Call(t.Context(), room, bot, app.PeerCall{Function: f.Name, MessageID: "msg@far.example", Revision: f.Revision,
		RequestApproval: true, OperatorLocalUserID: operator.String(), Arguments: json.RawMessage(`{"target":"guest@far.example"}`)})
	require.NoError(t, err)
	require.Equal(t, "pending-1", got.CardID)
	require.Equal(t, "群主或对方站长", got.Approver)
}
