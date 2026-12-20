package tag

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestUsageFilterNormalize(t *testing.T) {
	assert.Equal(t, UsageFilter{Keyword: "go", Usage: UsageAll}, UsageFilter{Keyword: "  go "}.Normalize())
	assert.Equal(t, UsageAll, UsageFilter{Usage: "popular"}.Normalize().Usage)
	assert.Equal(t, UsageInUse, UsageFilter{Usage: UsageInUse}.Normalize().Usage)
	assert.Equal(t, UsageIdle, UsageFilter{Usage: UsageIdle}.Normalize().Usage)
}

func TestUsageInUseIgnoresTopicTweets(t *testing.T) {
	assert.False(t, Usage{TopicTweetCount: 9}.InUse())
	assert.True(t, Usage{NoteCount: 1}.InUse())
	assert.True(t, Usage{PostCount: 1}.InUse())
}
