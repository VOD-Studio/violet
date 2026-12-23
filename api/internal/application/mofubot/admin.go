package mofubot

import (
	"context"
	"strings"

	domainshared "violet-api/internal/domain/shared"
)

// Model 可以直接交给 MofuBot 使用的模型配置，来自站点的 LLM 设置。
type Model struct {
	BaseURL string
	APIKey  string
	Name    string
}

// Usable 判断配置是否完整。
func (m Model) Usable() bool { return m.APIKey != "" && m.Name != "" }

// AdminClient MofuBot 的管理接口，只有本站持有后台凭据时可用。
type AdminClient interface {
	// LoginCode 签发一次性登录码，1 分钟内有效。
	LoginCode(ctx context.Context) (string, error)
	// ChatConfigured 判断是否已为对话指定模型。
	ChatConfigured(ctx context.Context) (bool, error)
	// Untouched 判断管理员是否从未在 MofuBot 配置过模型。
	Untouched(ctx context.Context) (bool, error)
	// UseModel 添加模型并指定给对话。
	UseModel(ctx context.Context, model Model) error
}

// ModelReader 读取站点当前的 LLM 设置。
type ModelReader interface {
	Model(ctx context.Context) (Model, error)
}

// Admin 让网站管理员免凭据管理 MofuBot。凭据只留在服务端。
type Admin struct {
	client    AdminClient
	models    ModelReader
	publicURL string
}

// NewAdmin client 为 nil 表示本站没有 MofuBot 的后台凭据，此时只能打开它的登录页。
func NewAdmin(client AdminClient, models ModelReader, publicURL string) *Admin {
	return &Admin{client: client, models: models, publicURL: publicURL}
}

// AdminStatus 网站后台展示的配置进度。
type AdminStatus struct {
	// ChatConfigured 是否已为对话指定模型，未指定时聊天窗口不会出现。
	ChatConfigured bool `json:"chat_configured"`
	// SiteModel 可以沿用的站点模型名称，不能沿用时为空。
	SiteModel string `json:"site_model"`
}

// Status 读取配置进度。没有后台凭据时返回 nil。
func (a *Admin) Status(ctx context.Context) (*AdminStatus, error) {
	if a.client == nil {
		return nil, nil
	}
	configured, err := a.client.ChatConfigured(ctx)
	if err != nil {
		return nil, err
	}
	status := &AdminStatus{ChatConfigured: configured}
	if configured {
		return status, nil
	}
	model, err := a.models.Model(ctx)
	if err != nil {
		return nil, err
	}
	if model.Usable() {
		status.SiteModel = model.Name
	}
	return status, nil
}

// LoginURL 返回打开 MofuBot 后台的地址，持有凭据时附带一次性登录码。
func (a *Admin) LoginURL(ctx context.Context) (string, error) {
	address := strings.TrimRight(a.publicURL, "/") + "/admin/"
	if a.client == nil {
		return address, nil
	}
	code, err := a.client.LoginCode(ctx)
	if err != nil {
		return "", err
	}
	// 放在片段里，不会进入访问日志或 Referer。
	return address + "#login=" + code, nil
}

// UseSiteModel 把站点的 LLM 设置交给 MofuBot 用于对话，不覆盖已有配置。
func (a *Admin) UseSiteModel(ctx context.Context) error {
	if a.client == nil {
		return domainshared.NotFound("没有配置 MofuBot 后台凭据")
	}
	configured, err := a.client.ChatConfigured(ctx)
	if err != nil {
		return err
	}
	if configured {
		return domainshared.Conflict("MofuBot 已经指定了对话模型，请到它的后台修改")
	}
	model, err := a.models.Model(ctx)
	if err != nil {
		return err
	}
	if !model.Usable() {
		return domainshared.BadRequest("站点的 LLM 设置缺少密钥或模型名称")
	}
	return a.client.UseModel(ctx, model)
}

// AutoConfigure 在 MofuBot 从未配置过模型时交给它站点的 LLM 设置，返回是否不必再检查。
// 管理员之后删除或改用别的模型时，不会再次填上。
func (a *Admin) AutoConfigure(ctx context.Context) (done bool, err error) {
	if a.client == nil {
		return true, nil
	}
	model, err := a.models.Model(ctx)
	if err != nil || !model.Usable() {
		return false, err
	}
	untouched, err := a.client.Untouched(ctx)
	if err != nil {
		return false, err
	}
	if !untouched {
		return true, nil
	}
	err = a.client.UseModel(ctx, model)
	return err == nil, err
}
