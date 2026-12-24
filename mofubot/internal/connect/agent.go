package connect

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/child"
	"github.com/VOD-Studio/mofubot/internal/logs"
	"github.com/VOD-Studio/mofubot/internal/rpc"
	"github.com/VOD-Studio/mofubot/protocol"
)

// Agent 是一个能独立完成任务的外部智能体，按 Agent Client Protocol 通信。URL 与 Command 二选一。
type Agent struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Enabled bool   `json:"enabled"`
	assistant.Audience
	// Skill 说明它擅长什么，模型据此决定交给谁。
	Skill string `json:"skill"`
	// URL 是 WebSocket 地址，用于在别的机器上运行的智能体。
	URL     string            `json:"url"`
	Headers map[string]string `json:"headers"`
	// Command 是要启动的程序与参数，它与 MofuBot 使用同一个系统用户运行。
	Command []string          `json:"command"`
	Env     map[string]string `json:"env"`
	// Dir 是它工作的文件夹，空表示 MofuBot 的工作区。
	Dir string `json:"dir"`
}

const (
	agentStart = time.Minute
	agentLimit = 15 * time.Minute
	// agentIdle 内可以接着上次的任务继续。
	agentIdle   = 10 * time.Minute
	cancelGrace = 5 * time.Second
	maxSteps    = 200
	maxAnswer   = 1 << 20
	// acpVersion 是支持的协议版本。
	acpVersion = 1
	// acpAuthRequired 表示智能体还没有登录。
	acpAuthRequired = -32000
)

// session 是与外部智能体的一段会话。
type session struct {
	agent Agent
	conn  *rpc.Conn
	id    string
	stop  func()
	log   *logs.Buffer
	idle  *time.Timer
	// ended 在程序退出或连接断开后关闭。
	ended chan struct{}
	// busy 在执行任务时占用。
	busy chan struct{}

	mu sync.Mutex
	// task 是正在执行的任务，没有时为 nil。
	task *task
}

// task 收集一次任务的过程与结果。
type task struct {
	ctx context.Context
	run Run
	// text 是最近一次动作之后说的话，all 是全部。
	text, all strings.Builder
	// calls 是动作编号在 run.Steps 里的位置。
	calls map[string]int
}

func (s *Service) agentTools(scope assistant.Scope) []assistant.Tool {
	var names, described []string
	agents := map[string]Agent{}
	for _, a := range s.settings.Agents {
		if a.Enabled && a.Allows(scope) {
			names = append(names, a.Name)
			described = append(described, strings.TrimSuffix(a.Name+"："+a.Skill, "："))
			agents[a.Name] = a
		}
	}
	if len(names) == 0 || scope.Room {
		return nil
	}
	parameters, _ := json.Marshal(map[string]any{
		"type": "object", "required": []string{"agent", "task"},
		"properties": map[string]any{
			"agent": map[string]any{"type": "string", "title": "交给谁", "enum": names},
			"task":  map[string]any{"type": "string", "title": "任务"},
			"fresh": map[string]any{"type": "boolean", "title": "重新开始", "description": "不接着上一次的任务"},
		},
	})
	return []assistant.Tool{{
		Name: "mofu_run_agent", Title: "交给外部智能体", Icon: protocol.IconAgent, Write: true, Confirm: true, External: true,
		Description: "把写代码、整理大量文件这类要很多步骤的任务交给外部智能体独立完成，返回它的结论，可能需要几分钟。它看不到这段对话，task 要写清楚背景、要求和结果的形式。短时间内再次交给同一个智能体时会接着上次的任务。可以交给：" + strings.Join(described, "；"),
		Parameters:  parameters,
		Run: func(ctx context.Context, args json.RawMessage) (string, error) {
			var in struct {
				Agent, Task string
				Fresh       bool
			}
			if err := json.Unmarshal(args, &in); err != nil || strings.TrimSpace(in.Task) == "" {
				return "", failure("没有写明任务")
			}
			a, ok := agents[in.Agent]
			if !ok {
				return "", failure("没有名为 %s 的智能体", in.Agent)
			}
			return s.delegate(ctx, scope, a, in.Task, in.Fresh)
		},
	}}
}

// delegate 执行一次任务并留下记录。
func (s *Service) delegate(ctx context.Context, scope assistant.Scope, a Agent, prompt string, fresh bool) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, agentLimit)
	defer cancel()
	t := &task{ctx: ctx, calls: map[string]int{}, run: Run{Agent: a.Name, SiteID: scope.SiteID, Owner: scope.Owner, Task: prompt, Status: RunRunning, Steps: []RunStep{}}}
	if err := s.startRun(ctx, &t.run); err != nil {
		return "", err
	}
	answer, err := s.perform(t, a, scope.ConversationID+"/"+a.ID, prompt, fresh)
	switch {
	case err == nil:
		t.run.Status, t.run.Result = RunDone, answer
	case ctx.Err() != nil:
		t.run.Status, t.run.Result = RunStopped, answer
		err = failure("%s 的任务已经停下", a.Name)
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			err = failure("%s 在 %d 分钟内没有做完，已经停下", a.Name, int(agentLimit.Minutes()))
		}
	default:
		t.run.Status, t.run.Result = RunFailed, err.Error()
		err = failure("%s", clip(err.Error(), 500))
	}
	if saveErr := s.finishRun(context.WithoutCancel(ctx), &t.run); saveErr != nil {
		slog.Warn("保存外部智能体的记录失败", "error", saveErr)
	}
	return answer, err
}

func (s *Service) perform(t *task, a Agent, key, prompt string, fresh bool) (string, error) {
	c, err := s.session(t.ctx, a, key, fresh)
	if err != nil {
		return "", err
	}
	select {
	case c.busy <- struct{}{}:
	default:
		return "", fmt.Errorf("%s 正在忙上一件事", a.Name)
	}
	c.idle.Stop()
	c.mu.Lock()
	c.task = t
	c.mu.Unlock()
	// 结束后收到的内容不再属于这个任务。
	defer func() {
		c.mu.Lock()
		c.task = nil
		c.mu.Unlock()
		<-c.busy
		c.idle.Reset(agentIdle)
	}()
	var out struct {
		Reason string `json:"stopReason"`
	}
	done := make(chan error, 1)
	go func() {
		done <- c.conn.Call(context.WithoutCancel(t.ctx), "session/prompt", map[string]any{"sessionId": c.id, "prompt": []any{map[string]string{"type": "text", "text": prompt}}}, &out)
	}()
	select {
	case err = <-done:
	case <-t.ctx.Done():
		go func() { _ = c.conn.Notify("session/cancel", map[string]string{"sessionId": c.id}) }()
		select {
		case <-done:
		case <-time.After(cancelGrace):
			s.drop(key, c)
		}
		return c.answer(t), t.ctx.Err()
	}
	if err != nil {
		s.drop(key, c)
		return "", c.explain(err)
	}
	answer := c.answer(t)
	switch out.Reason {
	case "end_turn", "":
	case "refusal":
		return "", errors.New("它拒绝了这个任务")
	default:
		answer += "\n（没有全部做完就停下了：" + out.Reason + "）"
	}
	if answer == "" {
		answer = "做完了，没有留下说明"
	}
	return answer, nil
}

func (c *session) answer(t *task) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	if v := strings.TrimSpace(t.text.String()); v != "" {
		return v
	}
	return strings.TrimSpace(t.all.String())
}

// explain 把连接错误换成能看懂的说明，并附上程序最后的输出。
func (c *session) explain(err error) error {
	if v, ok := errors.AsType[*rpc.Error](err); ok {
		if v.Code == acpAuthRequired {
			return errors.New("它还没有登录，请先在服务器上运行它并登录，或在环境变量里填写密钥")
		}
		return errors.New(v.Message)
	}
	if lines := c.log.Lines(); errors.Is(err, rpc.ErrClosed) && len(lines) > 0 {
		return fmt.Errorf("程序中途退出：%s", strings.Join(lines[max(len(lines)-3, 0):], " "))
	}
	return err
}

// session 取出能接着用的会话，没有时新建。
func (s *Service) session(ctx context.Context, a Agent, key string, fresh bool) (*session, error) {
	s.mu.Lock()
	old := s.sessions[key]
	s.mu.Unlock()
	if old != nil {
		select {
		case <-old.ended:
			fresh = true
		default:
		}
		if !fresh && sameAgent(old.agent, a) {
			return old, nil
		}
		s.drop(key, old)
	}
	c := &session{agent: a, busy: make(chan struct{}, 1), log: &logs.Buffer{Limit: 20}}
	if err := s.begin(ctx, c); err != nil {
		if c.stop != nil {
			c.stop()
		}
		return nil, c.explain(err)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c.idle = time.AfterFunc(agentIdle, func() { s.drop(key, c) })
	s.sessions[key] = c
	return c, nil
}

// drop 结束一段会话。它可能已经被换成新的，此时只结束旧的。
func (s *Service) drop(key string, c *session) {
	s.mu.Lock()
	if s.sessions[key] == c {
		delete(s.sessions, key)
	}
	s.mu.Unlock()
	c.idle.Stop()
	c.stop()
}

func (s *Service) begin(ctx context.Context, c *session) error {
	ctx, cancel := context.WithTimeout(ctx, agentStart)
	defer cancel()
	dir := c.agent.Dir
	if dir == "" {
		dir = "/"
		if c.agent.URL == "" {
			dir = s.Workspace
			if err := os.MkdirAll(dir, 0o700); err != nil {
				return err
			}
		}
	}
	r, w, err := c.connect(ctx, dir)
	if err != nil {
		return err
	}
	c.conn = rpc.New(r, w, c.handle)
	c.ended = make(chan struct{})
	stop := c.stop
	go func() {
		defer close(c.ended)
		if err := c.conn.Run(context.Background()); err != nil && !errors.Is(err, net.ErrClosed) {
			slog.Warn("外部智能体断开", "agent", c.agent.ID, "error", err)
		}
	}()
	c.stop = func() { stop(); <-c.ended }

	var hello struct {
		Version int `json:"protocolVersion"`
	}
	// 不代它读写文件或运行命令，它用自己的方式做，需要同意时再来问。
	if err := c.conn.Call(ctx, "initialize", map[string]any{
		"protocolVersion": acpVersion, "clientInfo": map[string]string{"name": "mofubot", "version": s.Version},
		"clientCapabilities": map[string]any{"fs": map[string]bool{"readTextFile": false, "writeTextFile": false}, "terminal": false},
	}, &hello); err != nil {
		return err
	}
	if hello.Version != acpVersion {
		return fmt.Errorf("它使用的协议版本是 %d，这里只支持 %d", hello.Version, acpVersion)
	}
	var opened struct {
		ID string `json:"sessionId"`
	}
	if err := c.conn.Call(ctx, "session/new", map[string]any{"cwd": dir, "mcpServers": []any{}}, &opened); err != nil {
		return err
	}
	c.id = opened.ID
	return nil
}

// connect 启动程序或连接远程地址，之后用 c.stop 结束。
func (c *session) connect(ctx context.Context, dir string) (io.Reader, io.Writer, error) {
	if c.agent.URL != "" {
		header := http.Header{}
		for k, v := range c.agent.Headers {
			header.Set(k, v)
		}
		conn, resp, err := websocket.Dial(ctx, c.agent.URL, &websocket.DialOptions{HTTPHeader: header})
		if resp != nil && resp.Body != nil {
			_ = resp.Body.Close()
		}
		if err != nil {
			return nil, nil, fmt.Errorf("连接不上：%w", err)
		}
		conn.SetReadLimit(rpc.MaxLine)
		c.stop = func() { _ = conn.CloseNow() }
		return &frames{conn: conn}, socketWriter{conn}, nil
	}
	cmd := exec.Command(c.agent.Command[0], c.agent.Command[1:]...) // #nosec G204 -- 只有后台管理员可以填写
	cmd.Dir, cmd.Env = dir, child.Environ(os.Getenv("HOME"))
	for k, v := range c.agent.Env {
		cmd.Env = append(cmd.Env, k+"="+v)
	}
	cmd.Stderr = c.log
	cmd.WaitDelay = time.Second
	child.Isolate(cmd)
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, nil, err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return nil, nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, nil, fmt.Errorf("启动失败：%w", err)
	}
	c.stop = sync.OnceFunc(func() {
		_ = in.Close()
		child.Kill(cmd)
		_ = cmd.Wait()
	})
	return out, in, nil
}

// frames 把 WebSocket 的每条消息读成一行。
type frames struct {
	conn    *websocket.Conn
	current io.Reader
}

func (f *frames) Read(p []byte) (int, error) {
	for {
		if f.current == nil {
			_, r, err := f.conn.Reader(context.Background())
			if err != nil {
				if websocket.CloseStatus(err) != -1 {
					return 0, io.EOF
				}
				return 0, err
			}
			f.current = io.MultiReader(r, strings.NewReader("\n"))
		}
		n, err := f.current.Read(p)
		if errors.Is(err, io.EOF) {
			f.current, err = nil, nil
		}
		if n > 0 || err != nil {
			return n, err
		}
	}
}

type socketWriter struct{ conn *websocket.Conn }

func (w socketWriter) Write(p []byte) (int, error) {
	return len(p), w.conn.Write(context.Background(), websocket.MessageText, p)
}

type acpCall struct {
	ID     string          `json:"toolCallId"`
	Title  string          `json:"title"`
	Kind   string          `json:"kind"`
	Status string          `json:"status"`
	Input  json.RawMessage `json:"rawInput"`
}

// handle 处理智能体发来的消息。
func (c *session) handle(_ context.Context, method string, params json.RawMessage) (any, error) {
	c.mu.Lock()
	t := c.task
	c.mu.Unlock()
	switch method {
	case "session/update":
		var in struct {
			Update struct {
				Kind    string          `json:"sessionUpdate"`
				Content json.RawMessage `json:"content"`
				acpCall
			} `json:"update"`
		}
		if err := json.Unmarshal(params, &in); err != nil || t == nil {
			return nil, err
		}
		if note := c.update(t, in.Update.Kind, in.Update.Content, in.Update.acpCall); note != "" {
			assistant.Progress(t.ctx, note)
		}
		return nil, nil
	case "session/request_permission":
		var in struct {
			Call    acpCall `json:"toolCall"`
			Options []struct {
				ID   string `json:"optionId"`
				Kind string `json:"kind"`
			} `json:"options"`
		}
		if err := json.Unmarshal(params, &in); err != nil {
			return nil, &rpc.Error{Code: rpc.CodeInvalidParams, Message: err.Error()}
		}
		cancelled := map[string]any{"outcome": map[string]string{"outcome": "cancelled"}}
		if t == nil {
			return cancelled, nil
		}
		kinds := []string{"allow_once"}
		if err := assistant.Ask(t.ctx, c.agent.Name+"想要："+c.title(t, in.Call), permissionDetails(in.Call)); err != nil {
			if t.ctx.Err() != nil {
				return cancelled, nil
			}
			kinds = []string{"reject_once", "reject_always"}
		}
		// 只选一次性的同意，下次仍然要问。
		for _, kind := range kinds {
			if i := slices.IndexFunc(in.Options, func(o struct {
				ID   string `json:"optionId"`
				Kind string `json:"kind"`
			}) bool {
				return o.Kind == kind
			}); i >= 0 {
				return map[string]any{"outcome": map[string]string{"outcome": "selected", "optionId": in.Options[i].ID}}, nil
			}
		}
		return cancelled, nil
	}
	return nil, &rpc.Error{Code: rpc.CodeMethodNotFound, Message: "不支持 " + method}
}

// update 记录进展，返回要在窗口里显示的说明。
func (c *session) update(t *task, kind string, content json.RawMessage, call acpCall) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	switch kind {
	case "agent_message_chunk":
		var v struct {
			Text string `json:"text"`
		}
		_ = json.Unmarshal(content, &v)
		if t.all.Len() < maxAnswer {
			t.text.WriteString(v.Text)
			t.all.WriteString(v.Text)
		}
	case "tool_call", "tool_call_update":
		i, known := t.calls[call.ID]
		if !known {
			if len(t.run.Steps) >= maxSteps {
				return ""
			}
			i = len(t.run.Steps)
			t.calls[call.ID] = i
			t.run.Steps = append(t.run.Steps, RunStep{Kind: call.Kind, Status: "pending"})
			// 说明之前说的只是过程，结论在后面。
			t.text.Reset()
		}
		step := &t.run.Steps[i]
		if call.Title != "" {
			step.Title = clip(call.Title, 200)
		}
		if call.Status != "" {
			step.Status = call.Status
		}
		return step.Title
	}
	return ""
}

func (c *session) title(t *task, call acpCall) string {
	if call.Title != "" {
		return clip(call.Title, 120)
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if i, ok := t.calls[call.ID]; ok && t.run.Steps[i].Title != "" {
		return t.run.Steps[i].Title
	}
	return "继续"
}

// permissionDetails 列出它将要执行的内容，没有说明时为空。
func permissionDetails(call acpCall) []protocol.ConfirmationDetail {
	var fields map[string]any
	out := []protocol.ConfirmationDetail{}
	if json.Unmarshal(call.Input, &fields) != nil {
		return out
	}
	for _, k := range sortedKeys(fields) {
		value, ok := fields[k].(string)
		if !ok {
			raw, _ := json.Marshal(fields[k])
			value = string(raw)
		}
		out = append(out, protocol.ConfirmationDetail{Label: k, Value: clip(value, 500)})
	}
	return out
}

func sameAgent(a, b Agent) bool {
	a.Audience, b.Audience, a.Skill, b.Skill = assistant.Audience{}, assistant.Audience{}, "", ""
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return string(x) == string(y)
}

// checkAgent 校验一个外部智能体的设置。
func (s *Service) checkAgent(a *Agent) error {
	a.Normalize()
	a.Name, a.Skill, a.Dir = strings.TrimSpace(a.Name), strings.TrimSpace(a.Skill), strings.TrimSpace(a.Dir)
	if !a.Valid() || a.Name == "" {
		return fmt.Errorf("%w: %s 缺少名称或使用范围不正确", ErrInvalid, a.ID)
	}
	if (a.URL == "") == (len(a.Command) == 0) || (a.URL != "" && !strings.HasPrefix(a.URL, "wss://") && !strings.HasPrefix(a.URL, "ws://")) {
		return fmt.Errorf("%w: %s 需要填写以 ws:// 或 wss:// 开头的地址，或启动命令", ErrInvalid, a.Name)
	}
	if a.Dir != "" && !filepath.IsAbs(a.Dir) {
		return fmt.Errorf("%w: %s 的工作文件夹需要是绝对路径", ErrInvalid, a.Name)
	}
	return nil
}
