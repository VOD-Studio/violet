package mofubot

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestLinks(t *testing.T) {
	s := NewService(Config{}, &fakeBot{}, nil, nil, nil)
	list, err := s.LinkChannels(t.Context(), "42")
	require.NoError(t, err)
	require.Equal(t, []LinkChannel{}, list, "尚未连接时没有可以绑定的平台")
	s.siteID = "site_1"
	list, err = s.LinkChannels(t.Context(), "42")
	require.NoError(t, err)
	require.Len(t, list, 1)

	for want, user := range map[string]User{
		"pf_1 ahe":     {ID: "42", Name: "ahe"},
		"pf_1 阿禾（ahe）": {ID: "42", Name: "ahe", DisplayName: "阿禾"},
	} {
		started, err := s.StartLink(t.Context(), user, "pf_1")
		require.NoError(t, err)
		require.Equal(t, want, started.Text, "显示名可以和别人相同，要能认出是谁")
	}
}
