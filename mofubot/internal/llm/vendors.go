package llm

import (
	"net/netip"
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
	// BillingURL 是查看余额和用量的页面，为空时用 KeyURL。
	BillingURL string `json:"billing_url,omitempty"`
	// Prices 是这家服务在公开价目表里的名称，没有收录时为空。
	Prices string `json:"-"`
	// Note 是添加之前应当知道的限制，与种类的 Help 相同以共用译文，没有时为空。
	Note string `json:"note,omitempty"`
}

// vendors 的前三家直接显示在后台，其余收进“更多”。
var vendors = []Vendor{
	{"deepseek", "DeepSeek", "openai", "https://api.deepseek.com/v1", "https://platform.deepseek.com/api_keys", "https://platform.deepseek.com/usage", "deepseek", ""},
	{"gemini", "Google Gemini", "gemini", "https://generativelanguage.googleapis.com/v1beta", "https://aistudio.google.com/apikey", "https://aistudio.google.com/usage", "gemini", ""},
	{"openai", "OpenAI", "openai", "https://api.openai.com/v1", "https://platform.openai.com/api-keys", "https://platform.openai.com/usage", "openai", ""},
	{"siliconflow", "硅基流动", "openai", "https://api.siliconflow.cn/v1", "https://cloud.siliconflow.cn/account/ak", "", "", ""},
	{"dashscope", "阿里云百炼", "openai", "https://dashscope.aliyuncs.com/compatible-mode/v1", "https://bailian.console.aliyun.com/", "", "dashscope", ""},
	{"zhipu", "智谱", "openai", "https://open.bigmodel.cn/api/paas/v4", "https://open.bigmodel.cn/usercenter/apikeys", "", "zai", ""},
	{"moonshot", "月之暗面", "openai", "https://api.moonshot.cn/v1", "https://platform.moonshot.cn/console/api-keys", "", "moonshot", ""},
	{"volcengine", "火山方舟", "openai", "https://ark.cn-beijing.volces.com/api/v3", "https://console.volcengine.com/ark", "", "volcengine", ""},
	{"openrouter", "OpenRouter", "openai", "https://openrouter.ai/api/v1", "https://openrouter.ai/settings/keys", "https://openrouter.ai/settings/credits", "openrouter", ""},
	{"anthropic", "Anthropic", "anthropic", "https://api.anthropic.com", "https://console.anthropic.com/settings/keys", "https://console.anthropic.com/settings/billing", "anthropic", ""},
	{"breeze", "Breeze Blue", "breeze", "https://api.breeze.blue/v1", "https://breezeblue.ai/app/developer/api-keys", "", "", "只提供语音合成。商用需要付费套餐，免费版以它的条款为准。"},
	{"ollama", "Ollama（本地）", "openai", "http://localhost:11434/v1", "", "", "", ""},
}

// Vendors 列出内置的常见服务。
func Vendors() []Vendor { return vendors }

// vendorOf 按域名找出来源属于哪家常见服务，host 是来源的域名。
func vendorOf(kind, baseURL string) (vendor *Vendor, host string) {
	if baseURL == "" {
		for _, k := range Kinds() {
			if k.ID == kind {
				baseURL = k.DefaultBaseURL
			}
		}
	}
	u, err := url.Parse(baseURL)
	if err != nil {
		return nil, ""
	}
	for i, v := range vendors {
		if known, err := url.Parse(v.BaseURL); err == nil && u.Host != "" && strings.EqualFold(known.Host, u.Host) {
			return &vendors[i], u.Host
		}
	}
	return nil, u.Host
}

// SourceName 为没有命名的来源取名：常见服务用它的名称，其他用域名。
func SourceName(kind, baseURL string) string {
	switch vendor, host := vendorOf(kind, baseURL); {
	case vendor != nil:
		return vendor.Label
	case host != "":
		return host
	}
	return kind
}

// PriceGroup 返回来源在公开价目表里的名称。不认识的来源为空。
func PriceGroup(kind, baseURL string) string {
	if vendor, _ := vendorOf(kind, baseURL); vendor != nil {
		return vendor.Prices
	}
	return ""
}

// Local 判断来源是不是自己运行的服务，这样的服务不按 token 收费。
func Local(kind, baseURL string) bool {
	_, host := vendorOf(kind, baseURL)
	name := (&url.URL{Host: host}).Hostname()
	if ip, err := netip.ParseAddr(name); err == nil {
		return ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast()
	}
	return name != "" && (!strings.Contains(name, ".") || strings.HasSuffix(name, ".local") || strings.HasSuffix(name, ".internal"))
}
