package protocol

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestIdentityRoundTripAndTampering(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(nil)
	_, other, _ := ed25519.GenerateKey(nil)
	keys := map[string]ed25519.PublicKey{"k1": pub}
	now := time.Unix(1_800_000_000, 0)
	id := Identity{Subject: "u1", Name: "小麦", TokenID: "j1"}

	token, err := SignIdentity("k1", priv, id, now, 5*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	got, err := VerifyIdentity(token, keys, now)
	if err != nil || got.Subject != "u1" || got.Name != "小麦" {
		t.Fatalf("got %+v, %v", got, err)
	}

	parts := strings.Split(token, ".")
	claims, _ := base64.RawURLEncoding.DecodeString(parts[1])
	forged := base64.RawURLEncoding.EncodeToString([]byte(strings.Replace(string(claims), `"sub":"u1"`, `"sub":"admin"`, 1)))
	none := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"none","kid":"k1"}`))
	wrongKey, _ := SignIdentity("k1", other, id, now, time.Minute)

	for name, bad := range map[string]string{
		"篡改用户":   parts[0] + "." + forged + "." + parts[2],
		"去掉签名算法": none + "." + parts[1] + ".",
		"其他私钥":   wrongKey,
		"格式错误":   "abc",
	} {
		if _, err := VerifyIdentity(bad, keys, now); err == nil {
			t.Errorf("%s 应被拒绝", name)
		}
	}
	if _, err := VerifyIdentity(token, keys, now.Add(6*time.Minute)); err == nil {
		t.Error("过期令牌应被拒绝")
	}
	if _, err := SignIdentity("k1", priv, id, now, time.Hour); err == nil {
		t.Error("超长有效期应被拒绝")
	}
}

func TestFunctionValidate(t *testing.T) {
	ok := Function{Name: "search_stock", Description: "查库存", Risk: RiskRead, Public: true,
		Parameters: json.RawMessage(`{"type":"object"}`)}
	if err := ok.Validate(); err != nil {
		t.Fatal(err)
	}
	for name, mutate := range map[string]func(*Function){
		"名称含大写":  func(f *Function) { f.Name = "Search" },
		"缺少说明":   func(f *Function) { f.Description = " " },
		"未知风险":   func(f *Function) { f.Risk = "maybe" },
		"访客可写":   func(f *Function) { f.Risk = RiskWrite },
		"参数不是对象": func(f *Function) { f.Parameters = json.RawMessage(`{"type":"string"}`) },
		"未知执行位置": func(f *Function) { f.Target = "moon" },
	} {
		f := ok
		mutate(&f)
		if f.Validate() == nil {
			t.Errorf("%s 应被拒绝", name)
		}
	}
}
