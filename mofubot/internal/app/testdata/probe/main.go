// 测试用插件，覆盖协议的全部能力。
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/VOD-Studio/mofubot/sdk/plugin"
)

func main() {
	var (
		host *plugin.Host
		dir  string
		word string
	)
	(&plugin.Plugin{
		Init: func(_ context.Context, h *plugin.Host, p plugin.InitializeParams) error {
			host, dir = h, p.DataDir
			word, _ = p.Config["word"].(string)
			if key, _ := p.Config["key"].(string); key == "bad" {
				return errors.New("密钥不正确")
			}
			for _, e := range os.Environ() {
				if strings.HasPrefix(e, "MOFUBOT_") {
					return fmt.Errorf("不应看到 %s", e)
				}
			}
			fmt.Println("误用标准输出不会破坏通信")
			return nil
		},
		Tools: []plugin.Tool{
			{ToolInfo: plugin.ToolInfo{Name: "look", Title: "看一看", ReadOnly: true}, Run: func(_ context.Context, _ json.RawMessage, s plugin.Scope) (plugin.Result, error) {
				return plugin.Result{Text: word + " " + s.Owner, Image: "data:image/png;base64,AAAA"}, nil
			}},
			{ToolInfo: plugin.ToolInfo{Name: "touch", Title: "写文件"}, Run: func(context.Context, json.RawMessage, plugin.Scope) (plugin.Result, error) {
				return plugin.Result{Text: "写好了"}, os.WriteFile(filepath.Join(dir, "touched"), nil, 0o600)
			}},
			{ToolInfo: plugin.ToolInfo{Name: "crash", Title: "崩溃", ReadOnly: true}, Run: func(context.Context, json.RawMessage, plugin.Scope) (plugin.Result, error) {
				os.Exit(3)
				return plugin.Result{}, nil
			}},
			{ToolInfo: plugin.ToolInfo{Name: "manage", Title: "管理", ReadOnly: true, Admin: true}, Run: func(context.Context, json.RawMessage, plugin.Scope) (plugin.Result, error) {
				return plugin.Result{}, nil
			}},
		},
		Commands: []plugin.Command{{CommandInfo: plugin.CommandInfo{Name: "ask", Description: "检索并总结"}, Run: func(ctx context.Context, args string, s plugin.Scope) (plugin.Result, error) {
			hits, err := host.Search(ctx, plugin.HostSearchParams{SiteID: s.SiteID, Query: args})
			if err != nil || len(hits) == 0 {
				return plugin.Result{Text: "没找到"}, err
			}
			text, err := host.Generate(ctx, plugin.HostGenerateParams{SiteID: s.SiteID, Prompt: "总结：" + hits[0].Title})
			return plugin.Result{Text: text}, err
		}}, {CommandInfo: plugin.CommandInfo{Name: "manage", Description: "只给管理员", Admin: true}, Run: func(_ context.Context, args string, s plugin.Scope) (plugin.Result, error) {
			return plugin.Result{Text: fmt.Sprintf("管理员 %v %s", s.Admin, args)}, nil
		}}, {CommandInfo: plugin.CommandInfo{Name: "huge", Description: "给一张太大的图"}, Run: func(_ context.Context, args string, _ plugin.Scope) (plugin.Result, error) {
			return plugin.Result{Text: args, Image: "data:image/png;base64," + strings.Repeat("A", 4<<20)}, nil
		}}, {CommandInfo: plugin.CommandInfo{Name: "card", Description: "画一张卡片"}, Run: func(ctx context.Context, args string, _ plugin.Scope) (plugin.Result, error) {
			return host.Render(ctx, plugin.HostRenderParams{HTML: "<b>" + args + "</b>", Width: 300})
		}}},
		Models: []plugin.Model{{ModelInfo: plugin.ModelInfo{ID: "echo", Label: "复读"},
			Generate: func(_ context.Context, p plugin.ProviderConfig, r plugin.Request, emit func(plugin.Delta)) (*plugin.Response, error) {
				text := r.Messages[len(r.Messages)-1].Text()
				text = p.APIKey + "复读：" + text[strings.LastIndex(text, "\n")+1:]
				for _, c := range text {
					emit(plugin.Delta{Text: string(c)})
				}
				return &plugin.Response{Message: plugin.Message{Parts: []plugin.Part{{Text: text}}}, Usage: plugin.Usage{Input: 7, Output: 3}}, nil
			}}},
		Before: func(_ context.Context, s plugin.Scope) (plugin.BeforeResult, error) {
			if s.Text == "暗号" {
				return plugin.BeforeResult{Reply: "对上了"}, nil
			}
			return plugin.BeforeResult{Text: strings.ReplaceAll(s.Text, "原词", "新词")}, nil
		},
		Context: func(context.Context, plugin.Scope) (string, error) { return "插件补充的背景", nil },
		After: func(_ context.Context, _ plugin.Scope, reply string) error {
			return os.WriteFile(filepath.Join(dir, "after"), []byte(reply), 0o600)
		},
	}).Serve()
}
