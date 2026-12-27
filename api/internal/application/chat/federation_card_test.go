package chat

import (
	"testing"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/stretchr/testify/require"
)

func TestCheckFederationCardAnswer(t *testing.T) {
	now := time.Now()
	card := v1.CardState{CardContent: v1.CardContent{Version: v1.CardVersion, ExpiresAt: now.Add(time.Hour), Answerers: v1.CardAnswerers{Users: []string{"a@site-a.example"}, SiteAdmin: "site-a.example"}}}
	forbidden := FederationError{Status: 403, Code: v1.ErrorCodeForbidden}
	conflict := FederationError{Status: 409, Code: v1.ErrorCodeConflict}

	require.NoError(t, CheckFederationCardAnswer(card, "a@site-a.example", "site-a.example", false, now))
	require.NoError(t, CheckFederationCardAnswer(card, "b@site-a.example", "site-a.example", true, now))
	require.Equal(t, forbidden, CheckFederationCardAnswer(card, "b@site-a.example", "site-a.example", false, now))
	require.Equal(t, forbidden, CheckFederationCardAnswer(card, "b@site-b.example", "site-b.example", true, now), "只有持有方的站长算数")
	require.Equal(t, conflict, CheckFederationCardAnswer(card, "a@site-a.example", "site-a.example", false, now.Add(time.Hour)), "过期")

	answered := card
	answered.Result = &v1.CardResult{Status: v1.CardAnswering}
	require.Equal(t, conflict, CheckFederationCardAnswer(answered, "a@site-a.example", "site-a.example", false, now))
	newer := card
	newer.Version++
	require.Equal(t, conflict, CheckFederationCardAnswer(newer, "a@site-a.example", "site-a.example", false, now), "看不懂的卡片不能答复")
}

func TestFederationCardAddressesIncludeContinueAsker(t *testing.T) {
	card := FederationCard{Bot: "bot@a.example", Content: v1.CardState{
		CardContent: v1.CardContent{Continue: &v1.CardContinue{AskedBy: "guest@b.example"}},
		Result:      &v1.CardResult{AnsweredBy: "owner@a.example"},
	}}
	require.Equal(t, []string{"bot@a.example", "guest@b.example", "owner@a.example"}, card.Addresses())
}
