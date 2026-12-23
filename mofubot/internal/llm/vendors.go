package llm

import (
	"net/url"
	"strings"
)

// Vendor 是一家常见的模型服务，让管理员只需选择并填写密钥。
//
// 这里只记录地址，不记录模型。没有列出的服务仍可自行填写地址。
type Vendor struct {
	ID      string `json:"id"`
	Label   string `json:"label"`
	Kind    string `json:"kind"`
	BaseURL string `json:"base_url"`
	// KeyURL 是申请密钥的页面，本地服务为空。
	KeyURL string `json:"key_url,omitempty"`
}

var vendors = []Vendor{
	{"deepseek", "DeepSeek", "openai", "https://api.deepseek.com/v1", "https://platform.deepseek.com/api_keys"},
	{"siliconflow", "硅基流动", "openai", "https://api.siliconflow.cn/v1", "https://cloud.siliconflow.cn/account/ak"},
	{"dashscope", "阿里云百炼", "openai", "https://dashscope.aliyuncs.com/compatible-mode/v1", "https://bailian.console.aliyun.com/"},
	{"zhipu", "智谱", "openai", "https://open.bigmodel.cn/api/paas/v4", "https://open.bigmodel.cn/usercenter/apikeys"},
	{"moonshot", "月之暗面", "openai", "https://api.moonshot.cn/v1", "https://platform.moonshot.cn/console/api-keys"},
	{"volcengine", "火山方舟", "openai", "https://ark.cn-beijing.volces.com/api/v3", "https://console.volcengine.com/ark"},
	{"openrouter", "OpenRouter", "openai", "https://openrouter.ai/api/v1", "https://openrouter.ai/settings/keys"},
	{"openai", "OpenAI", "openai", "https://api.openai.com/v1", "https://platform.openai.com/api-keys"},
	{"anthropic", "Anthropic", "anthropic", "https://api.anthropic.com", "https://console.anthropic.com/settings/keys"},
	{"gemini", "Google Gemini", "gemini", "https://generativelanguage.googleapis.com/v1beta", "https://aistudio.google.com/apikey"},
	{"ollama", "Ollama（本地）", "openai", "http://localhost:11434/v1", ""},
}

// Vendors 列出内置的常见服务。
func Vendors() []Vendor { return vendors }

// SourceName 为没有命名的来源取名：常见服务用它的名称，其他用域名。
func SourceName(kind, baseURL string) string {
	if baseURL == "" {
		for _, k := range Kinds() {
			if k.ID == kind {
				baseURL = k.DefaultBaseURL
			}
		}
	}
	u, err := url.Parse(baseURL)
	if err != nil || u.Host == "" {
		return kind
	}
	for _, v := range vendors {
		if known, err := url.Parse(v.BaseURL); err == nil && strings.EqualFold(known.Host, u.Host) {
			return v.Label
		}
	}
	return u.Host
}
