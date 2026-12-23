package mofubot

import (
	"context"
	"net/http"
	"net/url"

	app "violet-api/internal/application/mofubot"
)

// AdminClient 用后台凭据访问 MofuBot 的管理接口。
type AdminClient struct{ client *Client }

func NewAdminClient(base, token string) *AdminClient {
	return &AdminClient{NewClient(base, token)}
}

var _ app.AdminClient = (*AdminClient)(nil)

func (c *AdminClient) LoginCode(ctx context.Context) (string, error) {
	var resp struct {
		Code string `json:"code"`
	}
	err := c.client.do(ctx, http.MethodPost, "/v1/admin/logins", struct{}{}, &resp)
	return resp.Code, err
}

func (c *AdminClient) ChatConfigured(ctx context.Context) (bool, error) {
	var resp struct {
		Routes map[string][]string `json:"routes"`
	}
	err := c.client.do(ctx, http.MethodGet, "/v1/admin/models", nil, &resp)
	return len(resp.Routes["chat"]) > 0, err
}

func (c *AdminClient) Untouched(ctx context.Context) (bool, error) {
	var resp struct {
		Untouched bool `json:"untouched"`
	}
	err := c.client.do(ctx, http.MethodGet, "/v1/admin/models", nil, &resp)
	return resp.Untouched, err
}

func (c *AdminClient) UseModel(ctx context.Context, model app.Model) (err error) {
	var provider, saved struct {
		ID string `json:"id"`
	}
	if err := c.client.do(ctx, http.MethodPut, "/v1/admin/providers", map[string]any{
		"kind": "openai", "name": "网站的 LLM 设置", "base_url": model.BaseURL, "api_key": model.APIKey, "enabled": true,
	}, &provider); err != nil {
		return err
	}
	defer func() {
		if err != nil { // 不留下没有用上的密钥
			_ = c.client.do(context.WithoutCancel(ctx), http.MethodDelete, "/v1/admin/providers/"+url.PathEscape(provider.ID), nil, nil)
		}
	}()
	if err := c.client.do(ctx, http.MethodPut, "/v1/admin/models", map[string]any{"provider_id": provider.ID, "model": model.Name}, &saved); err != nil {
		return err
	}
	return c.client.do(ctx, http.MethodPut, "/v1/admin/routes/chat", map[string]any{"models": []string{saved.ID}}, nil)
}
