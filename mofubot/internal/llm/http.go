package llm

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net/http"
	"strings"
	"time"

	"github.com/VOD-Studio/mofubot/internal/outbound"
)

// 流式响应可能持续数分钟，因此不设总超时，只限制等待响应头的时间。
var httpClient = &http.Client{Transport: outbound.Transport(func(t *http.Transport) { t.ResponseHeaderTimeout = 3 * time.Minute })}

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

func do(req *http.Request) (*http.Response, error) {
	resp, err := outbound.Do(httpClient, req)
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
	return outbound.Plain(json.NewDecoder(io.LimitReader(body, 64<<20)).Decode(out))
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
