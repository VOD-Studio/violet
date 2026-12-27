// Package mofubot 定义本站向 MofuBot 开放功能时的规则：
// 哪些操作可以执行、代表谁执行，以及什么操作必须由用户本人确认。
package mofubot

import (
	"encoding/json"
	"slices"
	"strings"
	"time"
)

// Access 一项功能的开放方式。
type Access string

const (
	// AccessPublic 访客也能使用的只读查询。
	AccessPublic Access = "public"
	// AccessRead 登录后可用的只读查询。
	AccessRead Access = "read"
	// AccessWrite 影响小且容易撤销的修改，执行后告知用户。
	AccessWrite Access = "write"
	// AccessConfirm 用户在页面确认后才执行。
	AccessConfirm Access = "confirm"
	// AccessDanger 同 AccessConfirm，并提示操作难以撤销或影响较大。
	AccessDanger Access = "danger"
	// AccessNone 不开放。
	AccessNone Access = "none"
	// AccessPage 由浏览器页面执行，不经过服务端。
	AccessPage Access = "page"
	// AccessOwn 以 MofuBot 自己的账号发布，只有它自己和网站管理员能发起。
	AccessOwn Access = "own"
)

func (a Access) Valid() bool {
	switch a {
	case AccessPublic, AccessRead, AccessWrite, AccessConfirm, AccessDanger, AccessNone, AccessPage, AccessOwn:
		return true
	}
	return false
}

// NeedsConfirmation 是否必须先取得用户本人确认。
func (a Access) NeedsConfirmation() bool { return a == AccessConfirm || a == AccessDanger }

// publicAreas 的结果本来就能公开看到，或者是对方拿来在聊天里讨论的。
var publicAreas = []string{"/tweets", "/posts/", "/comments/", "/code-runner/", "/link-cards/"}

// Shareable 判断执行结果能否在聊天室里说出来。其余结果可能含有个人资料，只告诉 MofuBot 有没有办好。
func (f Function) Shareable() bool {
	return slices.ContainsFunc(publicAreas, func(prefix string) bool { return strings.HasPrefix(f.Path, prefix) })
}

// Delegable 是否可以在聊天室里让 MofuBot 代办。查询结果会被其他成员看到，因此只有修改可以：
// 需要确认的查询即使本人同意了，内容也不会告诉 MofuBot，请他确认没有用处。
func (f Function) Delegable() bool {
	return f.Method != "GET" && (f.Access == AccessWrite || f.Access.NeedsConfirmation())
}

// Function 本站开放给 MofuBot 的一项功能。
type Function struct {
	// Name 登记到 MofuBot 的稳定名称。
	Name string
	// Title 展示给用户的操作名称。
	Title string
	// Description 供模型判断何时使用以及如何填写参数。
	Description string
	// Group 后台分组名称。
	Group string
	// Access 开放方式。
	Access Access
	// Admin 只提供给能进入后台的用户；不代替接口自身的权限校验。
	Admin bool
	// Keywords 帮助 MofuBot 判断适用的场合。
	Keywords []string
	// Parameters 参数对象的 JSON Schema。
	Parameters json.RawMessage
	// Method 对应接口的 HTTP 方法，页面功能为空。
	Method string
	// Path 对应接口的路径模板，不含 /api/v1 前缀。
	Path string
	// PathParams 路径参数名，按出现顺序排列。
	PathParams []string
	// QueryParams 接受的查询参数名。
	QueryParams []string
	// HasBody 是否接受 JSON 请求体，对应参数 body。
	HasBody bool
	// Labels 参数的展示名称，用于确认卡片。
	Labels map[string]string
}

// Grant 一次登录授权。MofuBot 只持有授权编号，会话编号留在本站。
type Grant struct {
	// ID 授权编号，写入身份令牌的 jti。
	ID string `json:"id"`
	// SessionID 授权时的登录会话。会话退出后授权随之失效。
	SessionID string `json:"session_id"`
	// UserID 授权用户。
	UserID string `json:"user_id"`
	// ClientIP 用户的网络地址，代为执行时用于审计与限流。
	ClientIP string `json:"client_ip"`
	// UserAgent 用户的浏览器标识，代为执行时用于审计。
	UserAgent string `json:"user_agent"`
}

// Confirmation 等待用户确认的一次操作。用户同意后只会执行这里保存的参数。
type Confirmation struct {
	// ID 确认编号，只能使用一次。
	ID string `json:"id"`
	// CallID MofuBot 侧的调用编号，用于回传结果。
	CallID string `json:"call_id"`
	// Asked 表示在聊天室里提出，结果会被其他成员看到。
	Asked bool `json:"asked,omitempty"`
	// UserID 唯一有权确认的用户。
	UserID string `json:"user_id"`
	// Function 要执行的功能名称。
	Function string `json:"function"`
	// Arguments 要执行的参数原文。
	Arguments json.RawMessage `json:"arguments"`
	// Title 与 Details 是提出时已经写好的卡片内容，为空时由功能和参数得出。
	Title   string   `json:"title,omitempty"`
	Details []Detail `json:"details,omitempty"`
	// ExpiresAt 过期时间，过期后不能再确认。
	ExpiresAt time.Time `json:"expires_at"`
}

// Detail 是确认卡片上的一行。
type Detail struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

// AllowedBy 判断用户在指定时刻能否决定这次操作。
func (c *Confirmation) AllowedBy(userID string, now time.Time) bool {
	return userID != "" && c.UserID == userID && now.Before(c.ExpiresAt)
}
