// Package conformance 检查一个已连接的网站是否正确实现了接入协议。
//
// 检查只通过 MofuBot 的后台接口进行，对网站的技术栈没有要求。不会执行
// 任何写操作：只试调用无需参数的公开读功能，并确认受限功能会拒绝访客。
package conformance

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"time"

	"github.com/VOD-Studio/mofubot/internal/adminclient"
	"github.com/VOD-Studio/mofubot/protocol"
)

// Target 指定要检查的网站。
type Target struct {
	Endpoint   string
	AdminToken string
	// SiteName 是网站在后台的名称。
	SiteName string
}

// Problem 是一项不符合协议的问题。
type Problem struct {
	Check  string
	Detail string
}

func (p Problem) String() string { return p.Check + "：" + p.Detail }

// Check 返回发现的问题。返回错误表示检查本身无法进行。
func Check(ctx context.Context, target Target) ([]Problem, error) {
	c := adminclient.Client{Endpoint: target.Endpoint, Token: target.AdminToken, HTTP: &http.Client{Timeout: 90 * time.Second}}
	s, err := c.Site(ctx, target.SiteName)
	if err != nil {
		return nil, err
	}
	var problems []Problem
	report := func(check, format string, args ...any) {
		problems = append(problems, Problem{check, fmt.Sprintf(format, args...)})
	}
	if !s.Online {
		report("连接", "网站没有轮询事件队列")
		return problems, nil
	}
	if s.Hello.Name == "" {
		report("登记", "缺少网站名称")
	}
	if u, err := url.Parse(s.Hello.URL); err != nil || u.Host == "" {
		report("登记", "网站地址 %q 无效", s.Hello.URL)
	}
	if len(s.Hello.Origins) == 0 {
		report("登记", "没有声明 origins，页面无法嵌入聊天窗口")
	}
	if s.Documents == 0 {
		report("内容", "没有推送任何公开内容")
	}
	if err := functions(ctx, c, s.ID, len(s.Hello.IdentityKeys) > 0, report); err != nil {
		return problems, err
	}
	return problems, nil
}

func functions(ctx context.Context, c adminclient.Client, siteID string, hasIdentity bool, report func(string, string, ...any)) error {
	var listed struct {
		Functions []protocol.Function `json:"functions"`
	}
	if err := c.Call(ctx, http.MethodGet, "/v1/admin/sites/"+siteID+"/functions", nil, &listed); err != nil {
		return err
	}
	for _, f := range listed.Functions {
		if f.Target == protocol.TargetPage {
			continue
		}
		if !f.Public && !hasIdentity {
			report("身份", "功能 %s 需要登录，但网站没有提供 identity_keys", f.Name)
			continue
		}
		var schema struct {
			Required []string `json:"required"`
		}
		if len(f.Parameters) > 0 {
			if err := json.Unmarshal(f.Parameters, &schema); err != nil {
				report("功能", "%s 的参数说明无法解析：%v", f.Name, err)
				continue
			}
		}
		if f.Public && len(schema.Required) > 0 {
			continue
		}
		var result protocol.CallResult
		request := map[string]any{"function": f.Name, "arguments": map[string]any{}}
		if err := c.Call(ctx, http.MethodPost, "/v1/admin/sites/"+siteID+"/calls", request, &result); err != nil {
			report("调用", "%s：%v", f.Name, err)
			continue
		}
		switch {
		case f.Public && result.Status != protocol.ResultOK:
			report("调用", "公开功能 %s 没有成功：%+v", f.Name, result.Error)
		case !f.Public && result.Status != protocol.ResultError:
			report("权限", "功能 %s 没有拒绝未登录访客，返回了 %s", f.Name, result.Status)
		}
	}
	return nil
}
