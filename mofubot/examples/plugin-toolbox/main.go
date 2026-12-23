// 示例插件：掷骰子、抽签和备忘。
//
// 打包方式见 README.md。
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/VOD-Studio/mofubot/sdk/plugin"
)

type toolbox struct {
	sides    int
	fortunes []string
	file     string

	mu    sync.Mutex
	notes map[string][]string // 键为用户，不同用户的备忘互相不可见
}

func (b *toolbox) init(_ context.Context, _ *plugin.Host, p plugin.InitializeParams) error {
	sides, _ := p.Config["sides"].(float64)
	b.sides = max(int(sides), 2)
	fortunes, _ := p.Config["fortunes"].(string)
	b.fortunes = strings.FieldsFunc(fortunes, func(r rune) bool { return r == '，' || r == ',' })
	if len(b.fortunes) == 0 {
		return errors.New("请至少填写一条签文")
	}
	b.file, b.notes = filepath.Join(p.DataDir, "notes.json"), map[string][]string{}
	raw, err := os.ReadFile(b.file)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, &b.notes)
}

func (b *toolbox) roll(_ context.Context, raw json.RawMessage, _ plugin.Scope) (plugin.Result, error) {
	in := struct{ Count, Sides int }{1, b.sides}
	if err := json.Unmarshal(raw, &in); err != nil {
		return plugin.Result{}, err
	}
	if in.Count < 1 || in.Count > 20 || in.Sides < 2 {
		return plugin.Result{}, errors.New("骰子数量为 1-20，面数至少为 2")
	}
	points, total := make([]string, in.Count), 0
	for i := range points {
		n := rand.IntN(in.Sides) + 1 // #nosec G404 -- 游戏用途
		points[i], total = fmt.Sprint(n), total+n
	}
	return plugin.Result{Text: fmt.Sprintf("点数 %s，合计 %d", strings.Join(points, "、"), total)}, nil
}

func (b *toolbox) draw(context.Context, string, plugin.Scope) (plugin.Result, error) {
	return plugin.Result{Text: "你抽到了：" + b.fortunes[rand.IntN(len(b.fortunes))]}, nil // #nosec G404 -- 游戏用途
}

func (b *toolbox) addNote(_ context.Context, raw json.RawMessage, s plugin.Scope) (plugin.Result, error) {
	var in struct{ Text string }
	if err := json.Unmarshal(raw, &in); err != nil {
		return plugin.Result{}, err
	}
	if strings.TrimSpace(in.Text) == "" {
		return plugin.Result{}, errors.New("备忘内容不能为空")
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	key := s.SiteID + "/" + s.Owner
	b.notes[key] = append(b.notes[key], in.Text)
	data, err := json.Marshal(b.notes)
	if err != nil {
		return plugin.Result{}, err
	}
	return plugin.Result{Text: "已记下"}, os.WriteFile(b.file, data, 0o600)
}

func (b *toolbox) listNotes(_ context.Context, _ json.RawMessage, s plugin.Scope) (plugin.Result, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	notes := b.notes[s.SiteID+"/"+s.Owner]
	if len(notes) == 0 {
		return plugin.Result{Text: "还没有备忘"}, nil
	}
	return plugin.Result{Text: strings.Join(notes, "\n")}, nil
}

func main() {
	b := &toolbox{}
	(&plugin.Plugin{
		Init: b.init,
		Tools: []plugin.Tool{
			{ToolInfo: plugin.ToolInfo{Name: "roll", Title: "掷骰子", ReadOnly: true, Description: "掷出真正随机的骰子。需要随机数时也可以使用。",
				Parameters: json.RawMessage(`{"type":"object","properties":{"count":{"type":"integer","minimum":1,"maximum":20},"sides":{"type":"integer","minimum":2}}}`)}, Run: b.roll},
			{ToolInfo: plugin.ToolInfo{Name: "list_notes", Title: "查看备忘", ReadOnly: true, Description: "列出对方以前记下的备忘。"}, Run: b.listNotes},
			{ToolInfo: plugin.ToolInfo{Name: "add_note", Title: "记下备忘", Description: "替对方记下一条备忘，以后可以查看。",
				Parameters: json.RawMessage(`{"type":"object","properties":{"text":{"type":"string","title":"内容"}},"required":["text"]}`)}, Run: b.addNote},
		},
		Commands: []plugin.Command{{CommandInfo: plugin.CommandInfo{Name: "抽签", Description: "抽一支今天的签"}, Run: b.draw}},
	}).Serve()
}
