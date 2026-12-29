package mofubot

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/rs/zerolog/log"

	domain "violet-api/internal/domain/mofubot"
	"violet-api/internal/domain/shared"
)

const (
	confirmationTTL = 5 * time.Minute
	// askedTTL 聊天室里的人不一定正在看，留出更长的时间。
	askedTTL = 30 * time.Minute
	// maxContent 交给模型的结果上限，超出时要求缩小范围。
	maxContent = 100 << 10
)

// actor 代表谁执行。SessionID 为空表示访客。
type actor struct {
	userID, sessionID, clientIP, userAgent string
}

// Execute 执行 MofuBot 请求的一项功能。
func (s *Service) Execute(ctx context.Context, call Call) (result Result) {
	defer func() {
		if v := recover(); v != nil {
			log.Error().Interface("panic", v).Str("function", call.Function).Msg("MofuBot 功能执行崩溃")
			result = failure("internal", "网站执行该功能时出错")
		}
	}()
	if call.Own && s.rooms != nil && call.Function == taskExecuteFunction {
		ctx, cancel := context.WithDeadline(ctx, call.ExpiresAt)
		defer cancel()
		return s.rooms.executeGuardTask(ctx, call)
	}
	if call.Asker != nil && s.rooms != nil && (strings.HasPrefix(call.Function, cmdPrefix) || strings.HasPrefix(call.Function, dmPrefix)) {
		ctx, cancel := context.WithDeadline(ctx, call.ExpiresAt)
		defer cancel()
		return s.executeDirect(ctx, call)
	}
	if call.Asker != nil && s.rooms != nil && strings.HasPrefix(call.Function, peerPrefix) {
		ctx, cancel := context.WithDeadline(ctx, call.ExpiresAt)
		defer cancel()
		return s.rooms.callPeer(ctx, call, s.now())
	}
	if call.Asker != nil && s.rooms != nil && localTargets[call.Function] != "" {
		ctx, cancel := context.WithDeadline(ctx, call.ExpiresAt)
		defer cancel()
		return s.askLocal(ctx, call)
	}
	function, ok := s.functions[call.Function]
	own := function.Access == domain.AccessOwn
	if !ok || (function.Method == "" && !own) {
		return failure("unknown_function", "网站没有开放该功能")
	}
	ctx, cancel := context.WithDeadline(ctx, call.ExpiresAt)
	defer cancel()
	if own != call.Own {
		return failure("invalid_call", "调用方式与登记的功能不一致")
	}
	if own {
		if s.rooms == nil {
			return failure("unavailable", "网站没有启用 MofuBot 账号")
		}
		return s.rooms.publish(ctx, call)
	}
	if call.Asker != nil {
		return s.ask(ctx, function, call, "", nil)
	}

	var who actor
	if call.Identity != "" {
		claims, err := s.signer.verify(call.Identity, s.now())
		if err != nil {
			return failure("invalid_identity", "登录状态已过期，请刷新页面后重试")
		}
		grant, err := s.store.Grant(ctx, claims.ID)
		if err != nil {
			return failure("internal", "暂时无法核对登录状态")
		}
		if grant == nil || grant.UserID != claims.Subject {
			return failure("invalid_identity", "登录状态已过期，请刷新页面后重试")
		}
		who = actor{grant.UserID, grant.SessionID, grant.ClientIP, grant.UserAgent}
	}
	if who.userID == "" && function.Access != domain.AccessPublic {
		return failure("login_required", "该功能需要登录")
	}
	req, err := buildRequest(function, call.Arguments)
	if err != nil {
		return failure("invalid_arguments", err.Error())
	}
	if function.Access.NeedsConfirmation() {
		return s.requestConfirmation(ctx, function, call, who, req)
	}
	return s.run(ctx, who, req)
}

func (s *Service) run(ctx context.Context, who actor, req Request) Result {
	req.SessionID, req.ClientIP = who.sessionID, who.clientIP
	if who.userID != "" {
		// 审计日志据此区分本人操作与 MofuBot 代为执行。
		req.UserAgent = "MofuBot (on behalf of user) " + who.userAgent
	}
	resp, err := s.dispatcher.Do(ctx, req)
	if err != nil {
		return failure("unavailable", "网站暂时没有响应")
	}
	if resp.Status >= 400 {
		return failure(responseError(resp))
	}
	content := compact(resp.Body)
	if len(content) > maxContent {
		return failure("result_too_large", "结果过大，请减少 limit 或缩小查询范围")
	}
	return Result{Status: "ok", Content: content}
}

func (s *Service) requestConfirmation(ctx context.Context, f domain.Function, call Call, who actor, req Request) Result {
	c := domain.Confirmation{
		ID: randomID(), CallID: call.ID, UserID: who.userID, Function: f.Name, Arguments: call.Arguments, ExpiresAt: s.now().Add(confirmationTTL),
	}
	details := s.details(ctx, f, call.Arguments, who, req)
	if err := s.store.SaveConfirmation(ctx, c, confirmationTTL); err != nil {
		return failure("internal", "暂时无法发起确认")
	}
	return Result{Status: "confirmation_required", Confirmation: &ResultConfirmation{
		ID: c.ID, Title: f.Title, Details: details, Danger: f.Access == domain.AccessDanger, ExpiresAt: c.ExpiresAt,
	}}
}

// ask 在聊天室里请提出要求的人本人确认。同意之前不会读取或修改任何内容。
// title 与 details 是已经写好的卡片内容，为空时由功能和参数得出。
func (s *Service) ask(ctx context.Context, f domain.Function, call Call, title string, details []Detail) Result {
	if s.rooms == nil {
		return failure("unavailable", "网站没有启用聊天室代办")
	}
	if !f.Delegable() {
		return failure("invalid_call", "查询的结果不能在聊天室里说，这项功能在这里用不了。没有合适的功能就直说做不到")
	}
	if title == "" && slices.Contains(LocalTargets(), f.Method+" "+f.Path) {
		return failure("forbidden", "当前聊天室不能直接调用这个接口；没有随消息提供对应的聊天室操作时，说明对方没有权限或当前聊天室不支持，请直接如实说明")
	}
	if _, err := buildRequest(f, call.Arguments); err != nil {
		return failure("invalid_arguments", err.Error())
	}
	user, reason, err := s.rooms.asker(ctx, *call.Asker, s.now())
	if err != nil {
		return failure("internal", "暂时无法核对是谁提出的")
	}
	if user == nil {
		return failure("forbidden", reason)
	}
	if f.Admin && !s.rooms.IsAdmin(user) {
		return failure("forbidden", "当前用户没有权限执行这个操作")
	}
	site, err := s.describeSite(ctx)
	if err != nil {
		return failure("internal", "暂时无法发起确认")
	}
	c := domain.Confirmation{ID: randomID(), CallID: call.ID, Asked: true, UserID: user.GetID().String(), Function: f.Name, Arguments: call.Arguments, Title: title, Details: details, ExpiresAt: s.now().Add(askedTTL)}
	if err := s.store.SaveConfirmation(ctx, c, askedTTL); err != nil {
		return failure("internal", "暂时无法发起确认")
	}
	if err := s.rooms.postConfirmation(ctx, *call.Asker, cmp.Or(title, f.Title), strings.TrimRight(site.URL, "/")+confirmationPath+c.ID); err != nil {
		log.Warn().Err(err).Str("room_id", call.Asker.RoomID).Msg("发送 MofuBot 确认卡片失败")
		return failure("unavailable", "确认卡片没有发出去")
	}
	return Result{Status: "confirmation_required", Confirmation: &ResultConfirmation{ID: c.ID, Title: cmp.Or(title, f.Title), Danger: f.Access == domain.AccessDanger, ExpiresAt: c.ExpiresAt}}
}

// Pending 返回等待该用户确认的操作，对象名称以他自己的身份读取。
func (s *Service) Pending(ctx context.Context, id, userID, sessionID, clientIP, userAgent string) (*ResultConfirmation, error) {
	c, err := s.store.Confirmation(ctx, id)
	if err != nil {
		return nil, err
	}
	if c == nil || !s.now().Before(c.ExpiresAt) {
		return nil, shared.NotFound("这次确认已过期或已处理")
	}
	if !c.AllowedBy(userID, s.now()) {
		return nil, shared.Forbidden("只有提出要求的人可以确认")
	}
	f := s.functions[c.Function]
	req, err := buildRequest(f, c.Arguments)
	if err != nil {
		return nil, err
	}
	details := c.Details
	if len(details) == 0 {
		details = s.details(ctx, f, c.Arguments, actor{userID, sessionID, clientIP, userAgent}, req)
	}
	return &ResultConfirmation{ID: c.ID, Title: cmp.Or(c.Title, f.Title), Details: details, Danger: f.Access == domain.AccessDanger, ExpiresAt: c.ExpiresAt}, nil
}

// Decide 处理用户在页面上的决定。sessionID 是用户点击时的登录会话，操作以它的身份执行。
// 返回 false 表示确认不存在、已过期、已处理或不属于该用户。
func (s *Service) Decide(ctx context.Context, id string, approve bool, userID, sessionID, clientIP, userAgent string) (*Result, bool, error) {
	c, err := s.store.Confirmation(ctx, id)
	if err != nil {
		return nil, false, err
	}
	if c == nil || !c.AllowedBy(userID, s.now()) {
		return nil, false, nil
	}
	if claimed, err := s.store.ClaimConfirmation(ctx, id); err != nil || !claimed {
		return nil, false, err
	}
	result := Result{Status: "rejected"}
	if approve {
		function := s.functions[c.Function]
		req, err := buildRequest(function, c.Arguments)
		if err != nil {
			return nil, false, err
		}
		// 确认已经用掉，关闭页面不应让操作停在半途。
		running, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Minute)
		defer cancel()
		result = s.run(running, actor{userID, sessionID, clientIP, userAgent}, req)
	}
	if c.CallID == "" {
		return &result, true, nil // 旧版本在聊天室里发出的卡片
	}
	report := result
	if c.Asked && !s.functions[c.Function].Shareable() {
		report.Content = nil
	}
	// 操作已经完成，回传失败只影响 MofuBot 的后续回答。
	background := context.WithoutCancel(ctx)
	go func() {
		ctx, cancel := context.WithTimeout(background, 30*time.Second)
		defer cancel()
		if err := s.client.Finish(ctx, c.CallID, report); err != nil {
			log.Warn().Err(err).Str("function", c.Function).Msg("回传 MofuBot 确认结果失败")
		}
	}()
	return &result, true, nil
}

// buildRequest 把参数对象转成接口请求。未声明的参数会被拒绝，避免模型以为已经生效。
func buildRequest(f domain.Function, raw json.RawMessage) (Request, error) {
	args := map[string]json.RawMessage{}
	if len(bytes.TrimSpace(raw)) > 0 {
		if err := json.Unmarshal(raw, &args); err != nil {
			return Request{}, fmt.Errorf("参数必须是 JSON 对象")
		}
	}
	req := Request{Method: f.Method, Path: f.Path, Query: url.Values{}}
	for name, value := range args {
		if string(value) == "null" {
			continue
		}
		switch {
		case slices.Contains(f.PathParams, name):
			text := scalar(value)
			// “.” 与 “..” 会改变路径层级，指向另一个接口。
			if text == "" || text == "." || text == ".." {
				return Request{}, fmt.Errorf("参数 %s 无效", name)
			}
			req.Path = strings.ReplaceAll(req.Path, "{"+name+"}", url.PathEscape(text))
		case slices.Contains(f.QueryParams, name):
			var list []json.RawMessage
			if json.Unmarshal(value, &list) != nil {
				list = []json.RawMessage{value}
			}
			for _, item := range list {
				req.Query[name] = append(req.Query[name], scalar(item))
			}
		case name == "body" && f.HasBody:
			req.Body = value
		default:
			return Request{}, fmt.Errorf("没有名为 %s 的参数", name)
		}
	}
	if strings.Contains(req.Path, "{") {
		return Request{}, fmt.Errorf("缺少参数 %s", strings.Join(f.PathParams, "、"))
	}
	if f.HasBody && req.Body == nil {
		req.Body = json.RawMessage("{}")
	}
	return req, nil
}

// scalar 返回标量的文本形式，字符串去掉引号，其余保持 JSON 写法。
func scalar(raw json.RawMessage) string {
	var text string
	if json.Unmarshal(raw, &text) == nil {
		return text
	}
	return string(raw)
}

// details 列出确认卡片上的内容，开头是操作对象的名称。
func (s *Service) details(ctx context.Context, f domain.Function, args json.RawMessage, who actor, req Request) []Detail {
	details := describe(f, args)
	if target := s.describeTarget(ctx, f, who, req); target != "" {
		details = append([]Detail{{Label: "对象", Value: target}}, details...)
	}
	return details
}

// describe 把参数逐项列在确认卡片上。过长的值只展示开头并注明长度，不会静默省略。
func describe(f domain.Function, raw json.RawMessage) []Detail {
	var args map[string]json.RawMessage
	_ = json.Unmarshal(raw, &args)
	fields := map[string]json.RawMessage{}
	for name, value := range args {
		var body map[string]json.RawMessage
		if name == "body" && json.Unmarshal(value, &body) == nil {
			for k, v := range body {
				fields["body."+k] = v
			}
			continue
		}
		fields[name] = value
	}
	names := make([]string, 0, len(fields))
	for name := range fields {
		names = append(names, name)
	}
	slices.Sort(names)
	details := make([]Detail, 0, len(names))
	for _, name := range names {
		label := f.Labels[name]
		if label == "" {
			label = strings.TrimPrefix(name, "body.")
		}
		value := scalar(fields[name])
		if n := utf8.RuneCountInString(value); n > 600 {
			value = string([]rune(value)[:600]) + fmt.Sprintf("……（共 %d 字）", n)
		}
		details = append(details, Detail{Label: label, Value: value})
	}
	return details
}

// describeTarget 用同一用户的身份读取操作对象的名称，让用户看到的不只是编号。
func (s *Service) describeTarget(ctx context.Context, f domain.Function, who actor, req Request) string {
	if len(f.PathParams) == 0 {
		return ""
	}
	end := strings.LastIndex(f.Path, "}") + 1
	segments := strings.Count(f.Path[:end], "/")
	reader, ok := s.readers[f.Path[:end]]
	if !ok {
		return ""
	}
	parts := strings.Split(req.Path, "/")
	resp, err := s.dispatcher.Do(ctx, Request{
		Method: http.MethodGet, Path: strings.Join(parts[:segments+1], "/"),
		SessionID: who.sessionID, ClientIP: who.clientIP, UserAgent: who.userAgent,
	})
	if err != nil || resp.Status != http.StatusOK {
		return ""
	}
	var body struct {
		Data map[string]any `json:"data"`
	}
	if json.Unmarshal(resp.Body, &body) != nil {
		return ""
	}
	for _, key := range []string{"title", "name", "display_name", "username", "content", "text"} {
		if text, _ := body.Data[key].(string); strings.TrimSpace(text) != "" {
			return reader.Group + "：" + truncate(strings.TrimSpace(text), 120)
		}
	}
	return ""
}

func truncate(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n]) + "……"
	}
	return s
}

func responseError(resp *Response) (code, message string) {
	var body struct {
		Error   string `json:"error"`
		Message string `json:"message"`
	}
	_ = json.Unmarshal(resp.Body, &body)
	switch {
	case resp.Status == http.StatusUnauthorized:
		return "login_required", "登录状态已失效，请重新登录"
	case resp.Status == http.StatusForbidden:
		return "forbidden", "当前用户没有权限执行这个操作"
	case resp.Status >= 500:
		return "unavailable", "网站处理请求时出错"
	case body.Message != "":
		return "rejected_by_site", body.Message
	}
	return "rejected_by_site", fmt.Sprintf("请求未被接受（%d）", resp.Status)
}

// compact 去掉空值和与 Markdown 重复的 HTML，减少模型需要阅读的内容。
func compact(raw []byte) json.RawMessage {
	if len(bytes.TrimSpace(raw)) == 0 {
		return json.RawMessage(`{"done":true}`)
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	var value any
	if decoder.Decode(&value) != nil {
		text, _ := json.Marshal(string(raw))
		return text
	}
	out, err := json.Marshal(prune(value))
	if err != nil {
		return raw
	}
	return out
}

func prune(value any) any {
	switch v := value.(type) {
	case map[string]any:
		if html, _ := v["content_html"].(string); html != "" {
			if md, _ := v["content_md"].(string); md == "" {
				v["content"] = htmlToText(html)
			}
			delete(v, "content_html")
		}
		for key, item := range v {
			if item == nil || item == "" {
				delete(v, key)
				continue
			}
			v[key] = prune(item)
		}
	case []any:
		for i, item := range v {
			v[i] = prune(item)
		}
	}
	return value
}
