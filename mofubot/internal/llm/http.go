package llm

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/http/httptrace"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
)

// 流式响应可能持续数分钟，因此不设总超时，只限制等待响应头的时间。
var httpClient = &http.Client{Transport: func() http.RoundTripper {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.ResponseHeaderTimeout = 3 * time.Minute
	return t
}()}

func post(ctx context.Context, url string, headers map[string]string, body any) (*http.Response, error) {
	raw, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		if v != "" {
			req.Header.Set(k, v)
		}
	}
	return do(req)
}

// staleWithin 是从复用的连接发出请求到发现它早已断开的最长时间，超过这个时间对方可能已经在处理。
const staleWithin = 3 * time.Second

// droppedError 表示对方没有回应就断开了连接。
type droppedError struct{ err error }

func (e droppedError) Error() string { return "服务商没有回应就断开了连接" }
func (e droppedError) Unwrap() error { return e.err }

// Dropped 判断请求是不是因为连接中途断开而失败。对方可能已经处理过这次请求。
func Dropped(err error) bool {
	return errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, syscall.ECONNRESET) || errors.Is(err, syscall.EPIPE)
}

// send 发出请求。服务商会悄悄关掉空闲的连接，标准库不会为此重发 POST，因此发现复用的连接已经断开时换新连接再发一次。
func send(req *http.Request) (*http.Response, error) {
	var reused atomic.Int64
	trace := &httptrace.ClientTrace{GotConn: func(info httptrace.GotConnInfo) {
		if info.Reused {
			reused.Store(time.Now().UnixNano())
		} else {
			reused.Store(0)
		}
	}}
	resp, err := httpClient.Do(req.WithContext(httptrace.WithClientTrace(req.Context(), trace)))
	if err == nil || !Dropped(err) || req.Context().Err() != nil {
		return resp, err
	}
	at := reused.Load()
	if at == 0 || time.Since(time.Unix(0, at)) > staleWithin || req.Body != nil && req.GetBody == nil {
		return nil, droppedError{err}
	}
	again := req.Clone(req.Context())
	if req.GetBody != nil {
		if again.Body, err = req.GetBody(); err != nil {
			return nil, err
		}
	}
	// 其他空闲连接多半也断了。
	httpClient.CloseIdleConnections()
	if resp, err = httpClient.Do(again); err != nil && Dropped(err) {
		err = droppedError{err}
	}
	return resp, err
}

func do(req *http.Request) (*http.Response, error) {
	resp, err := send(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 300 {
		return resp, nil
	}
	defer func() { _ = resp.Body.Close() }()
	text, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<10))
	return nil, &APIError{Status: resp.StatusCode, Message: errorMessage(text)}
}

// errorMessage 提取常见错误结构中的说明，避免把整段响应抛给用户。
func errorMessage(body []byte) string {
	var e struct {
		Error   json.RawMessage `json:"error"`
		Message string          `json:"message"`
	}
	if json.Unmarshal(body, &e) == nil {
		var nested struct {
			Message string `json:"message"`
		}
		var plain string
		switch {
		case json.Unmarshal(e.Error, &nested) == nil && nested.Message != "":
			return nested.Message
		case json.Unmarshal(e.Error, &plain) == nil && plain != "":
			return plain
		case e.Message != "":
			return e.Message
		}
	}
	text := strings.TrimSpace(string(body))
	if r := []rune(text); len(r) > 300 {
		text = string(r[:300]) + "…"
	}
	return text
}

func getJSON(ctx context.Context, url string, headers map[string]string, out any) error {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	for k, v := range headers {
		if v != "" {
			req.Header.Set(k, v)
		}
	}
	resp, err := do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	return json.NewDecoder(io.LimitReader(resp.Body, 16<<20)).Decode(out)
}

func postJSON(ctx context.Context, url string, headers map[string]string, body, out any) error {
	resp, err := post(ctx, url, headers, body)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	return decode(resp.Body, out)
}

func decode(body io.Reader, out any) error {
	return json.NewDecoder(io.LimitReader(body, 64<<20)).Decode(out)
}

// postSSE 逐条回调 data 字段，遇到 [DONE] 或流结束时返回。
func postSSE(ctx context.Context, url string, headers map[string]string, body any, handle func([]byte) error) error {
	resp, err := post(ctx, url, headers, body)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 64<<10), 16<<20)
	for scanner.Scan() {
		data, ok := bytes.CutPrefix(scanner.Bytes(), []byte("data:"))
		if !ok {
			continue
		}
		data = bytes.TrimSpace(data)
		if string(data) == "[DONE]" {
			return nil
		}
		if len(data) == 0 {
			continue
		}
		if err := handle(data); err != nil {
			return err
		}
	}
	if err := scanner.Err(); err != nil {
		return fmt.Errorf("读取模型输出: %w", err)
	}
	return ctx.Err()
}

func withExtra(body, extra map[string]any) map[string]any {
	maps.Copy(body, extra)
	return body
}

func headersWith(cfg ProviderConfig, own map[string]string) map[string]string {
	h := maps.Clone(own)
	maps.Copy(h, cfg.Headers)
	return h
}

// normalizeArguments 保证工具参数是 JSON 对象，流被截断时返回空对象与 false。
func normalizeArguments(s string) (json.RawMessage, bool) {
	if strings.TrimSpace(s) == "" {
		return json.RawMessage("{}"), true
	}
	if !json.Valid([]byte(s)) {
		return json.RawMessage("{}"), false
	}
	return json.RawMessage(s), true
}

// MalformedArguments 标记模型给出的参数不是合法 JSON，调用方应把它当作错误返回给模型。
const MalformedArguments = `{"__malformed":true}`

func argumentsOf(s string) json.RawMessage {
	if raw, ok := normalizeArguments(s); ok {
		return raw
	}
	return json.RawMessage(MalformedArguments)
}
