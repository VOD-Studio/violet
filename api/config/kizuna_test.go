package config

import (
	"strings"
	"testing"

	"github.com/spf13/viper"
	"github.com/stretchr/testify/require"
)

func TestKizunaBotFunctionsConfigOverrides(t *testing.T) {
	v := viper.New()
	v.AutomaticEnv()
	setKizunaBotFunctionsDefaults(v)
	v.SetConfigType("yaml")
	require.NoError(t, v.ReadConfig(strings.NewReader(`kizuna_bot_builtins: [member.kick, member.mute]
kizuna_bot_approval: [member.mute]
kizuna_bot_delegation: []
`)))

	t.Setenv("KIZUNA_BOT_BUILTINS", "[]")
	t.Setenv("KIZUNA_BOT_APPROVAL", "message.redact, member.kick")
	t.Setenv("KIZUNA_BOT_DELEGATION", "")
	t.Setenv("KIZUNA_BOT_ROOM_NOTIFICATIONS", "false")
	cfg := loadKizunaBotFunctions(v)
	require.Empty(t, cfg.Builtins, "explicit environment opt-out must not restore YAML or code defaults")
	require.Equal(t, []string{"message.redact", "member.kick"}, cfg.Approval)
	require.Empty(t, cfg.Delegation, "YAML empty list overrides the nonempty application default")
	require.False(t, cfg.RoomNotifications)
	require.NoError(t, cfg.validate())

	t.Setenv("KIZUNA_BOT_DELEGATION", "violet.room_notifications")
	require.ErrorContains(t, loadKizunaBotFunctions(v).validate(), "KIZUNA_BOT_DELEGATION")
	t.Setenv("KIZUNA_BOT_DELEGATION", "[]")
	t.Setenv("KIZUNA_BOT_BUILTINS", "member.invite")
	t.Setenv("KIZUNA_BOT_AUTOMATION", "member.mute,member.invite")
	require.NoError(t, loadKizunaBotFunctions(v).validate())
	t.Setenv("KIZUNA_BOT_AUTOMATION", "member.kick")
	require.ErrorContains(t, loadKizunaBotFunctions(v).validate(), "KIZUNA_BOT_AUTOMATION")
	t.Setenv("KIZUNA_BOT_AUTOMATION", "[]")
	t.Setenv("KIZUNA_BOT_BUILTINS", "room.pins")
	require.ErrorContains(t, loadKizunaBotFunctions(v).validate(), "room.pins")
}
