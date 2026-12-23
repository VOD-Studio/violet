package assistant

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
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
	// directFunctions 是直接交给模型的功能数量上限，更多时改为先查找再调用。
	directFunctions = 24
	maxToolResult   = 16_000
)

// Tool 是模型可以调用的一项能力。
type Tool struct {
	Name        string
	Title       string
	Description string
	Parameters  json.RawMessage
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
	Run      func(ctx context.Context, args json.RawMessage) (string, error)
}

// ToolError 是可以直接告诉模型的失败原因。
type ToolError struct {
	Status  string
	Message string
}

func (e *ToolError) Error() string { return e.Message }

func toolError(format string, args ...any) error {
	return &ToolError{Status: "error", Message: fmt.Sprintf(format, args...)}
}

func (r *run) runTool(ctx context.Context, t *Tool, c llm.ToolCall) (string, bool) {
	if t == nil {
		return "工具 " + c.Name + " 不存在", true
	}
	if string(c.Arguments) == llm.MalformedArguments {
		return "参数不是合法的 JSON 对象，请重新调用", true
	}
	title, write, asksItself, reads := t.Title, t.Write, t.AsksItself, t.External
	if t.Name == toolCallFunction {
		// 通过统一入口调用时，向用户显示真正的功能名称。
		var in struct {
			Name string `json:"name"`
		}
		_ = json.Unmarshal(c.Arguments, &in)
		if f, err := r.Sites.Function(ctx, r.req.Site.ID, in.Name); err == nil {
			title, write, asksItself = cmp.Or(f.Title, f.Name), f.Risk != protocol.RiskRead, f.Risk == protocol.RiskConfirm || r.asker != nil
			reads = readsSite(*f)
		}
	}
	event := ToolEvent{ID: c.ID, Title: title, Status: "running"}
	emit := func() {
		if !t.Quiet {
			e := event
			r.turn.emit(Event{Type: EventTool, Tool: &e})
		}
	}
	emit()
	started := time.Now()
	var content string
	var err error
	r.mu.Lock()
	external := r.external
	r.external = r.external || reads
	r.mu.Unlock()
	if t.Confirm || (external && write && !asksItself) {
		err = r.confirm(ctx, title, t, c)
	}
	if err == nil {
		content, err = t.Run(context.WithValue(ctx, toolIDKey{}, c.ID), c.Arguments)
	}
	event.Status = "ok"
	if err != nil {
		event.Status = "error"
		content = "执行失败"
		if e, ok := errors.AsType[*ToolError](err); ok {
			event.Status, content = e.Status, e.Message
		} else {
			slog.Warn("工具执行失败", "tool", c.Name, "error", err)
		}
	}
	emit()
	r.step(Step{Kind: "tool", Name: c.Name, Status: event.Status, Input: string(c.Arguments), Output: content, MS: time.Since(started).Milliseconds()})
	if !t.Quiet {
		r.mu.Lock()
		r.extra.Actions = append(r.extra.Actions, Action{Title: title, Status: event.Status, Write: write})
		r.mu.Unlock()
	}
	return clip(content, maxToolResult), err != nil
}

// readsSite 判断结果是否为站内数据。评论、动态和资料都可能出自陌生人，网站没有区分时一律不信任。
func readsSite(f protocol.Function) bool {
	return f.Risk == protocol.RiskRead && f.Target != protocol.TargetPage
}

type toolIDKey struct{}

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

func (r *run) toolbox(ctx context.Context, functions []protocol.Function) (tools []Tool, searchable bool) {
	tools = []Tool{
		{
			Name: toolSearch, Title: "查找站内内容", ReadOnly: true, External: true,
			Description: "检索网站的公开内容。query 用关键词或一句话描述要找的内容；留空时按更新时间从新到旧列出。返回标题、地址和相关片段。",
			Parameters:  schema(`{"type":"object","properties":{"query":{"type":"string"},"type":{"type":"string","description":"只看某类内容"},"tag":{"type":"string","description":"只看带某个标签的内容"},"limit":{"type":"integer","minimum":1,"maximum":20}}}`),
			Run:         r.search,
		},
		{
			Name: toolRead, Title: "阅读内容", ReadOnly: true, External: true,
			Description: "阅读一份内容的正文。id 来自检索结果或当前情况。正文较长时分段返回，用 offset 继续读。",
			Parameters:  schema(`{"type":"object","properties":{"id":{"type":"string"},"offset":{"type":"integer","minimum":0}},"required":["id"]}`),
			Run:         r.read,
		},
	}
	// 自己发布内容的功能很少，总是直接交给模型，不用先查找。
	var direct []protocol.Function
	for _, f := range functions {
		if f.Own {
			direct = append(direct, f)
		}
	}
	if searchable = len(functions)-len(direct) > directFunctions; !searchable {
		direct = functions
	}
	if searchable {
		tools = append(tools, Tool{
			Name: toolFindFunctions, Title: "查找功能", ReadOnly: true, Quiet: true,
			Description: "按用途查找网站提供的功能，返回名称、说明和参数结构。",
			Parameters:  schema(`{"type":"object","properties":{"query":{"type":"string","description":"想做的事，例如：给文章点赞"},"group":{"type":"string","description":"只在某个分组中查找"}},"required":["query"]}`),
			Run: func(_ context.Context, args json.RawMessage) (string, error) {
				var in struct{ Query, Group string }
				if err := parse(args, &in); err != nil {
					return "", err
				}
				found := findFunctions(functions, in.Query, in.Group)
				if len(found) == 0 {
					return "没有找到相关功能，可以换个说法再试一次。", nil
				}
				return toJSON(found)
			},
		}, Tool{
			Name: toolCallFunction, Title: "使用功能",
			Description: "调用网站功能。name 与 arguments 必须符合查找结果中的定义。",
			Parameters:  schema(`{"type":"object","properties":{"name":{"type":"string"},"arguments":{"type":"object"}},"required":["name","arguments"]}`),
			Run: func(ctx context.Context, args json.RawMessage) (string, error) {
				var in struct {
					Name      string          `json:"name"`
					Arguments json.RawMessage `json:"arguments"`
				}
				if err := parse(args, &in); err != nil {
					return "", err
				}
				i := slices.IndexFunc(functions, func(f protocol.Function) bool { return f.Name == in.Name })
				if i < 0 {
					return "", toolError("功能 %s 不存在或当前用户不可用", in.Name)
				}
				return r.call(ctx, functions[i], in.Arguments)
			},
		})
	}
	for _, f := range direct {
		parameters := f.Parameters
		if len(parameters) == 0 {
			parameters = schema(`{"type":"object","properties":{}}`)
		}
		tools = append(tools, Tool{
			Name: f.Name, Title: cmp.Or(f.Title, f.Name), Description: f.Description, Parameters: parameters,
			ReadOnly: readsSite(f), External: readsSite(f), Write: f.Risk != protocol.RiskRead,
			// 聊天室里不能在这里询问：自己发布的场景已经由 own 限定，替别人办的事由网站请本人确认。
			AsksItself: f.Risk == protocol.RiskConfirm || r.scope.Room,
			Run:        func(ctx context.Context, args json.RawMessage) (string, error) { return r.call(ctx, f, args) },
		})
	}
	for _, e := range r.Extensions {
		for _, t := range e.Tools(ctx, r.scope) {
			// 部分服务拒绝重名的工具，已有的优先。
			if !slices.ContainsFunc(tools, func(v Tool) bool { return v.Name == t.Name }) {
				tools = append(tools, t)
			}
		}
	}
	return tools, searchable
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
		r.remember(h.Title, h.URL)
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
	r.remember(d.Title, d.URL)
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
	return r.do(ctx, broker.Request{SiteID: r.req.Site.ID, Function: f, Arguments: args, UserID: r.req.Owner, Asker: r.asker})
}

func (r *run) call(ctx context.Context, f protocol.Function, args json.RawMessage) (string, error) {
	if f.Own {
		return r.publish(ctx, f, args)
	}
	if r.asker != nil && f.Risk != protocol.RiskRead {
		return r.propose(ctx, f, args)
	}
	id, _ := ctx.Value(toolIDKey{}).(string)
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
		return string(result.Content), nil
	case protocol.ResultConfirmation:
		return "还没有执行。确认卡片已经发到聊天室，对方点同意后网站才会执行，结果显示在卡片上。告诉对方看一下卡片，不要说已经办好", nil
	case protocol.ResultRejected:
		return "", &ToolError{Status: "rejected", Message: "用户没有同意，操作没有执行"}
	default:
		return "", toolError("%s", result.Error.Message)
	}
}

type functionView struct {
	Name         string          `json:"name"`
	Title        string          `json:"title"`
	Description  string          `json:"description"`
	Confirmation bool            `json:"needs_confirmation,omitempty"`
	Parameters   json.RawMessage `json:"parameters,omitempty"`
}

// findFunctions 按关键词重合程度排序。功能说明都很短，不需要全文索引。
func findFunctions(all []protocol.Function, query, group string) []functionView {
	terms := knowledge.Terms(query)
	type scored struct {
		protocol.Function
		score float64
	}
	var ranked []scored
	for _, f := range all {
		if group != "" && f.Group != group {
			continue
		}
		title := strings.ToLower(f.Title + " " + strings.Join(f.Keywords, " ") + " " + strings.ReplaceAll(f.Name, "_", " "))
		detail := strings.ToLower(f.Group + " " + f.Description)
		score := 0.0
		for _, t := range terms {
			if strings.Contains(title, t) {
				score += 3
			}
			if strings.Contains(detail, t) {
				score++
			}
		}
		if score > 0 || (group != "" && len(terms) == 0) {
			// 同分时更短的标题更贴切。
			ranked = append(ranked, scored{f, score - float64(len([]rune(f.Title)))/100})
		}
	}
	slices.SortStableFunc(ranked, func(a, b scored) int { return cmp.Compare(b.score, a.score) })
	out := make([]functionView, 0, 12)
	for _, f := range ranked[:min(len(ranked), 12)] {
		out = append(out, functionView{f.Name, f.Title, f.Description, f.Risk == protocol.RiskConfirm, f.Parameters})
	}
	return out
}
