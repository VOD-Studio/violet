// Package mofubot 实现与 MofuBot 对接所需的适配器：由 OpenAPI 文档生成功能清单、
// 调用 MofuBot 的接入接口、在进程内调用本站接口，以及用 Redis 保存授权。
package mofubot

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strings"

	app "violet-api/internal/application/mofubot"
	domain "violet-api/internal/domain/mofubot"
)

//go:embed policy.txt
var policyText string

// Policy 每个接口的开放方式，键为“方法 路径”。
func Policy() (map[string]domain.Access, error) {
	policy := map[string]domain.Access{}
	for i, line := range strings.Split(policyText, "\n") {
		line, _, _ = strings.Cut(line, "#")
		fields := strings.Fields(line)
		if len(fields) == 0 {
			continue
		}
		if len(fields) != 3 || !domain.Access(fields[0]).Valid() {
			return nil, fmt.Errorf("policy.txt 第 %d 行格式错误", i+1)
		}
		key := fields[1] + " " + fields[2]
		if _, ok := policy[key]; ok {
			return nil, fmt.Errorf("policy.txt 重复登记 %s", key)
		}
		policy[key] = domain.Access(fields[0])
	}
	return policy, nil
}

type operation struct {
	Summary     string   `json:"summary"`
	Description string   `json:"description"`
	Tags        []string `json:"tags"`
	Parameters  []struct {
		Name        string         `json:"name"`
		In          string         `json:"in"`
		Required    bool           `json:"required"`
		Description string         `json:"description"`
		Schema      map[string]any `json:"schema"`
	} `json:"parameters"`
	RequestBody *struct {
		Description string `json:"description"`
		Required    bool   `json:"required"`
		Content     map[string]struct {
			Schema map[string]any `json:"schema"`
		} `json:"content"`
	} `json:"requestBody"`
}

// Catalog 由 OpenAPI 文档生成开放给 MofuBot 的功能清单。
// 没有在 policy.txt 登记的接口不会开放。
func Catalog(spec []byte) ([]domain.Function, error) {
	policy, err := Policy()
	if err != nil {
		return nil, err
	}
	var doc struct {
		Paths      map[string]map[string]json.RawMessage `json:"paths"`
		Components struct {
			Schemas map[string]map[string]any `json:"schemas"`
		} `json:"components"`
	}
	if err := json.Unmarshal(spec, &doc); err != nil {
		return nil, err
	}
	functions := append(pageFunctions(), ownFunctions()...)
	for path, item := range doc.Paths {
		for method, raw := range item {
			method = strings.ToUpper(method)
			access := policy[method+" "+path]
			if access == "" || access == domain.AccessNone {
				continue
			}
			var op operation
			if err := json.Unmarshal(raw, &op); err != nil {
				return nil, fmt.Errorf("%s %s: %w", method, path, err)
			}
			functions = append(functions, newFunction(method, path, access, op, doc.Components.Schemas))
		}
	}
	// 只差中间路径参数的接口会重名，此时把全部参数写进名称。
	names := map[string]int{}
	for _, f := range functions {
		names[f.Name]++
	}
	for i, f := range functions {
		if names[f.Name] > 1 {
			functions[i].Name = functionName(f.Method, f.Path, true)
		}
	}
	slices.SortFunc(functions, func(a, b domain.Function) int { return strings.Compare(a.Name, b.Name) })
	for i := 1; i < len(functions); i++ {
		if functions[i].Name == functions[i-1].Name {
			return nil, fmt.Errorf("功能名称 %s 重复", functions[i].Name)
		}
	}
	return functions, nil
}

func newFunction(method, path string, access domain.Access, op operation, schemas map[string]map[string]any) domain.Function {
	f := domain.Function{
		Name: functionName(method, path, false), Title: op.Summary, Description: op.Summary, Access: access,
		Admin: strings.HasPrefix(path, "/admin/"), Method: method, Path: path, Labels: map[string]string{},
	}
	if len(op.Tags) > 0 {
		f.Group = op.Tags[0]
	}
	if op.Description != "" {
		f.Description += "。" + op.Description
	}
	if method == "PUT" {
		f.Description += " 会整体覆盖现有内容：先读取，再提交包含全部字段的结果。"
	}
	properties, required := map[string]any{}, []string{}
	for _, p := range op.Parameters {
		if p.In != "path" && p.In != "query" {
			continue
		}
		schema := resolve(p.Schema, schemas, nil)
		if p.Description != "" {
			schema["description"] = p.Description
		}
		properties[p.Name] = schema
		f.Labels[p.Name] = label(p.Description)
		if p.In == "path" {
			f.PathParams = append(f.PathParams, p.Name)
			required = append(required, p.Name)
			continue
		}
		f.QueryParams = append(f.QueryParams, p.Name)
		if p.Required {
			required = append(required, p.Name)
		}
	}
	// 路径中出现但文档漏写的参数仍然必填。
	for _, match := range pathParam.FindAllStringSubmatch(path, -1) {
		if name := match[1]; !slices.Contains(f.PathParams, name) {
			f.PathParams = append(f.PathParams, name)
			properties[name] = map[string]any{"type": "string"}
			required = append(required, name)
		}
	}
	if op.RequestBody != nil {
		if content, ok := op.RequestBody.Content["application/json"]; ok {
			f.HasBody = true
			body := resolve(content.Schema, schemas, nil)
			properties["body"] = body
			if op.RequestBody.Required {
				required = append(required, "body")
			}
			if fields, ok := body["properties"].(map[string]any); ok {
				for name, field := range fields {
					if schema, ok := field.(map[string]any); ok {
						description, _ := schema["description"].(string)
						f.Labels["body."+name] = label(description)
					}
				}
			}
		}
	}
	schema := map[string]any{"type": "object", "properties": properties}
	if len(required) > 0 {
		schema["required"] = required
	}
	f.Parameters, _ = json.Marshal(schema) // 由 JSON 解析而来，不会失败
	return f
}

var (
	pathParam = regexp.MustCompile(`\{([^}]+)\}`)
	notWord   = regexp.MustCompile(`[^a-z0-9]+`)
)

// functionName 由方法与路径得到稳定名称，如 GET /posts/{slug} → get_posts_by_slug。
// full 为假时只有末尾的路径参数写进名称，中间的参数由上下级路径即可看出。
func functionName(method, path string, full bool) string {
	segments := strings.Split(strings.Trim(path, "/"), "/")
	words := []string{strings.ToLower(method)}
	for i, segment := range segments {
		if m := pathParam.FindStringSubmatch(segment); m != nil {
			if full || i == len(segments)-1 {
				words = append(words, "by", m[1])
			}
			continue
		}
		words = append(words, segment)
	}
	return strings.Trim(notWord.ReplaceAllString(strings.ToLower(strings.Join(words, "_")), "_"), "_")
}

// label 取说明的第一小句作为确认卡片上的名称，过长时放弃，改用字段名。
func label(description string) string {
	text := strings.TrimSpace(description)
	if i := strings.IndexAny(text, "，。；;,:：（("); i >= 0 {
		text = text[:i]
	}
	if len([]rune(text)) > 16 {
		return ""
	}
	return strings.TrimSpace(text)
}

// resolve 展开 $ref 并去掉与填写参数无关的字段。循环引用处退化为不限制类型。
func resolve(schema map[string]any, schemas map[string]map[string]any, stack []string) map[string]any {
	if ref, ok := schema["$ref"].(string); ok {
		name := ref[strings.LastIndex(ref, "/")+1:]
		if slices.Contains(stack, name) || len(stack) > 6 {
			return map[string]any{}
		}
		return resolve(schemas[name], schemas, append(slices.Clone(stack), name))
	}
	out := map[string]any{}
	for key, value := range schema {
		switch key {
		case "example", "examples", "nullable", "xml", "externalDocs", "deprecated", "readOnly", "writeOnly", "discriminator":
		case "properties":
			fields := map[string]any{}
			for name, field := range value.(map[string]any) {
				if s, ok := field.(map[string]any); ok {
					fields[name] = resolve(s, schemas, stack)
				}
			}
			out[key] = fields
		case "items", "additionalProperties":
			if s, ok := value.(map[string]any); ok {
				value = resolve(s, schemas, stack)
			}
			out[key] = value
		case "allOf", "anyOf", "oneOf":
			list := []any{}
			for _, item := range value.([]any) {
				if s, ok := item.(map[string]any); ok {
					list = append(list, resolve(s, schemas, stack))
				}
			}
			out[key] = list
		default:
			out[key] = value
		}
	}
	return out
}

// ownFunctions 以 MofuBot 自己的账号发布内容，实现在 application/mofubot/publish.go。
func ownFunctions() []domain.Function {
	return []domain.Function{
		{
			Name: app.PublishTweet, Title: "发自己的推文", Group: "MofuBot 账号", Access: domain.AccessOwn, Keywords: []string{"动态", "推文"},
			Description: "用你自己的账号发一条推文，所有人可见，适合白天的即时想法和碎碎念。支持 #话题，按 Twitter/X 标准计字（标准短推 280 权重字符，长推最多 25000，URL 固定 23，表情 2）。你画好的图片会自动附上，最多 4 张。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"content":{"type":"string"}},"required":["content"]}`),
		},
		{
			Name: app.PublishDiary, Title: "写自己的日记", Group: "MofuBot 账号", Access: domain.AccessOwn, Keywords: []string{"日记"},
			Description: "用你自己的账号写一篇莫芙日记并发布到 /diary，所有人可见，适合每天回顾与总结。正文使用 Markdown；可选填标题、心情标签和日期（YYYY-MM-DD，默认站点当日）。你画好的图片会自动附上，最多 4 张。",
			Parameters: json.RawMessage(`{"type":"object","properties":{"title":{"type":"string","maxLength":120,"description":"可选，日记标题"},` +
				`"content":{"type":"string","description":"日记正文，支持 Markdown"},` +
				`"mood":{"type":"string","maxLength":40,"description":"可选，当天心情，如开心、平静、有点困"},` +
				`"diary_date":{"type":"string","description":"可选，日期 YYYY-MM-DD，留空自动取今天"}},"required":["content"]}`),
		},
		{
			Name: app.PublishPost, Title: "发自己的文章", Group: "MofuBot 账号", Access: domain.AccessOwn, Keywords: []string{"文章", "博客", "连载"},
			Description: "用你自己的账号发布一篇文章，所有人可见，适合需要长篇展开的内容。正文使用 Markdown，不要重复标题。可选传 series_id 自动挂入自己的系列。你画好的图片会自动附上，第一张作为封面。",
			Parameters: json.RawMessage(`{"type":"object","properties":{"title":{"type":"string","maxLength":100},"content":{"type":"string"},` +
				`"excerpt":{"type":"string","description":"一两句话的摘要","maxLength":200},"tags":{"type":"array","items":{"type":"string"},"maxItems":5},` +
				`"series_id":{"type":"string","description":"可选，要挂入的自己的系列 ID"}},"required":["title","content"]}`),
		},
		{
			Name: app.ListSeries, Title: "查看自己的系列", Group: "MofuBot 账号", Access: domain.AccessOwn, Keywords: []string{"系列", "连载", "书"},
			Description: "列出你用自己的账号创建过的全部系列（含草稿与已发布），返回 id、slug、标题和章节数。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{}}`),
		},
		{
			Name: app.CreateSeries, Title: "创建自己的系列", Group: "MofuBot 账号", Access: domain.AccessOwn, Keywords: []string{"系列", "连载", "书"},
			Description: "用你自己的账号创建一个系列书，用于合订你写的连载文章。slug 可省略自动生成，publish 默认为 true 直接公开。你画好的第一张图会自动作为封面。",
			Parameters: json.RawMessage(`{"type":"object","properties":{"title":{"type":"string","maxLength":100},"slug":{"type":"string","description":"可选，小写字母/数字/连字符；留空自动生成"},` +
				`"description":{"type":"string","maxLength":2000},"publish":{"type":"boolean","description":"是否直接公开，默认 true"}},"required":["title"]}`),
		},
		{
			Name: app.AttachSeriesChapter, Title: "将文章加入自己的系列", Group: "MofuBot 账号", Access: domain.AccessOwn, Keywords: []string{"系列", "章节", "连载"},
			Description: "把你自己发布的文章挂入自己的系列中，按 post_ids 顺序排入。",
			Parameters: json.RawMessage(`{"type":"object","properties":{"series_id":{"type":"string"},"post_ids":{"type":"array","items":{"type":"string"},"minItems":1},` +
				`"section_id":{"type":"string","description":"可选，卷 ID；留空挂在书根"}},"required":["series_id","post_ids"]}`),
		},
	}
}

// pageFunctions 由浏览器页面执行的功能，实现在 web/src/widgets/mofubot。
func pageFunctions() []domain.Function {
	return []domain.Function{
		{
			Name: "open_page", Title: "打开页面", Group: "页面", Access: domain.AccessPage,
			Description: "在当前标签页打开站内页面。path 以 / 开头，优先使用内容的 url。常用页面：/ 首页，/blog 文章，/notes 笔记，/diary 莫芙日记，/tweets 推文，/galleries 图集，" +
				"/projects 项目，/blog/series 系列，/friends 友链，/chat 聊天，/draw 抽签，/about 关于，/settings 个人设置，/admin 后台。",
			Parameters: json.RawMessage(`{"type":"object","properties":{"path":{"type":"string"}},"required":["path"]}`),
		},
		{
			Name: "set_theme", Title: "切换明暗主题", Group: "页面", Access: domain.AccessPage,
			Description: "切换网站的明暗主题，system 表示跟随系统。",
			Parameters:  json.RawMessage(`{"type":"object","properties":{"mode":{"type":"string","enum":["light","dark","system"]}},"required":["mode"]}`),
		},
	}
}
