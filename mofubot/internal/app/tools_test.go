package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/connect"
)

// serveMCP 接入一个有很多工具的 MCP 服务，tool0 返回很长的内容，tool1 会修改数据。
func (h *harness) serveMCP(ran func(name string)) {
	h.t.Helper()
	server := mcp.NewServer(&mcp.Implementation{Name: "many"}, nil)
	for i := range 20 {
		name := fmt.Sprintf("tool%d", i)
		tool := &mcp.Tool{Name: name, Title: "用途" + strings.Repeat("甲", i), Annotations: &mcp.ToolAnnotations{ReadOnlyHint: i != 1}, InputSchema: json.RawMessage(`{"type":"object"}`)}
		if i == 0 {
			tool.Title = "查询天气"
		}
		if i == 1 {
			tool.Title = "删除日程"
		}
		server.AddTool(tool, func(context.Context, *mcp.CallToolRequest) (*mcp.CallToolResult, error) {
			ran(name)
			text := "完成"
			if i == 0 {
				text = strings.Repeat("晴", 20_000) + "台风预警"
			}
			return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: text}}}, nil
		})
	}
	listener := httptest.NewServer(mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, nil))
	h.t.Cleanup(func() {
		// 客户端一直开着接收通知的连接，先断开它才能关闭服务。
		h.app.Connections.Close()
		listener.Close()
	})
	config := h.app.Connections.Settings()
	config.Servers = []connect.Server{{ID: "many", Name: "日常", Enabled: true, Audience: assistant.Audience{Access: assistant.AccessAll}, URL: listener.URL}}
	if _, err := h.app.Connections.Save(h.t.Context(), config); err != nil {
		h.t.Fatal(err)
	}
	h.eventually("连接 MCP 服务", func() bool { return len(h.app.Connections.Status()) == 1 && h.app.Connections.Status()[0].Connected })
}

func TestManyToolsAndLongResults(t *testing.T) {
	h := newHarness(t)
	ran := map[string]int{}
	h.serveMCP(func(name string) { ran[name]++ })
	alice := h.user("alice")
	h.model.script(
		reply{tools: []toolUse{{"mofu_find_functions", `{"query":"天气"}`}}},
		reply{tools: []toolUse{{"mofu_call_function", `{"name":"many__tool0","arguments":{}}`}}},
		reply{tools: []toolUse{{"mofu_read_result", `{"id":1,"find":"台风"}`}}},
		reply{text: "有台风预警。"},
	)
	list := alice.say("", "今天天气怎么样", nil)
	if got := last(t, list, assistant.EventStep).Step.Title; got != "日常：查询天气" {
		t.Errorf("应显示真正的工具名称：%s", got)
	}
	h.model.mu.Lock()
	seen := make([]string, 0, len(h.model.requests))
	for _, r := range h.model.requests {
		raw, _ := json.Marshal(r)
		seen = append(seen, string(raw))
	}
	h.model.mu.Unlock()
	if strings.Contains(seen[0], "many__tool3") || !strings.Contains(seen[0], "日常 20 项") {
		t.Error("工具太多时不应全部列出，只说明分组")
	}
	if !strings.Contains(seen[1], "many__tool0") {
		t.Error("应能按用途找到工具")
	}
	if strings.Contains(seen[2], "台风") || !strings.Contains(seen[2], "全文 20004 字") {
		t.Error("过长的结果应先给开头")
	}
	if !strings.Contains(seen[3], "台风预警") {
		t.Error("应能在长结果里查找")
	}

	// 查找出来的工具与直接列出的一样，要用户同意才执行。
	h.model.script(reply{tools: []toolUse{{"mofu_call_function", `{"name":"many__tool1"}`}}}, reply{text: "好"})
	asked := ""
	alice.say("", "删掉日程", func(e assistant.Event) bool {
		if e.Type == assistant.EventConfirm {
			asked = e.Confirmation.Title
			alice.request("POST", "/confirmations/"+e.Confirmation.ID, map[string]bool{"approve": false})
		}
		return true
	})
	if asked != "日常：删除日程" || ran["tool1"] != 0 {
		t.Errorf("没有同意的操作不应执行：%q %v", asked, ran)
	}
}

func TestSubtasks(t *testing.T) {
	h := newHarness(t)
	h.model.background = map[string]string{"替助手查资料": "虎尾兰最耐旱。"}
	h.model.script(reply{tools: []toolUse{{"mofu_subtasks", `{"tasks":["哪种植物耐旱","哪种植物耐阴"]}`}}}, reply{text: "虎尾兰。"})
	h.user("alice").say("", "比较一下", nil)
	if seen := h.model.lastMessages(); strings.Count(seen, "虎尾兰最耐旱") != 2 {
		t.Fatalf("应收到两份结论：%s", seen)
	}
	h.model.mu.Lock()
	defer h.model.mu.Unlock()
	if strings.Contains(h.model.seen["替助手查资料"], "比较一下") {
		t.Error("子任务不应看到原来的对话")
	}
}
