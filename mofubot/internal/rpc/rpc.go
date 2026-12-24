// Package rpc 实现按行分隔的双向 JSON-RPC 2.0，插件通过标准输入输出使用它。
package rpc

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"runtime/debug"
	"sync"
)

// MaxLine 是单条消息的长度上限，图片以 base64 传输时也必须在此范围内。
const MaxLine = 32 << 20

// 错误码沿用 JSON-RPC 2.0 的约定。
const (
	CodeMethodNotFound = -32601
	CodeInvalidParams  = -32602
	CodeInternal       = -32603
)

// methodCancel 通知对端不再需要某个请求的结果。
const methodCancel = "$/cancel"

// ErrClosed 表示对端已经断开。
var ErrClosed = errors.New("连接已关闭")

// Error 是对端返回的错误。
type Error struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func (e *Error) Error() string { return e.Message }

// Handler 处理对端的请求与通知。
//
// 请求各自在独立的 goroutine 中执行；通知按到达顺序在读取循环中同步执行，
// 因此处理通知时不能阻塞，也不能在其中调用 Call。
type Handler func(ctx context.Context, method string, params json.RawMessage) (any, error)

type message struct {
	Version string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *Error          `json:"error,omitempty"`
}

// Conn 是一条双向连接。
type Conn struct {
	r       io.Reader
	w       io.Writer
	handler Handler
	writing chan struct{}

	mu      sync.Mutex
	next    int64
	waiting map[string]chan message
	running map[string]context.CancelFunc
	closed  chan struct{}
}

// New 创建连接。调用 Run 之后才会收发消息。
func New(r io.Reader, w io.Writer, h Handler) *Conn {
	return &Conn{r: r, w: w, handler: h, writing: make(chan struct{}, 1),
		waiting: map[string]chan message{}, running: map[string]context.CancelFunc{}, closed: make(chan struct{})}
}

// Run 读取消息直到对端断开。返回后所有等待中的调用都会得到 ErrClosed。
func (c *Conn) Run(ctx context.Context) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	defer close(c.closed)
	scanner := bufio.NewScanner(c.r)
	scanner.Buffer(make([]byte, 64<<10), MaxLine)
	for scanner.Scan() {
		line := bytes.TrimSpace(scanner.Bytes())
		if len(line) == 0 {
			continue
		}
		var m message
		if err := json.Unmarshal(line, &m); err != nil {
			return fmt.Errorf("收到的内容不是 JSON-RPC 消息: %w", err)
		}
		c.dispatch(ctx, m)
	}
	return scanner.Err()
}

func (c *Conn) dispatch(ctx context.Context, m message) {
	switch {
	case m.Method == "":
		c.mu.Lock()
		ch := c.waiting[string(m.ID)]
		delete(c.waiting, string(m.ID))
		c.mu.Unlock()
		if ch != nil {
			ch <- m
		}
	case m.Method == methodCancel:
		var in struct {
			ID json.RawMessage `json:"id"`
		}
		_ = json.Unmarshal(m.Params, &in)
		c.mu.Lock()
		cancel := c.running[string(in.ID)]
		c.mu.Unlock()
		if cancel != nil {
			cancel()
		}
	case len(m.ID) == 0:
		_, _ = c.handle(ctx, m)
	default:
		ctx, cancel := context.WithCancel(ctx)
		c.mu.Lock()
		c.running[string(m.ID)] = cancel
		c.mu.Unlock()
		go func() {
			defer func() {
				cancel()
				c.mu.Lock()
				delete(c.running, string(m.ID))
				c.mu.Unlock()
			}()
			reply := message{ID: m.ID}
			result, err := c.handle(ctx, m)
			if err == nil {
				reply.Result, err = json.Marshal(result)
			}
			if err != nil {
				e, ok := errors.AsType[*Error](err)
				if !ok {
					e = &Error{Code: CodeInternal, Message: err.Error()}
				}
				reply.Result, reply.Error = nil, e
			}
			// 请求已取消时也要应答，否则严格的对端会一直等待。
			_ = c.write(context.WithoutCancel(ctx), reply)
		}()
	}
}

func (c *Conn) handle(ctx context.Context, m message) (result any, err error) {
	defer func() {
		if v := recover(); v != nil {
			// 错误会显示给使用者，崩溃的细节只写日志。
			slog.Error(fmt.Sprintf("处理 %s 时崩溃: %v\n%s", m.Method, v, debug.Stack()))
			result, err = nil, &Error{Code: CodeInternal, Message: "处理时出错了"}
		}
	}()
	return c.handler(ctx, m.Method, m.Params)
}

// Call 发起请求并等待结果。ctx 取消时通知对端停止。
func (c *Conn) Call(ctx context.Context, method string, params, result any) error {
	raw, err := json.Marshal(params)
	if err != nil {
		return err
	}
	ch := make(chan message, 1)
	c.mu.Lock()
	c.next++
	id := json.RawMessage(fmt.Sprint(c.next))
	c.waiting[string(id)] = ch
	c.mu.Unlock()
	defer func() {
		c.mu.Lock()
		delete(c.waiting, string(id))
		c.mu.Unlock()
	}()
	if err := c.write(ctx, message{ID: id, Method: method, Params: raw}); err != nil {
		return err
	}
	var m message
	select {
	case m = <-ch:
	case <-ctx.Done():
		// 对端卡住时写入会一直等待，不能拖住调用方。
		go func() { _ = c.Notify(methodCancel, map[string]any{"id": id}) }()
		return ctx.Err()
	case <-c.closed:
		select {
		case m = <-ch: // 应答可能与断开同时到达
		default:
			return ErrClosed
		}
	}
	if m.Error != nil {
		return m.Error
	}
	if result == nil || len(m.Result) == 0 {
		return nil
	}
	return json.Unmarshal(m.Result, result)
}

// Notify 发送不需要应答的通知。
func (c *Conn) Notify(method string, params any) error {
	raw, err := json.Marshal(params)
	if err != nil {
		return err
	}
	return c.write(context.Background(), message{Method: method, Params: raw})
}

// write 逐条写出。对端不读取时管道会写满，因此写入在后台进行，调用方可以随 ctx 放弃等待。
func (c *Conn) write(ctx context.Context, m message) error {
	m.Version = "2.0"
	raw, err := json.Marshal(m)
	if err != nil {
		return err
	}
	if len(raw) >= MaxLine {
		return fmt.Errorf("消息过大（%d 字节）", len(raw))
	}
	select {
	case c.writing <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	case <-c.closed:
		return ErrClosed
	}
	done := make(chan error, 1)
	go func() {
		defer func() { <-c.writing }()
		_, err := c.w.Write(append(raw, '\n'))
		done <- err
	}()
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		return ctx.Err()
	case <-c.closed:
		return ErrClosed
	}
}
