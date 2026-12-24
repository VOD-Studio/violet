// 示例插件：掷骰子、抽签和备忘。
//
// 打包方式见 README.md。
package main

import (
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/VOD-Studio/mofubot/sdk/plugin"
)

const maxNotes = 100

var (
	removal = regexp.MustCompile(`^(?:del|删)\s*(\d{1,4})$`)
	rolls   = regexp.MustCompile(`^(?i)(\d{0,3})d(\d{1,6})(?:\s*([+-])\s*(\d{1,6}))?$`)
)

type toolbox struct {
	sides    int
	fortunes []string
	zone     *time.Location
	file     string

	mu    sync.Mutex
	notes map[string][]string // 键为说话的人，不同用户的备忘互相不可见
}

func (b *toolbox) init(_ context.Context, _ *plugin.Host, p plugin.InitializeParams) error {
	sides, _ := p.Config["sides"].(float64)
	b.sides = max(int(sides), 2)
	fortunes, _ := p.Config["fortunes"].(string)
	b.fortunes = strings.FieldsFunc(fortunes, func(r rune) bool { return r == '，' || r == ',' })
	if len(b.fortunes) == 0 {
		return errors.New("请至少填写一条签文")
	}
	hours, _ := p.Config["zone"].(float64)
	b.zone = time.FixedZone("", int(hours*3600))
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
	in := struct{ Count, Sides, Bonus int }{1, b.sides, 0}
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
	text := "点数 " + strings.Join(points, "、")
	if in.Bonus != 0 {
		text += fmt.Sprintf("，加值 %+d", in.Bonus)
	}
	return plugin.Result{Text: fmt.Sprintf("%s，合计 %d", text, total+in.Bonus)}, nil
}

func (b *toolbox) draw(_ context.Context, _ string, s plugin.Scope) (plugin.Result, error) {
	return plugin.Result{Text: "你今天抽到了：" + b.fortune(s, time.Now())}, nil
}

// fortune 让同一个人在同一天抽到的签不变，不用保存。不知道是谁时每次都随机。
func (b *toolbox) fortune(s plugin.Scope, now time.Time) string {
	if s.Speaker == "" {
		return b.fortunes[rand.IntN(len(b.fortunes))] // #nosec G404 -- 游戏用途
	}
	sum := sha256.Sum256([]byte(s.SiteID + "/" + s.Speaker + "/" + now.In(b.zone).Format(time.DateOnly)))
	return b.fortunes[binary.BigEndian.Uint64(sum[:])%uint64(len(b.fortunes))]
}

func (b *toolbox) addNote(_ context.Context, raw json.RawMessage, s plugin.Scope) (plugin.Result, error) {
	var in struct{ Text string }
	if err := json.Unmarshal(raw, &in); err != nil {
		return plugin.Result{}, err
	}
	return b.save(in.Text, s)
}

func (b *toolbox) save(text string, s plugin.Scope) (plugin.Result, error) {
	switch text = strings.TrimSpace(text); {
	case s.Speaker == "":
		return plugin.Result{}, errors.New("不知道是谁要记备忘")
	case text == "":
		return plugin.Result{}, errors.New("备忘内容不能为空")
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	key := s.SiteID + "/" + s.Speaker
	if len(b.notes[key]) >= maxNotes {
		return plugin.Result{}, fmt.Errorf("最多记 %d 条，先用“/memo del 序号”去掉几条", maxNotes)
	}
	b.notes[key] = append(b.notes[key], text)
	return plugin.Result{Text: "已记下"}, b.write()
}

// write 保存全部备忘，中途断电也不会留下半个文件。调用方持有 mu。
func (b *toolbox) write() error {
	data, err := json.Marshal(b.notes)
	if err != nil {
		return err
	}
	if err := os.WriteFile(b.file+".new", data, 0o600); err != nil {
		return err
	}
	return os.Rename(b.file+".new", b.file)
}

func (b *toolbox) listNotes(_ context.Context, _ json.RawMessage, s plugin.Scope) (plugin.Result, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	notes := b.notes[s.SiteID+"/"+s.Speaker]
	if len(notes) == 0 {
		return plugin.Result{Text: "还没有备忘"}, nil
	}
	lines := make([]string, len(notes))
	for i, v := range notes {
		lines[i] = fmt.Sprintf("%d. %s", i+1, v)
	}
	return plugin.Result{Text: strings.Join(lines, "\n")}, nil
}

// memo 是 /memo 命令：不带内容时列出，“del 序号”去掉一条，其余当作要记的内容。
func (b *toolbox) memo(ctx context.Context, args string, s plugin.Scope) (plugin.Result, error) {
	if args == "" {
		return b.listNotes(ctx, nil, s)
	}
	m := removal.FindStringSubmatch(args)
	if m == nil {
		return b.save(args, s)
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	key := s.SiteID + "/" + s.Speaker
	n, _ := strconv.Atoi(m[1])
	if n < 1 || n > len(b.notes[key]) {
		return plugin.Result{}, errors.New("没有这一条，发 /memo 看序号")
	}
	b.notes[key] = slices.Delete(b.notes[key], n-1, n)
	return plugin.Result{Text: "删掉了"}, b.write()
}

// dice 是 /dice 命令，写法与跑团习惯相同，例如 2d20+3。
func (b *toolbox) dice(ctx context.Context, args string, s plugin.Scope) (plugin.Result, error) {
	in := map[string]int{}
	if args != "" {
		m := rolls.FindStringSubmatch(args)
		if m == nil {
			return plugin.Result{}, errors.New("写成 2d6 或 1d20+3 这样，前面是个数，d 后面是面数")
		}
		in["count"], _ = strconv.Atoi(cmp.Or(m[1], "1"))
		in["sides"], _ = strconv.Atoi(m[2])
		in["bonus"], _ = strconv.Atoi(m[3] + m[4])
	}
	raw, err := json.Marshal(in)
	if err != nil {
		return plugin.Result{}, err
	}
	return b.roll(ctx, raw, s)
}

func main() {
	b := &toolbox{}
	(&plugin.Plugin{
		Init: b.init,
		Tools: []plugin.Tool{
			{ToolInfo: plugin.ToolInfo{Name: "roll", Title: "掷骰子", ReadOnly: true, Description: "掷出真正随机的骰子。需要随机数时也可以使用。",
				Parameters: json.RawMessage(`{"type":"object","properties":{"count":{"type":"integer","minimum":1,"maximum":20},"sides":{"type":"integer","minimum":2},"bonus":{"type":"integer","description":"加在合计上的数，可以是负数"}}}`)}, Run: b.roll},
			{ToolInfo: plugin.ToolInfo{Name: "list_notes", Title: "查看备忘", ReadOnly: true, Description: "列出对方以前记下的备忘。"}, Run: b.listNotes},
			{ToolInfo: plugin.ToolInfo{Name: "add_note", Title: "记下备忘", OwnData: true, Description: "替对方记下一条备忘，以后可以查看。能更新待办时用待办，不用这个。",
				Parameters: json.RawMessage(`{"type":"object","properties":{"text":{"type":"string","title":"内容"}},"required":["text"]}`)}, Run: b.addNote},
		},
		Commands: []plugin.Command{
			{CommandInfo: plugin.CommandInfo{Name: "draw", Aliases: []string{"抽签"}, Description: "抽今天的签"}, Run: b.draw},
			{CommandInfo: plugin.CommandInfo{Name: "dice", Aliases: []string{"骰子"}, Description: "掷骰子，后面可以写 2d20+3"}, Run: b.dice},
			{CommandInfo: plugin.CommandInfo{Name: "memo", Aliases: []string{"备忘"}, Description: "看自己的备忘，后面写内容就是记下来，写“del 1”去掉第一条"}, Run: b.memo},
		},
	}).Serve()
}
