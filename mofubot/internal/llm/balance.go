package llm

import (
	"context"
	"errors"
	"net/url"
	"strconv"
	"strings"
)

// 余额的单位。
const (
	UnitYuan   = "CNY"
	UnitDollar = "USD"
	// UnitCredit 是服务自己的积分。
	UnitCredit = "credit"
)

// Balance 是一个密钥还能用的额度。
type Balance struct {
	Amount float64 `json:"amount"`
	Unit   string  `json:"unit"`
}

// Balancer 由能用普通密钥查余额的来源实现。来源没有提供时返回 ErrNoBalance。
type Balancer interface {
	Balance(ctx context.Context) ([]Balance, error)
}

// ErrNoBalance 表示服务没有提供余额接口，或者这个密钥没有设置额度。
var ErrNoBalance = errors.New("这个来源不能查余额")

type balanceReader func(ctx context.Context, p *openAI, root string) ([]Balance, error)

// balances 是各家的余额接口，键为域名。OpenAI 兼容接口没有约定怎样查余额。
var balances = map[string]balanceReader{
	"api.deepseek.com":    deepseekBalance,
	"api.moonshot.cn":     moonshotBalance(UnitYuan),
	"api.moonshot.ai":     moonshotBalance(UnitDollar),
	"api.siliconflow.cn":  siliconflowBalance(UnitYuan),
	"api.siliconflow.com": siliconflowBalance(UnitDollar),
	"openrouter.ai":       openrouterBalance,
}

// Balance 实现 Balancer。
func (p *openAI) Balance(ctx context.Context) ([]Balance, error) {
	u, err := url.Parse(p.cfg.BaseURL)
	if err != nil {
		return nil, ErrNoBalance
	}
	read := balances[strings.ToLower(u.Host)]
	if read == nil {
		return nil, ErrNoBalance
	}
	return read(ctx, p, u.Scheme+"://"+u.Host)
}

func deepseekBalance(ctx context.Context, p *openAI, root string) ([]Balance, error) {
	var out struct {
		Infos []struct {
			Currency string `json:"currency"`
			Total    string `json:"total_balance"`
		} `json:"balance_infos"`
	}
	if err := getJSON(ctx, root+"/user/balance", p.headers(), &out); err != nil {
		return nil, err
	}
	var list []Balance
	for _, v := range out.Infos {
		amount, err := strconv.ParseFloat(v.Total, 64)
		if err != nil {
			return nil, err
		}
		list = append(list, Balance{amount, v.Currency})
	}
	return list, nil
}

func moonshotBalance(unit string) balanceReader {
	return func(ctx context.Context, p *openAI, root string) ([]Balance, error) {
		var out struct {
			Data struct {
				Available float64 `json:"available_balance"`
			} `json:"data"`
		}
		err := getJSON(ctx, root+"/v1/users/me/balance", p.headers(), &out)
		return []Balance{{out.Data.Available, unit}}, err
	}
}

func siliconflowBalance(unit string) balanceReader {
	return func(ctx context.Context, p *openAI, root string) ([]Balance, error) {
		var out struct {
			Data struct {
				Total string `json:"totalBalance"`
			} `json:"data"`
		}
		if err := getJSON(ctx, root+"/v1/user/info", p.headers(), &out); err != nil {
			return nil, err
		}
		amount, err := strconv.ParseFloat(out.Data.Total, 64)
		return []Balance{{amount, unit}}, err
	}
}

// openrouterBalance 先查密钥自己的上限。没有设上限时查账户余额，它只对管理密钥开放。
func openrouterBalance(ctx context.Context, p *openAI, root string) ([]Balance, error) {
	var key struct {
		Data struct {
			Remaining *float64 `json:"limit_remaining"`
		} `json:"data"`
	}
	if err := getJSON(ctx, root+"/api/v1/key", p.headers(), &key); err != nil {
		return nil, err
	}
	if key.Data.Remaining != nil {
		return []Balance{{*key.Data.Remaining, UnitDollar}}, nil
	}
	var account struct {
		Data struct {
			Bought float64 `json:"total_credits"`
			Used   float64 `json:"total_usage"`
		} `json:"data"`
	}
	err := getJSON(ctx, root+"/api/v1/credits", p.headers(), &account)
	if _, refused := errors.AsType[*APIError](err); refused {
		return nil, ErrNoBalance
	}
	return []Balance{{account.Data.Bought - account.Data.Used, UnitDollar}}, err
}

// Balance 实现 Balancer。
func (p *breeze) Balance(ctx context.Context) ([]Balance, error) {
	var out struct {
		Balance float64 `json:"balance"`
	}
	err := getJSON(ctx, p.cfg.BaseURL+"/balance", p.headers(), &out)
	return []Balance{{out.Balance, UnitCredit}}, err
}
