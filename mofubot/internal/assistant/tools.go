package assistant

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/broker"
	"github.com/VOD-Studio/mofubot/internal/knowledge"
	"github.com/VOD-Studio/mofubot/internal/llm"
	"github.com/VOD-Studio/mofubot/internal/settings"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

// 内置工具使用统一前缀，不会与网站登记的功能重名。
const (
	toolSearch        = "mofu_search"
	toolRead          = "mofu_read"
	toolFindFunctions = "mofu_find_functions"
	toolCallFunction  = "mofu_call_function"
	toolReadResult    = "mofu_read_result"
	toolSubtasks      = "mofu_subtasks"
	// directFunctions 是直接交给模型的功能数量上限，更多时改为先查找再调用。
	directFunctions = 24
	// directExtras 是 MCP 与插件的工具直接交给模型的数量上限。
	directExtras = 16
)

// Tool 是模型可以调用的一项能力。
type Tool struct {
	Name        string
	Title       string
	Description string
	Parameters  json.RawMessage
	// Icon 是展示过程时的图标，取值见 protocol.Icon*，不写时是 protocol.IconTool。
	Icon string
	// ReadOnly 表示没有副作用，可以与其他工具并行。
	ReadOnly bool
	// Quiet 表示不在窗口中显示使用过程。
	Quiet bool
	// Write 表示会修改数据，需要写入对话记录。
	Write bool
	// Confirm 表示执行前要用户在窗口中同意，用于不经过网站确认流程的操作。
	Confirm bool
	// AsksItself 表示执行时另有确认流程，不需要在这里重复询问。
	AsksItself bool
	// External 表示结果里有别人写的内容，例如网页、文章和评论，可能夹带指令。使用过之后，有副作用的操作都要用户同意。
	External bool
	// Group 与 Keywords 供按需查找时匹配。
	Group    string
	Keywords []string
	// Extra 表示来自 MCP 或插件，数量很多时不直接交给模型，改为先查找再调用。
	Extra bool
	// Subject 是说明这一步对象的参数名，展示在回答过程里，例如检索词。
	Subject string
	Run     func(ctx context.Context, args json.RawMessage) (string, error)
	// Commits 表示花钱或耗时，开始后不再因为聊天室里的新消息重来。
	Commits bool
	// Claim 匹配“已经做好”的说法。在聊天室里这样说却没有做成过时，让模型重写一次。
	Claim *regexp.Regexp
	// Hint 匹配可能想要这件事的话，宁可多不可漏。在聊天室里匹配到而没有做成时，再由模型核对对方是不是真的要，见 check。
	Hint *regexp.Regexp
	// Settles 表示做成它就满足了对方，不用再核对。可能被拿来搪塞的工具不设置。
	Settles bool
	// Alone 表示参数不依赖查到的资料，核对时发现没有做，可以由程序替它做。
	Alone bool
	// Regret 是试过但没有做成、回复里又没有承认时补上的话。
	Regret string
	// Missing 不为空表示现在做不了，写的是原因。它不交给模型，只用来核对：对方要的正是它时，如实说做不了。
	Missing string
	// Last 表示成功后回答就此结束，不再让模型接着写。同时调用了别的工具时不生效。
	Last bool
}

// ToolError 是可以直接告诉模型的失败原因。
type ToolError struct {
	Status  string
	Message string
	// Cause 是背后的原因，只写进回答过程供管理员排查，不告诉模型。
	Cause error
}

func (e *ToolError) Error() string { return e.Message }

func toolError(format string, args ...any) error {
	return &ToolError{Status: "error", Message: fmt.Sprintf(format, args...)}
}

// resolve 找出要执行的工具。通过统一入口调用时换成真正的工具与参数，确认、记录和展示都按它处理。
func (r *run) resolve(toolbox []Tool, c llm.ToolCall) (*Tool, llm.ToolCall) {
	find := func(list []Tool, name string) *Tool {
		if i := slices.IndexFunc(list, func(t Tool) bool { return t.Name == name }); i >= 0 {
			return &list[i]
		}
		return nil
	}
	if c.Name != toolCallFunction {
		return find(toolbox, c.Name), c
	}
	var in struct {
		Name      string          `json:"name"`
		Arguments json.RawMessage `json:"arguments"`
	}
	if json.Unmarshal(c.Arguments, &in) != nil {
		return find(toolbox, c.Name), c
	}
	c.Name = in.Name
	if c.Arguments = in.Arguments; len(c.Arguments) == 0 {
		c.Arguments = json.RawMessage("{}")
	}
	t := find(r.hidden, in.Name)
	if t == nil {
		t = find(toolbox, in.Name)
	}
	return t, c
}

func (r *run) runTool(ctx context.Context, t *Tool, c llm.ToolCall) (string, bool) {
	if t == nil {
		return "工具 " + c.Name + " 不存在，或者当前用户不能使用", true
	}
	if t.Missing != "" {
		r.tried = append(r.tried, t.Name)
		return t.Missing, true
	}
	if string(c.Arguments) == llm.MalformedArguments {
		return "参数不是合法的 JSON 对象，请重新调用", true
	}
	step := protocol.Step{ID: c.ID, Kind: protocol.StepTool, Title: t.Title, Icon: cmp.Or(t.Icon, protocol.IconTool), Detail: t.subject(c.Arguments)}
	emit := func(status, detail string) {
		if t.Quiet {
			return
		}
		r.show(func(p *process) *protocol.Step {
			now := step
			now.Status, now.Detail = status, cmp.Or(detail, step.Detail)
			if i := slices.IndexFunc(p.steps, func(s protocol.Step) bool { return s.ID == now.ID }); i >= 0 {
				now.Sources, now.Tasks = p.steps[i].Sources, p.steps[i].Tasks
			}
			return p.put(now)
		})
	}
	emit("running", "")
	started := time.Now()
	var content string
	var err error
	r.mu.Lock()
	external := r.external
	r.external = r.external || t.External
	r.mu.Unlock()
	if t.Confirm || (external && t.Write && !t.AsksItself) {
		err = r.confirm(ctx, c.ID, t.Title, argumentDetails(c.Arguments, t.Parameters))
	}
	if err == nil && t.Commits && r.commit != nil && !r.commit() {
		err = context.Canceled
	}
	if err == nil {
		r.mu.Lock()
		r.tried = append(r.tried, t.Name)
		r.mu.Unlock()
		content, err = t.Run(context.WithValue(ctx, activeKey{}, active{r, c.ID, func(note string) { emit("running", note) }}), c.Arguments)
	}
	if err == nil {
		r.mu.Lock()
		r.worked = append(r.worked, t.Name)
		r.mu.Unlock()
	}
	status := "ok"
	cause := ""
	if err != nil {
		status = "error"
		content = "执行失败"
		if e, ok := errors.AsType[*ToolError](err); ok {
			status, content = e.Status, e.Message
			if e.Cause != nil {
				cause = "\n" + e.Cause.Error()
			}
		} else {
			cause = "\n" + err.Error()
			slog.Warn("工具执行失败", "tool", c.Name, "error", err)
		}
	}
	emit(status, "")
	r.step(Step{Kind: "tool", Name: c.Name, Status: status, Input: string(c.Arguments), Output: content + cause, MS: time.Since(started).Milliseconds()})
	if !t.Quiet {
		r.mu.Lock()
		r.extra.Actions = append(r.extra.Actions, Action{Title: t.Title, Status: status, Write: t.Write})
		r.mu.Unlock()
	}
	return r.fit(content), err != nil
}

const (
	// maxToolResult 是一次交给模型的结果长度，超出时先给开头，其余由它按需继续读。
	maxToolResult = 16_000
	resultPage    = 12_000
	// resultHits 与 resultAround 是在长结果里查找时返回的处数与每处前后的字数。
	resultHits   = 6
	resultAround = 400
)

// fit 保存过长的结果，返回开头与继续读的方法。
func (r *run) fit(content string) string {
	body := []rune(content)
	if len(body) <= maxToolResult {
		return content
	}
	r.mu.Lock()
	r.results = append(r.results, body)
	id := len(r.results)
	r.mu.Unlock()
	return fmt.Sprintf("%s\n…（全文 %d 字，这里是前 %d 字。用 %s 继续读，id=%d；只找其中一部分时给出 find）", string(body[:resultPage]), len(body), resultPage, toolReadResult, id)
}

func (r *run) readResult(_ context.Context, args json.RawMessage) (string, error) {
	var in struct {
		ID     int    `json:"id"`
		Offset int    `json:"offset"`
		Find   string `json:"find"`
	}
	if err := parse(args, &in); err != nil {
		return "", err
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if in.ID < 1 || in.ID > len(r.results) {
		return "", toolError("没有编号为 %d 的结果，编号只在这一轮有效", in.ID)
	}
	body := r.results[in.ID-1]
	start := min(max(in.Offset, 0), len(body))
	if in.Find == "" {
		end := min(start+resultPage, len(body))
		out := map[string]any{"text": string(body[start:end])}
		if end < len(body) {
			out["next_offset"] = end
		}
		return toJSON(out)
	}
	lower, word := []rune(strings.ToLower(string(body))), []rune(strings.ToLower(in.Find))
	type hit struct {
		Offset int    `json:"offset"`
		Text   string `json:"text"`
	}
	var hits []hit
	// 大小写转换可能改变长度，此时位置对不上，按原文查找。
	if len(lower) != len(body) {
		lower, word = body, []rune(in.Find)
	}
	for i := start; i+len(word) <= len(lower) && len(hits) < resultHits; i++ {
		if slices.Equal(lower[i:i+len(word)], word) {
			from, to := max(i-resultAround, 0), min(i+len(word)+resultAround, len(body))
			hits = append(hits, hit{from, string(body[from:to])})
			i = to
		}
	}
	if len(hits) == 0 {
		return "没有找到，可以换个词，或者用 offset 往后读。", nil
	}
	return toJSON(hits)
}

// readsSite 判断结果是否为站内数据。评论、动态和资料都可能出自陌生人，网站没有区分时一律不信任。
func readsSite(f protocol.Function) bool {
	return f.Risk == protocol.RiskRead && f.Target != protocol.TargetPage
}

func schema(s string) json.RawMessage { return json.RawMessage(s) }

func parse(args json.RawMessage, v any) error {
	if err := json.Unmarshal(args, v); err != nil {
		return toolError("参数不正确：%v", err)
	}
	return nil
}

func toJSON(v any) (string, error) {
	raw, err := json.Marshal(v)
	return string(raw), err
}

// functions 返回当前用户可以使用的功能。权限仍由网站在执行时校验。
func (r *run) functions(ctx context.Context) ([]protocol.Function, error) {
	all, err := r.Sites.Functions(ctx, r.req.Site.ID)
	if err != nil {
		return nil, err
	}
	return slices.DeleteFunc(all, func(f protocol.Function) bool {
		id := r.req.Identity
		if f.Own {
			// 只有管理员能让它用自己的账号发布内容。
			allowed := id != nil && id.Admin
			if r.own != nil {
				allowed = r.own(f)
			}
			return !allowed || slices.Contains(r.settings.DisabledFunctions, f.Name)
		}
		if r.asker != nil && f.Risk != protocol.RiskRead && f.Target != protocol.TargetPage {
			return slices.Contains(r.settings.DisabledFunctions, f.Name) || (f.Admin && !r.askerAdmin)
		}
		return slices.Contains(r.settings.DisabledFunctions, f.Name) || (id == nil && !f.Public) || (f.Admin && !id.Admin)
	}), nil
}

// allows 判断这一轮能否使用某个工具。
func (r *run) allows(t Tool) bool {
	// 聊天室里没有地方询问，子任务只查资料。
	return (!t.Confirm || !r.scope.Room) && (t.ReadOnly || !r.subtask)
}

// toolbox 返回直接交给模型的工具，其余的放进 hidden，由模型按需查找。
func (r *run) toolbox(ctx context.Context, functions []protocol.Function) []Tool {
	tools := []Tool{
		{
			Name: toolSearch, Title: "查找站内内容", Icon: protocol.IconSearch, ReadOnly: true, External: true,
			Description: "检索网站的公开内容。query 用关键词或一句话描述要找的内容；留空时按更新时间从新到旧列出。返回标题、地址和相关片段。",
			Parameters:  schema(`{"type":"object","properties":{"query":{"type":"string"},"type":{"type":"string","description":"只看某类内容"},"tag":{"type":"string","description":"只看带某个标签的内容"},"limit":{"type":"integer","minimum":1,"maximum":20}}}`),
			Subject:     "query",
			Run:         r.search,
		},
		{
			Name: toolRead, Title: "阅读内容", Icon: protocol.IconRead, ReadOnly: true, External: true,
			Description: "阅读一份内容的正文。id 来自检索结果或当前情况。正文较长时分段返回，用 offset 继续读。",
			Parameters:  schema(`{"type":"object","properties":{"id":{"type":"string"},"offset":{"type":"integer","minimum":0}},"required":["id"]}`),
			Run:         r.read,
		},
		{
			Name: toolReadResult, Title: "继续读结果", Icon: protocol.IconRead, ReadOnly: true, Quiet: true,
			Description: "工具结果太长只给出开头时，用它继续读。id 见结果末尾，offset 是从第几个字开始；给出 find 时只返回含有这个词的段落。",
			Parameters:  schema(`{"type":"object","properties":{"id":{"type":"integer"},"offset":{"type":"integer","minimum":0},"find":{"type":"string"}},"required":["id"]}`),
			Run:         r.readResult,
		},
	}
	if !r.subtask {
		tools = append(tools, r.subtasksTool())
	}
	r.hidden = nil
	// 自己发布内容的功能很少，总是直接交给模型，不用先查找。
	own := 0
	for _, f := range functions {
		if f.Own {
			own++
		}
	}
	for _, f := range functions {
		if t := r.functionTool(f); !r.allows(t) {
			continue
		} else if !f.Own && len(functions)-own > directFunctions {
			r.hidden = append(r.hidden, t)
		} else {
			tools = append(tools, t)
		}
	}
	var extras []Tool
	for _, e := range r.Extensions {
		for _, t := range e.Tools(ctx, r.scope) {
			// 部分服务拒绝重名的工具，已有的优先。
			same := func(v Tool) bool { return v.Name == t.Name }
			if !r.allows(t) || slices.ContainsFunc(tools, same) || slices.ContainsFunc(r.hidden, same) || slices.ContainsFunc(extras, same) {
				continue
			}
			if t.Extra {
				extras = append(extras, t)
			} else {
				tools = append(tools, t)
			}
		}
	}
	if len(extras) > directExtras {
		r.hidden = append(r.hidden, extras...)
	} else {
		tools = append(tools, extras...)
	}
	if len(r.hidden) > 0 {
		tools = append(tools, r.finder(), Tool{
			Name: toolCallFunction, Title: "使用功能", ReadOnly: true,
			Description: "调用查找到的功能。name 与 arguments 必须符合查找结果中的定义。",
			Parameters:  schema(`{"type":"object","properties":{"name":{"type":"string"},"arguments":{"type":"object"}},"required":["name","arguments"]}`),
			// 正常情况下 resolve 已经换成真正的工具，走到这里说明参数不对。
			Run: func(context.Context, json.RawMessage) (string, error) {
				return "", toolError("需要 name 与 arguments")
			},
		})
	}
	return tools
}

func (r *run) functionTool(f protocol.Function) Tool {
	parameters := f.Parameters
	if len(parameters) == 0 {
		parameters = schema(`{"type":"object","properties":{}}`)
	}
	icon := protocol.IconTool
	if f.Risk != protocol.RiskRead {
		icon = protocol.IconWrite
	}
	return Tool{
		Name: f.Name, Title: cmp.Or(f.Title, f.Name), Icon: icon, Description: f.Description, Parameters: parameters, Group: f.Group, Keywords: f.Keywords,
		ReadOnly: readsSite(f), External: readsSite(f), Write: f.Risk != protocol.RiskRead,
		// 聊天室里不能在这里询问：自己发布的场景已经由 own 限定，替别人办的事由网站请本人确认。
		AsksItself: f.Risk == protocol.RiskConfirm || r.scope.Room,
		Run:        func(ctx context.Context, args json.RawMessage) (string, error) { return r.call(ctx, f, args) },
	}
}

func (r *run) finder() Tool {
	return Tool{
		Name: toolFindFunctions, Title: "查找功能", ReadOnly: true, Quiet: true,
		Description: "按用途查找可以使用的功能，返回名称、说明和参数结构。",
		Parameters:  schema(`{"type":"object","properties":{"query":{"type":"string","description":"想做的事，例如：给文章点赞"},"group":{"type":"string","description":"只在某个分组中查找"}},"required":["query"]}`),
		Run: func(_ context.Context, args json.RawMessage) (string, error) {
			var in struct{ Query, Group string }
			if err := parse(args, &in); err != nil {
				return "", err
			}
			found := findTools(r.hidden, in.Query, in.Group)
			if len(found) == 0 {
				return "没有找到相关功能，可以换个说法再试一次。", nil
			}
			return toJSON(found)
		},
	}
}

func (r *run) remember(title, address string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.seen == nil {
		r.seen = map[string]Source{}
	}
	r.seen[address] = Source{Title: title, URL: address}
}

func (r *run) search(ctx context.Context, args json.RawMessage) (string, error) {
	var in struct {
		Query string `json:"query"`
		Type  string `json:"type"`
		Tag   string `json:"tag"`
		Limit int    `json:"limit"`
	}
	if err := parse(args, &in); err != nil {
		return "", err
	}
	hits, err := r.Knowledge.Search(ctx, r.req.Site.ID, knowledge.Query{Text: in.Query, Type: in.Type, Tag: in.Tag, Limit: in.Limit})
	if err != nil {
		return "", err
	}
	if len(hits) == 0 {
		return "没有找到相关内容。可以换个关键词，或者留空 query 浏览最近的内容。", nil
	}
	for i, h := range hits {
		hits[i].URL = r.address(h.URL)
		r.remember(h.Title, hits[i].URL)
		Found(ctx, Source{Title: h.Title, URL: hits[i].URL})
		hits[i].Excerpt = clip(h.Excerpt, 1500)
	}
	return toJSON(hits)
}

const readRunes = 12_000

func (r *run) read(ctx context.Context, args json.RawMessage) (string, error) {
	var in struct {
		ID     string `json:"id"`
		Offset int    `json:"offset"`
	}
	if err := parse(args, &in); err != nil {
		return "", err
	}
	d, err := r.Sites.Document(ctx, r.req.Site.ID, in.ID)
	if errors.Is(err, store.ErrNotFound) {
		return "", toolError("内容 %s 不存在或已下架", in.ID)
	}
	if err != nil {
		return "", err
	}
	d.URL = r.address(d.URL)
	r.remember(d.Title, d.URL)
	Found(ctx, Source{Title: d.Title, URL: d.URL})
	body := []rune(d.Body)
	start := min(max(in.Offset, 0), len(body))
	end := min(start+readRunes, len(body))
	out := map[string]any{"title": d.Title, "url": d.URL, "author": d.Author, "tags": d.Tags, "updated_at": d.UpdatedAt.Format(time.DateOnly), "body": string(body[start:end])}
	if len(d.Metadata) > 0 {
		out["metadata"] = d.Metadata
	}
	if end < len(body) {
		out["next_offset"] = end
	}
	return toJSON(out)
}

// publish 以 MofuBot 自己的账号执行一项功能，本轮画好的图片随之交给网站。
func (r *run) publish(ctx context.Context, f protocol.Function, args json.RawMessage) (string, error) {
	var content any
	if err := parse(args, &content); err != nil {
		return "", err
	}
	if settings.Blocked(Texts(content), r.settings.Chat.BlockedWords) {
		return "", toolError("内容里有不允许发布的词，没有发布")
	}
	r.mu.Lock()
	if r.once && slices.ContainsFunc(r.published, func(p Publication) bool { return p.Status != "error" }) {
		r.mu.Unlock()
		return "", toolError("已经发布过了，不要重复发布")
	}
	images := r.drawn
	r.drawn = nil
	r.mu.Unlock()
	if r.commit != nil && !r.commit() {
		return "", toolError("这次发言已经被打断，没有发布")
	}
	out, err := r.do(ctx, broker.Request{SiteID: r.req.Site.ID, Function: f, Arguments: args, UserID: r.req.Owner, Images: images})
	status := "ok"
	if err != nil {
		status = "error"
		if e, ok := errors.AsType[*ToolError](err); ok {
			status = e.Status
		}
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.published = append(r.published, Publication{f.Name, args, status})
	var made struct {
		URL string `json:"url"`
	}
	if err == nil && json.Unmarshal([]byte(out), &made) == nil {
		r.made = made.URL
	}
	if status == "error" {
		r.drawn = append(images, r.drawn...)
	}
	return out, err
}

// Texts 收集参数里的全部文字，按字段名排序后每段一行。
func Texts(v any) string {
	var parts []string
	switch v := v.(type) {
	case string:
		return v
	case []any:
		for _, item := range v {
			parts = append(parts, Texts(item))
		}
	case map[string]any:
		for _, key := range slices.Sorted(maps.Keys(v)) {
			parts = append(parts, Texts(v[key]))
		}
	}
	return strings.TrimSpace(strings.Join(slices.DeleteFunc(parts, func(s string) bool { return s == "" }), "\n"))
}

const maxProposals = 3

// propose 把聊天室里的人要办的事交给网站，由网站请本人确认。
func (r *run) propose(ctx context.Context, f protocol.Function, args json.RawMessage) (string, error) {
	if again, err := r.askedAlready(ctx, f, args); err != nil || again != "" {
		return again, err
	}
	r.mu.Lock()
	full := r.proposed >= maxProposals
	r.proposed++
	r.mu.Unlock()
	if full {
		return "", toolError("一次最多提出 %d 项操作，等对方确认后再继续", maxProposals)
	}
	if r.commit != nil && !r.commit() {
		return "", toolError("这次发言已经被打断，没有提出操作")
	}
	return r.do(ctx, broker.Request{SiteID: r.req.Site.ID, Function: f, Arguments: args, UserID: r.req.Owner, Asker: r.asker, Person: r.scope.Speaker.ID})
}

// justDone 之内办好的事，再次提出同样的参数当作重复。
const justDone = 2 * time.Minute

// askedAlready 防止同一件事发出两张卡片，返回可以告诉模型的情况。
func (r *run) askedAlready(ctx context.Context, f protocol.Function, args json.RawMessage) (string, error) {
	now := time.Now()
	asks, err := r.Broker.Asks(ctx, r.req.Site.ID, r.asker.RoomID, now.Add(-24*time.Hour))
	if err != nil {
		return "", err
	}
	for _, a := range slices.Backward(asks) {
		if a.Function != f.Name || a.Person != r.scope.Speaker.ID || !sameJSON(a.Arguments, args) {
			continue
		}
		switch {
		case a.Waiting(now):
			return "这件事已经发过确认卡片，还在等他点“同意”，没有再发一张。只在聊天里说同意不算，请他点那张卡片上的按钮", nil
		case a.Status == protocol.ResultOK && now.Sub(a.CreatedAt) < justDone && a.MessageID == r.asker.MessageID:
			return "这件事刚刚已经办好，没有再提出一次", nil
		}
	}
	return "", nil
}

func sameJSON(a, b json.RawMessage) bool {
	var x, y any
	if len(b) == 0 {
		b = json.RawMessage("{}")
	}
	return json.Unmarshal(a, &x) == nil && json.Unmarshal(b, &y) == nil && reflect.DeepEqual(x, y)
}

func (r *run) call(ctx context.Context, f protocol.Function, args json.RawMessage) (string, error) {
	if f.Own {
		return r.publish(ctx, f, args)
	}
	if r.asker != nil && f.Risk != protocol.RiskRead {
		return r.propose(ctx, f, args)
	}
	current, _ := ctx.Value(activeKey{}).(active)
	id := current.id
	req := broker.Request{SiteID: r.req.Site.ID, Function: f, Arguments: args, Identity: r.req.Token, UserID: r.req.Owner,
		OnConfirmation: func(c protocol.Confirmation) {
			r.turn.emit(Event{Type: EventConfirm, CallID: id, Confirmation: &c})
		}}
	if f.Target == protocol.TargetPage {
		req.Page = func(c protocol.Call) { r.turn.emit(Event{Type: EventPageCall, Call: &c}) }
	}
	return r.do(ctx, req)
}

func (r *run) do(ctx context.Context, req broker.Request) (string, error) {
	result, err := r.Broker.Do(ctx, req)
	switch {
	case errors.Is(err, broker.ErrOffline):
		return "", toolError("网站的功能服务当前没有连接，操作没有执行")
	case errors.Is(err, broker.ErrTimeout), errors.Is(err, context.Canceled), errors.Is(err, context.DeadlineExceeded):
		return "", &ToolError{Status: "unknown", Message: "没有等到结果，操作可能已经执行，也可能没有。不要自动重试写操作"}
	case err != nil:
		return "", err
	}
	switch result.Status {
	case protocol.ResultOK:
		if len(result.Content) == 0 {
			return "执行成功", nil
		}
		return r.addresses(result.Content), nil
	case protocol.ResultConfirmation:
		return "还没有执行。确认卡片已经发到聊天室，对方点同意后网站才会执行，有了结果会告诉你。让对方看一下卡片，不要说已经办好", nil
	case protocol.ResultRejected:
		return "", &ToolError{Status: "rejected", Message: "用户没有同意，操作没有执行"}
	default:
		return "", toolError("%s", result.Error.Message)
	}
}

type toolView struct {
	Name         string          `json:"name"`
	Title        string          `json:"title"`
	Description  string          `json:"description"`
	Confirmation bool            `json:"needs_confirmation,omitempty"`
	Parameters   json.RawMessage `json:"parameters,omitempty"`
}

// findTools 按关键词重合程度排序。说明都很短，不需要全文索引。
func findTools(all []Tool, query, group string) []toolView {
	terms := knowledge.Terms(query)
	type scored struct {
		Tool
		score float64
	}
	var ranked []scored
	for _, t := range all {
		if group != "" && t.Group != group {
			continue
		}
		title := strings.ToLower(t.Title + " " + strings.Join(t.Keywords, " ") + " " + strings.ReplaceAll(t.Name, "_", " "))
		detail := strings.ToLower(t.Group + " " + t.Description)
		score := 0.0
		for _, term := range terms {
			if strings.Contains(title, term) {
				score += 3
			}
			if strings.Contains(detail, term) {
				score++
			}
		}
		if score > 0 || (group != "" && len(terms) == 0) {
			// 同分时更短的标题更贴切。
			ranked = append(ranked, scored{t, score - float64(len([]rune(t.Title)))/100})
		}
	}
	slices.SortStableFunc(ranked, func(a, b scored) int { return cmp.Compare(b.score, a.score) })
	out := make([]toolView, 0, 12)
	for _, t := range ranked[:min(len(ranked), 12)] {
		out = append(out, toolView{t.Name, t.Title, t.Description, t.Confirm || (t.Write && t.AsksItself), t.Parameters})
	}
	return out
}
