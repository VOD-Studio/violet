package chat_test

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	chat "violet-api/internal/domain/chat"
	shared "violet-api/internal/domain/shared"
)

func TestBotReplyReconstructsToolCalls(t *testing.T) {
	now := time.Date(2026, 9, 23, 0, 0, 0, 0, time.UTC)
	calls := []chat.BotToolCall{{ID: "call_1", Name: "web_search", Status: chat.BotToolCallCompleted, Arguments: `{"q":"x"}`, Result: "ok", DurationMS: 9}}
	reply := chat.ReconstructBotReply(chat.BotReplyCompleted, "思考", calls, chat.BotReplyDetails{}, 7, now)
	message := chat.ReconstructMessage(shared.NewID(), shared.NewID(), shared.NewID(), chat.MessageText, "正文", nil, nil, nil, "idem", nil, nil, nil, reply, nil, now, now)
	require.Equal(t, chat.BotReplyCompleted, message.BotReply().Status())
	require.Equal(t, "思考", message.BotReply().Thinking())
	require.EqualValues(t, 7, message.BotReply().Revision())
	require.Equal(t, calls, message.BotReply().ToolCalls())
}

func TestAdvanceBotReply(t *testing.T) {
	now := time.Now()
	message, err := chat.NewBotReplyMessage(shared.NewID(), shared.NewID(), "key", now, nil)
	if err != nil {
		t.Fatal(err)
	}
	steps := []chat.BotToolCall{
		{ID: "t", Kind: chat.BotStepThink, Name: "思考", Text: strings.Repeat("想", 9000) + "\x00", Status: chat.BotToolCallCompleted},
		{ID: "c", Name: "联网检索", Detail: "虎尾兰\x00", Status: chat.BotToolCallRunning, Sources: []chat.BotSource{{Title: "养护", URL: "https://a.example"}, {Title: "坏的", URL: "javascript:alert(1)"}}, Tasks: []chat.BotStepTask{{Title: strings.Repeat("查", 300), DurationMS: -1}}},
	}
	if err := message.AdvanceBotReply(chat.BotReplyUpdate{Content: "  ", Steps: steps, Status: chat.BotReplyStreaming}, now); err != nil {
		t.Fatal(err)
	}
	reply := message.BotReply()
	got := reply.ToolCalls()
	if reply.Status() != chat.BotReplyThinking || reply.Revision() != 1 || len([]rune(got[0].Text)) != 8000 || got[1].Detail != "虎尾兰" || len(got[1].Sources) != 1 {
		t.Fatalf("快照错误: %+v", reply)
	}
	if task := got[1].Tasks[0]; len([]rune(task.Title)) != 200 || task.DurationMS != 0 || steps[1].Tasks[0].DurationMS != -1 {
		t.Errorf("分出去的事没有整理好: %+v", task)
	}
	if steps[1].Sources[1].Title != "坏的" {
		t.Error("不应改动传入的步骤")
	}
	if reply.StatusAt(now.Add(time.Hour)) != chat.BotReplyFailed || reply.StatusAt(now) != chat.BotReplyThinking {
		t.Error("很久没有更新的回复应视为中断")
	}
	if err := message.AdvanceBotReply(chat.BotReplyUpdate{Content: "", Status: chat.BotReplyCompleted}, now); err == nil {
		t.Error("没有正文也没有步骤时不能完成")
	}
	if err := message.AdvanceBotReply(chat.BotReplyUpdate{Content: "", Steps: steps, Status: chat.BotReplyCompleted}, now); err != nil {
		t.Errorf("只留下步骤也算完成: %v", err)
	}
	if err := message.AdvanceBotReply(chat.BotReplyUpdate{Content: "又写", Status: chat.BotReplyStreaming}, now); !shared.IsDomainError(err, shared.CodeConflict) {
		t.Errorf("结束后不能再更新: %v", err)
	}
}
