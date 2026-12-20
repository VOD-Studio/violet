package tweet

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"violet-api/internal/domain/shared"
)

func TestHiddenTweetVisibility(t *testing.T) {
	author := shared.NewID()
	now := time.Now()
	tw := ReconstructTweet(shared.NewID(), author, "x", nil, nil, 0, 0, now, now)
	assert.True(t, tw.VisibleTo("", false))

	tw.WithModeration(&now, nil)
	assert.True(t, tw.IsHidden())
	assert.False(t, tw.VisibleTo("", false))
	assert.False(t, tw.VisibleTo(shared.NewID().String(), false))
	assert.True(t, tw.VisibleTo(author.String(), false))
	assert.True(t, tw.VisibleTo("", true))
}

func TestParseAdminTab(t *testing.T) {
	tab, ok := ParseAdminTab("")
	assert.True(t, ok)
	assert.Equal(t, TabAll, tab)
	for _, raw := range []string{"mine", "others", "hidden", "external"} {
		tab, ok := ParseAdminTab(raw)
		assert.True(t, ok)
		assert.Equal(t, AdminTab(raw), tab)
	}
	_, ok = ParseAdminTab("pinned")
	assert.False(t, ok)
}
