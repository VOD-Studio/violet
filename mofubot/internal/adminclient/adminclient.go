// Package adminclient 让命令行工具通过后台接口使用正在运行的 MofuBot。
package adminclient

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"

	"github.com/VOD-Studio/mofubot/protocol"
)

// Client 使用后台凭据访问 MofuBot。
type Client struct {
	Endpoint string
	Token    string
	HTTP     *http.Client
}

// Site 是后台列出的一个网站。
type Site struct {
	ID        string         `json:"id"`
	Name      string         `json:"name"`
	Hello     protocol.Hello `json:"hello"`
	Online    bool           `json:"online"`
	Documents int            `json:"documents"`
}

// Site 按后台里的名称找到网站。
func (c Client) Site(ctx context.Context, name string) (*Site, error) {
	var listed struct {
		Sites []Site `json:"sites"`
	}
	if err := c.Call(ctx, http.MethodGet, "/v1/admin/sites", nil, &listed); err != nil {
		return nil, err
	}
	for _, s := range listed.Sites {
		if s.Name == name {
			return &s, nil
		}
	}
	return nil, fmt.Errorf("没有名为 %q 的网站", name)
}

// Call 发送一次 JSON 请求，in 为空时没有请求正文。
func (c Client) Call(ctx context.Context, method, path string, in, out any) error {
	var body io.Reader
	if in != nil {
		raw, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.Endpoint+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.Token)
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode >= 300 {
		var e protocol.ErrorResponse
		_ = json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&e)
		return fmt.Errorf("HTTP %d %s", resp.StatusCode, e.Error.Message)
	}
	return json.NewDecoder(resp.Body).Decode(out)
}
