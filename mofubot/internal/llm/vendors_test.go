package llm

import (
	"slices"
	"testing"
)

func TestVendorsUseRegisteredKinds(t *testing.T) {
	seen := map[string]bool{}
	for _, v := range Vendors() {
		if seen[v.ID] || v.Label == "" || !slices.ContainsFunc(Kinds(), func(k Kind) bool { return k.ID == v.Kind }) {
			t.Errorf("服务 %q 重复、没有名称或种类不存在", v.ID)
		}
		seen[v.ID] = true
		if v.Note != "" && !slices.ContainsFunc(Kinds(), func(k Kind) bool { return k.ID == v.Kind && k.Help == v.Note }) {
			t.Errorf("%s 的限制与种类的说明不同，会没有译文", v.ID)
		}
		if got := SourceName(v.Kind, v.BaseURL); got != v.Label {
			t.Errorf("%s 的来源名称是 %q", v.ID, got)
		}
	}
}

func TestSourceNameFallsBackToHost(t *testing.T) {
	for _, c := range []struct{ kind, address, want string }{
		{"openai", "https://llm.example:8443/v1", "llm.example:8443"},
		{"anthropic", "", "Anthropic"},
		{"custom", "", "custom"},
	} {
		if got := SourceName(c.kind, c.address); got != c.want {
			t.Errorf("SourceName(%q, %q) = %q，应为 %q", c.kind, c.address, got, c.want)
		}
	}
}

func TestPriceGroupKnowsOnlyTheVendorsThemselves(t *testing.T) {
	for _, c := range []struct{ kind, address, want string }{
		{"openai", "https://api.deepseek.com/v1", "deepseek"},
		{"openai", "https://API.DeepSeek.com", "deepseek"},
		{"anthropic", "", "anthropic"},
		{"openai", "https://relay.example/v1", ""},
		{"openai", "https://api.siliconflow.cn/v1", ""},
	} {
		if got := PriceGroup(c.kind, c.address); got != c.want {
			t.Errorf("%s %s：得到 %q，应为 %q", c.kind, c.address, got, c.want)
		}
	}
}
