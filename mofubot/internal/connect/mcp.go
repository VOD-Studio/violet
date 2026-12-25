package connect

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/VOD-Studio/mofubot/internal/assistant"
	"github.com/VOD-Studio/mofubot/internal/child"
	"github.com/VOD-Studio/mofubot/internal/outbound"
)

// client 保持与一个 MCP 服务的连接，断开后自动重连。
type client struct {
	server Server
	cancel context.CancelFunc
	done   chan struct{}

	mu      sync.Mutex
	session *mcp.ClientSession
	tools   []*mcp.Tool
	err     string
}

const (
	connectTimeout = 30 * time.Second
	maxBackoff     = 5 * time.Minute
)

func connect(server Server, version string) *client {
	ctx, cancel := context.WithCancel(context.Background())
	c := &client{server: server, cancel: cancel, done: make(chan struct{})}
	go func() {
		defer close(c.done)
		backoff := 5 * time.Second
		for {
			started := time.Now()
			err := c.run(ctx, version)
			if ctx.Err() != nil {
				return
			}
			slog.Warn("MCP 服务断开", "server", server.ID, "error", err)
			c.mu.Lock()
			c.session, c.tools, c.err = nil, nil, "连接已断开"
			if err != nil {
				c.err = outbound.Plain(err).Error()
			}
			c.mu.Unlock()
			if time.Since(started) > time.Minute {
				backoff = 5 * time.Second
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(backoff):
			}
			backoff = min(backoff*2, maxBackoff)
		}
	}()
	return c
}

type headers struct {
	values map[string]string
	base   http.RoundTripper
}

func (h headers) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	for k, v := range h.values {
		r.Header.Set(k, v)
	}
	return h.base.RoundTrip(r)
}

// serverTransport 由所有连接共用，重连时不会留下多余的空闲连接。
var serverTransport = outbound.Transport(nil)

func (c *client) transport() mcp.Transport {
	if c.server.URL != "" {
		return &mcp.StreamableClientTransport{Endpoint: c.server.URL, HTTPClient: &http.Client{Transport: headers{c.server.Headers, serverTransport}}}
	}
	cmd := exec.Command(c.server.Command[0], c.server.Command[1:]...) // #nosec G204 -- 只有后台管理员可以填写
	cmd.Env = child.Environ(os.Getenv("HOME"))
	for k, v := range c.server.Env {
		cmd.Env = append(cmd.Env, k+"="+v)
	}
	return &mcp.CommandTransport{Command: cmd}
}

func (c *client) run(ctx context.Context, version string) error {
	starting, cancel := context.WithTimeout(ctx, connectTimeout)
	defer cancel()
	changed := make(chan struct{}, 1)
	session, err := mcp.NewClient(&mcp.Implementation{Name: "mofubot", Version: version}, &mcp.ClientOptions{
		// 不提供目录与模型调用等能力，对方只能提供工具。
		Capabilities: &mcp.ClientCapabilities{},
		ToolListChangedHandler: func(context.Context, *mcp.ToolListChangedRequest) {
			select {
			case changed <- struct{}{}:
			default:
			}
		},
	}).Connect(starting, c.transport(), nil)
	if err != nil {
		return err
	}
	defer func() { _ = session.Close() }()
	closed := make(chan error, 1)
	go func() { closed <- session.Wait() }()
	for {
		list, cancel := context.WithTimeout(ctx, connectTimeout)
		var tools []*mcp.Tool
		for t, err := range session.Tools(list, nil) {
			if err != nil {
				cancel()
				return err
			}
			tools = append(tools, t)
		}
		cancel()
		c.mu.Lock()
		c.session, c.tools, c.err = session, tools, ""
		c.mu.Unlock()
		select {
		case <-ctx.Done():
			return ctx.Err()
		case err := <-closed:
			return err
		case <-changed:
		}
	}
}

func (c *client) close() {
	c.cancel()
	<-c.done
}

func (c *client) status() Status {
	c.mu.Lock()
	defer c.mu.Unlock()
	s := Status{ID: c.server.ID, Connected: c.session != nil, Error: c.err, Tools: []string{}}
	for _, t := range c.tools {
		s.Tools = append(s.Tools, t.Name)
	}
	return s
}

var unsafeName = regexp.MustCompile(`[^a-zA-Z0-9_-]`)

// list 把对方的工具转换为对话工具。没有声明只读的一律在使用前询问。
func (c *client) list(label string) []assistant.Tool {
	c.mu.Lock()
	defer c.mu.Unlock()
	out := make([]assistant.Tool, 0, len(c.tools))
	for _, t := range c.tools {
		// 模型服务通常要求名称不超过 64 位。
		name := unsafeName.ReplaceAllString(c.server.ID+"__"+t.Name, "_")
		name = name[:min(len(name), 64)]
		parameters, err := json.Marshal(t.InputSchema)
		if err != nil || t.InputSchema == nil {
			parameters = json.RawMessage(`{"type":"object","properties":{}}`)
		}
		title := t.Title
		readOnly := false
		if t.Annotations != nil {
			readOnly = t.Annotations.ReadOnlyHint
			if title == "" {
				title = t.Annotations.Title
			}
		}
		if title == "" {
			title = t.Name
		}
		session, tool := c.session, t.Name
		out = append(out, assistant.Tool{
			Name: name, Title: label + "：" + title, Description: clip(t.Description, 2000), Parameters: parameters,
			ReadOnly: readOnly, Write: !readOnly, Confirm: !readOnly, External: true, Extra: true, Group: label,
			Run: func(ctx context.Context, args json.RawMessage) (string, error) { return call(ctx, session, tool, args) },
		})
	}
	return out
}

func call(ctx context.Context, session *mcp.ClientSession, tool string, args json.RawMessage) (string, error) {
	limited, cancel := context.WithTimeout(ctx, callTimeout)
	defer cancel()
	result, err := session.CallTool(limited, &mcp.CallToolParams{Name: tool, Arguments: args})
	if err != nil {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		slog.Warn("MCP 工具调用失败", "tool", tool, "error", err)
		return "", &assistant.ToolError{Status: "unknown", Message: "没有拿到结果，操作可能已经执行，也可能没有。不要自动重试写操作"}
	}
	var parts []string
	for _, content := range result.Content {
		switch v := content.(type) {
		case *mcp.TextContent:
			parts = append(parts, v.Text)
		case *mcp.ImageContent:
			parts = append(parts, "（返回了一张图片，无法显示）")
		case *mcp.EmbeddedResource:
			if v.Resource != nil && v.Resource.Text != "" {
				parts = append(parts, v.Resource.Text)
			}
		case *mcp.ResourceLink:
			parts = append(parts, fmt.Sprintf("%s：%s", v.Name, v.URI))
		}
	}
	if len(parts) == 0 && result.StructuredContent != nil {
		raw, _ := json.Marshal(result.StructuredContent)
		parts = append(parts, string(raw))
	}
	text := strings.Join(parts, "\n")
	if result.IsError {
		return "", failure("%s", clip(text, 2000))
	}
	return text, nil
}
