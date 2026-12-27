package mofubot

import (
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"

	app "violet-api/internal/application/mofubot"
	domain "violet-api/internal/domain/mofubot"
)

func TestPeerCardDoesNotExtendActionDeadline(t *testing.T) {
	mr := miniredis.RunT(t)
	now := time.Now().UTC().Truncate(time.Millisecond)
	mr.SetTime(now)
	store := NewStore(redis.NewClient(&redis.Options{Addr: mr.Addr()}))
	ctx := t.Context()
	action := app.PeerAction{
		Asker: app.Asker{RoomID: "room", MessageID: "message"}, Deadline: now.Add(10 * time.Minute),
		Input: app.PeerCall{Function: "member.kick", Arguments: []byte(`{"target":"alice@example"}`)},
	}
	for _, id := range []string{"fast", "late"} {
		require.NoError(t, store.SavePeerAction(ctx, id, "call-"+id, 14*24*time.Hour, action))
	}
	got, err := store.ClaimPeerAction(ctx, "fast")
	require.NoError(t, err)
	require.Equal(t, &action, got)
	got, err = store.ClaimPeerAction(ctx, "fast")
	require.NoError(t, err)
	require.Nil(t, got)
	mr.FastForward(11 * time.Minute)
	got, err = store.ClaimPeerAction(ctx, "late")
	require.NoError(t, err)
	require.Nil(t, got)
	id, err := store.ClaimPeerCard(ctx, "late")
	require.NoError(t, err)
	require.Equal(t, "call-late", id)
	id, err = store.ClaimPeerCard(ctx, "late")
	require.NoError(t, err)
	require.Empty(t, id)
}

func TestUserGrantsSkipExpiredAndDeleted(t *testing.T) {
	mr := miniredis.RunT(t)
	store := NewStore(redis.NewClient(&redis.Options{Addr: mr.Addr()}))
	ctx := t.Context()
	require.NoError(t, store.SaveGrant(ctx, domain.Grant{ID: "old", UserID: "u1", SessionID: "s1"}, time.Minute))
	mr.FastForward(50 * time.Second)
	require.NoError(t, store.SaveGrant(ctx, domain.Grant{ID: "a", UserID: "u1", SessionID: "s1"}, time.Minute))
	require.NoError(t, store.SaveGrant(ctx, domain.Grant{ID: "b", UserID: "u1", SessionID: "s2"}, time.Minute))
	require.NoError(t, store.SaveGrant(ctx, domain.Grant{ID: "c", UserID: "u2", SessionID: "s3"}, time.Minute))
	mr.FastForward(20 * time.Second)

	ids := func() (out []string) {
		grants, err := store.UserGrants(ctx, "u1")
		require.NoError(t, err)
		for _, grant := range grants {
			out = append(out, grant.ID)
		}
		return out
	}
	require.ElementsMatch(t, []string{"a", "b"}, ids())
	require.NoError(t, store.DeleteGrants(ctx, "u1", []string{"a"}))
	require.Equal(t, []string{"b"}, ids())
	mr.FastForward(time.Minute)
	require.Empty(t, ids())
	require.Empty(t, mr.Keys(), "授权过期后不留下索引")
}
