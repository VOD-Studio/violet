package chat_test

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

func TestBotReplyDetails(t *testing.T) {
	now := time.Now()
	message, err := chat.NewBotReplyMessage(shared.NewID(), shared.NewID(), "key", now, nil)
	require.NoError(t, err)
	approval := &chat.BotApproval{ID: "a1", Title: "删掉旧备份", Command: strings.Repeat("x", 50000), ExpiresAt: now.Add(time.Minute)}
	details := chat.BotReplyDetails{
		Reference: "out_1", Tokens: -1, Approval: approval,
		Choices: []chat.BotChoice{{Title: " 周六 "}, {Title: " "}},
		Picks: &chat.BotPicks{Compare: []string{"人均", "几点开"}, Items: []chat.BotPick{
			{Kind: "place", Title: "小食堂", URL: "javascript:alert(1)", Values: []string{"22"}}, {Title: ""}, {Kind: "gadget", Title: "灯", Values: []string{"1", "2", "3"}},
		}},
	}
	steps := []chat.BotToolCall{{Name: "跑测试", Status: chat.BotToolCallRunning, Output: strings.Repeat("行", 50000), Omitted: -2,
		Plan: []chat.BotPlanItem{{Title: "先看代码"}}, Files: []chat.BotFileChange{{Path: "a.go", Added: 3, Removed: -1}}}}
	require.NoError(t, message.AdvanceBotReply(chat.BotReplyUpdate{Content: "哪天去？", Steps: steps, Status: chat.BotReplyStreaming, Details: details}, now))

	got := message.BotReply().Details()
	assert.Equal(t, "out_1", got.Reference)
	assert.Zero(t, got.Tokens)
	assert.Equal(t, []chat.BotChoice{{Title: "周六"}}, got.Choices)
	require.NotNil(t, got.Approval)
	assert.Less(t, len(got.Approval.Command), 50000)
	require.Len(t, got.Picks.Items, 2)
	assert.Empty(t, got.Picks.Items[0].URL)
	assert.Equal(t, []string{"22", ""}, got.Picks.Items[0].Values)
	assert.Equal(t, "thing", got.Picks.Items[1].Kind)
	assert.Equal(t, []string{"1", "2"}, got.Picks.Items[1].Values)
	step := message.BotReply().ToolCalls()[0]
	assert.Less(t, len([]rune(step.Output)), 50000)
	assert.Zero(t, step.Omitted)
	assert.Zero(t, step.Files[0].Removed)
	assert.Equal(t, "先看代码", step.Plan[0].Title)

	require.NoError(t, message.AdvanceBotReply(chat.BotReplyUpdate{Content: "好了", Status: chat.BotReplyCompleted, Details: details}, now))
	assert.Nil(t, message.BotReply().Details().Approval, "结束后没有可以决定的事")
}
