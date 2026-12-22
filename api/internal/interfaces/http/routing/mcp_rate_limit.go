package routing

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"

	appmcp "violet-api/internal/application/mcp"
)

// mcpScraperInspectLimit 允许完整读取并检查 JSON-RPC 请求体的上限（8 MiB，覆盖 4 MiB 配图 base64 上传）。
// 超过上限时保守按抓取限流处理，避免用超大空白填充绕过工具级限流。
const mcpScraperInspectLimit = 8 << 20

type mcpRPCCall struct {
	Method string `json:"method"`
	Params struct {
		Name string `json:"name"`
	} `json:"params"`
}

// limitMCPScraperCalls 在统一 /api/v1/mcp 入口上对抓取/订阅类 tools/call 叠加 mcp-scraper 限流。
// 复用与 /api/v1/mcp/scraper 相同的运行策略绑定，避免抓取能力合入主入口后失去独立 SSRF 限流。
func limitMCPScraperCalls(scraperLimit func(http.Handler) http.Handler) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		limited := scraperLimit(next)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodPost || r.Body == nil {
				next.ServeHTTP(w, r)
				return
			}
			body, err := io.ReadAll(io.LimitReader(r.Body, mcpScraperInspectLimit+1))
			if err != nil {
				next.ServeHTTP(w, r)
				return
			}
			if len(body) > mcpScraperInspectLimit {
				r.Body = io.NopCloser(io.MultiReader(bytes.NewReader(body), r.Body))
				limited.ServeHTTP(w, r)
				return
			}
			r.Body = io.NopCloser(bytes.NewReader(body))
			if payloadCallsScraperTool(body) {
				limited.ServeHTTP(w, r)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func payloadCallsScraperTool(body []byte) bool {
	trimmed := bytes.TrimSpace(body)
	if len(trimmed) == 0 {
		return false
	}
	if trimmed[0] == '[' {
		var batch []mcpRPCCall
		if err := json.Unmarshal(trimmed, &batch); err != nil {
			return false
		}
		for _, item := range batch {
			if item.Method == "tools/call" && appmcp.IsScraperTool(item.Params.Name) {
				return true
			}
		}
		return false
	}
	var single mcpRPCCall
	if err := json.Unmarshal(trimmed, &single); err != nil {
		return false
	}
	return single.Method == "tools/call" && appmcp.IsScraperTool(single.Params.Name)
}
