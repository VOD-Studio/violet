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
	Method string          `json:"method"`
	Params json.RawMessage `json:"params"`
}

type mcpToolCallParams struct {
	Name string `json:"name"`
}

// limitMCPScraperCalls 在统一 /api/v1/mcp 入口上对抓取/订阅类 tools/call 叠加 mcp-scraper 限流。
// 复用与 /api/v1/mcp/scraper 相同的运行策略绑定，避免抓取能力合入主入口后失去独立 SSRF 限流；
// JSON-RPC 批量请求中包含多条抓取调用时按实际调用次数扣减额度。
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
				http.Error(w, "无法读取请求体", http.StatusBadRequest)
				return
			}
			if len(body) > mcpScraperInspectLimit {
				r.Body = io.NopCloser(io.MultiReader(bytes.NewReader(body), r.Body))
				limited.ServeHTTP(w, r)
				return
			}
			r.Body = io.NopCloser(bytes.NewReader(body))
			hits := countScraperToolCalls(body)
			if hits <= 0 {
				next.ServeHTTP(w, r)
				return
			}
			for i := 1; i < hits; i++ {
				allowed := false
				scraperLimit(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
					allowed = true
				})).ServeHTTP(w, r)
				if !allowed {
					return
				}
			}
			limited.ServeHTTP(w, r)
		})
	}
}

func countScraperToolCalls(body []byte) int {
	trimmed := bytes.TrimSpace(body)
	if len(trimmed) == 0 {
		return 0
	}
	if trimmed[0] == '[' {
		var rawItems []json.RawMessage
		if err := json.Unmarshal(trimmed, &rawItems); err != nil {
			return 0
		}
		hits := 0
		for _, raw := range rawItems {
			if isSingleScraperToolCall(raw) {
				hits++
			}
		}
		return hits
	}
	if isSingleScraperToolCall(trimmed) {
		return 1
	}
	return 0
}

func isSingleScraperToolCall(raw []byte) bool {
	var call mcpRPCCall
	if err := json.Unmarshal(raw, &call); err != nil || call.Method != "tools/call" {
		return false
	}
	var params mcpToolCallParams
	if err := json.Unmarshal(call.Params, &params); err != nil {
		return false
	}
	return appmcp.IsScraperTool(params.Name)
}
