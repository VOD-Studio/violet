package llm

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
)

func TestBalance(t *testing.T) {
	management := false
	mux := http.NewServeMux()
	answer := func(path, body string) {
		mux.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("Authorization") != "Bearer k" && r.Header.Get("xi-api-key") != "k" {
				t.Errorf("%s 没有带密钥", path)
			}
			_, _ = w.Write([]byte(body))
		})
	}
	answer("/user/balance", `{"is_available":true,"balance_infos":[{"currency":"CNY","total_balance":"110.50","granted_balance":"10.00"},{"currency":"USD","total_balance":"2.00"}]}`)
	answer("/v1/users/me/balance", `{"code":0,"data":{"available_balance":49.5,"voucher_balance":46.5},"status":true}`)
	answer("/v1/user/info", `{"code":20000,"data":{"balance":"0.88","chargeBalance":"88.00","totalBalance":"88.88"}}`)
	answer("/api/v1/key", `{"data":{"limit":null,"limit_remaining":null}}`)
	answer("/v1/balance", `{"balance":1782.0,"balance_millicredits":1782000}`)
	mux.HandleFunc("GET /api/v1/credits", func(w http.ResponseWriter, _ *http.Request) {
		if !management {
			http.Error(w, `{"error":{"message":"management key required"}}`, http.StatusForbidden)
			return
		}
		_, _ = w.Write([]byte(`{"data":{"total_credits":100.5,"total_usage":25.75}}`))
	})
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	host := strings.TrimPrefix(server.URL, "http://")
	t.Cleanup(func() { delete(balances, host) })

	check := func(name, kind string, read balanceReader, want []Balance, wantErr error) {
		t.Helper()
		if read != nil {
			balances[host] = read
		} else {
			delete(balances, host)
		}
		p, err := NewProvider(kind, ProviderConfig{BaseURL: server.URL + "/v1", APIKey: "k"})
		if err != nil {
			t.Fatal(err)
		}
		got, err := p.(Balancer).Balance(t.Context())
		if !errors.Is(err, wantErr) || !reflect.DeepEqual(got, want) {
			t.Errorf("%s：%+v %v", name, got, err)
		}
	}
	check("DeepSeek", "openai", deepseekBalance, []Balance{{110.5, UnitYuan}, {2, UnitDollar}}, nil)
	check("Kimi", "openai", moonshotBalance(UnitYuan), []Balance{{49.5, UnitYuan}}, nil)
	check("硅基流动", "openai", siliconflowBalance(UnitYuan), []Balance{{88.88, UnitYuan}}, nil)
	check("OpenRouter 普通密钥", "openai", openrouterBalance, nil, ErrNoBalance)
	management = true
	check("OpenRouter 管理密钥", "openai", openrouterBalance, []Balance{{74.75, UnitDollar}}, nil)
	check("Breeze", "breeze", nil, []Balance{{1782, UnitCredit}}, nil)
	check("没有余额接口", "openai", nil, nil, ErrNoBalance)
}
