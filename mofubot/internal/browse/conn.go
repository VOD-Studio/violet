package browse

import (
	"context"
	"encoding/json"
	"errors"
	"sync"

	"github.com/coder/websocket"
)

type message struct {
	ID      int             `json:"id,omitempty"`
	Session string          `json:"sessionId,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *struct {
		Message string `json:"message"`
	} `json:"error,omitempty"`
}

var errClosed = errors.New("浏览器断开了连接")

// conn 是到浏览器的一条连接。
type conn struct {
	ws   *websocket.Conn
	done chan struct{}

	mu      sync.Mutex
	next    int
	waiting map[int]chan message
	handler func(method string, params json.RawMessage)
}

// tab 是一个页面，session 为空时表示浏览器本身。
type tab struct {
	conn    *conn
	session string
}

func (c *conn) close() {
	_ = c.ws.CloseNow()
	<-c.done
}

// listen 设置事件的处理方式。每个事件在单独的协程里处理。
func (c *conn) listen(fn func(method string, params json.RawMessage)) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.handler = fn
}

func (c *conn) run() {
	defer close(c.done)
	for {
		_, raw, err := c.ws.Read(context.Background())
		if err != nil {
			return
		}
		var m message
		if json.Unmarshal(raw, &m) != nil {
			continue
		}
		c.mu.Lock()
		wait, handler := c.waiting[m.ID], c.handler
		delete(c.waiting, m.ID)
		c.mu.Unlock()
		switch {
		case m.ID != 0 && wait != nil:
			wait <- m
		case m.Method != "" && handler != nil:
			go handler(m.Method, m.Params)
		}
	}
}

func (t *tab) call(ctx context.Context, method string, params, out any) error {
	c := t.conn
	raw, err := json.Marshal(params)
	if err != nil {
		return err
	}
	if params == nil || string(raw) == "null" {
		raw = json.RawMessage("{}")
	}
	reply := make(chan message, 1)
	c.mu.Lock()
	c.next++
	id := c.next
	c.waiting[id] = reply
	c.mu.Unlock()
	defer func() {
		c.mu.Lock()
		delete(c.waiting, id)
		c.mu.Unlock()
	}()
	raw, err = json.Marshal(message{ID: id, Session: t.session, Method: method, Params: raw})
	if err != nil {
		return err
	}
	if err := c.ws.Write(ctx, websocket.MessageText, raw); err != nil {
		return errors.Join(errClosed, ctx.Err())
	}
	select {
	case m := <-reply:
		if m.Error != nil {
			return errors.New(method + "：" + m.Error.Message)
		}
		if out == nil {
			return nil
		}
		return json.Unmarshal(m.Result, out)
	case <-c.done:
		return errClosed
	case <-ctx.Done():
		return ctx.Err()
	}
}
