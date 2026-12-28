package mofubot

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"

	app "violet-api/internal/application/mofubot"
	"violet-api/internal/domain/shared"
	gormrepo "violet-api/internal/infrastructure/persistence/gorm"
)

func TestChatBotPausesPersistAndIsolateScopes(t *testing.T) {
	path := filepath.Join(t.TempDir(), "pauses.db")
	open := func() *gorm.DB {
		t.Helper()
		db, err := gorm.Open(sqlite.Open(path), &gorm.Config{})
		require.NoError(t, err)
		sqlDB, err := db.DB()
		require.NoError(t, err)
		t.Cleanup(func() { require.NoError(t, sqlDB.Close()) })
		return db
	}
	db := open()
	schema, err := os.ReadFile("../../../migrations/210_create_chat_bot_pauses.up.sql")
	require.NoError(t, err)
	require.NoError(t, db.Exec(string(schema)).Error)
	p := gormrepo.NewChatBotPauses(db)
	ctx := t.Context()
	bot, otherBot, room, otherRoom := shared.NewID(), shared.NewID(), shared.NewID(), shared.NewID()
	const peer, otherPeer = "one.example", "two.example"
	for range 2 {
		require.NoError(t, p.SetPaused(ctx, bot, peer, shared.ID{}, []string{"member.mute", "room.update"}, true))
		require.NoError(t, p.SetPaused(ctx, bot, peer, room, []string{"member.mute", "member.kick"}, true))
	}
	require.NoError(t, p.SetPaused(ctx, otherBot, peer, room, []string{"message.redact"}, true))
	require.NoError(t, p.SetPaused(ctx, bot, otherPeer, room, []string{"message.redact"}, true))
	p = gormrepo.NewChatBotPauses(open())
	pauses, err := p.Pauses(ctx, bot, peer, room)
	require.NoError(t, err)
	require.Equal(t, map[string]app.GrantPause{
		"member.mute": {Site: true, Room: true}, "room.update": {Site: true}, "member.kick": {Room: true},
	}, pauses)
	require.NoError(t, p.SetPaused(ctx, bot, peer, room, []string{"member.mute", "room.update"}, false))
	pauses, err = p.Pauses(ctx, bot, peer, room)
	require.NoError(t, err)
	require.Equal(t, app.GrantPause{Site: true}, pauses["member.mute"])
	require.Equal(t, app.GrantPause{Room: true}, pauses["member.kick"])
	require.NoError(t, p.SetPaused(ctx, bot, peer, shared.ID{}, []string{"member.mute", "member.kick"}, false))
	pauses, err = p.Pauses(ctx, bot, peer, otherRoom)
	require.NoError(t, err)
	require.Equal(t, map[string]app.GrantPause{"room.update": {Site: true}}, pauses)
	pauses, err = p.Pauses(ctx, bot, peer, room)
	require.NoError(t, err)
	require.Equal(t, map[string]app.GrantPause{"room.update": {Site: true}, "member.kick": {Room: true}}, pauses)
}
