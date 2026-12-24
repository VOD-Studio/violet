// Package shop 是一家虚构植物店，演示网站如何接入 MofuBot。
//
// 它有商品和养护指南两类公开内容，订单只有本人可见，因此订单不推送，
// 而是登记成查询功能，由网站按调用者的身份返回。
package shop

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/VOD-Studio/mofubot/protocol"
	mofubot "github.com/VOD-Studio/mofubot/sdk/go"
)

// Plant 是店里的一种商品。
type Plant struct {
	SKU, Name, Care string
	Price, Stock    int
}

// Order 是一张订单。
type Order struct {
	ID       string `json:"id"`
	Customer string `json:"-"`
	SKU      string `json:"sku"`
	Quantity int    `json:"quantity"`
}

type pendingOrder struct {
	callID, customer string
	order            Order
	expires          time.Time
}

// Shop 保存店铺数据并处理 MofuBot 的调用。
type Shop struct {
	URL string
	// OnChat 接收 MofuBot 在聊天室里的发言，需要在 Connect 之前设置。
	OnChat func(context.Context, protocol.ChatOutgoing) error
	// OnProfile 在 MofuBot 换了人设后更换聊天账号的资料，需要在 Connect 之前设置。
	OnProfile func(context.Context, protocol.Profile) error
	// OnAsk 处理聊天室里的代办请求，需要在 Connect 之前设置。留空表示不支持。
	OnAsk func(context.Context, protocol.Call, protocol.Function) error
	// OnSong 在有人点歌时提供原曲，需要在 Connect 之前设置。留空表示不提供。
	OnSong func(context.Context, protocol.SongRequest) (*protocol.SongResult, error)

	mu      sync.Mutex
	plants  []Plant
	carts   map[string]map[string]int
	orders  []Order
	pending map[string]pendingOrder
	bot     *mofubot.Client
}

// New 创建带有示例数据的店铺。
func New(url string) *Shop {
	return &Shop{URL: url, carts: map[string]map[string]int{}, pending: map[string]pendingOrder{}, plants: []Plant{
		{"monstera", "龟背竹", "喜欢明亮的散射光，土干透再浇水，冬天减少浇水。", 128, 6},
		{"snake", "虎尾兰", "耐阴耐旱，两到三周浇一次水，积水容易烂根。", 59, 20},
		{"calathea", "孔雀竹芋", "喜湿润，避免阳光直射，叶片卷曲说明空气太干。", 88, 0},
	}}
}

// Connect 登记功能并返回可运行的 MofuBot 客户端。
func (s *Shop) Connect(endpoint, siteKey string, key ed25519.PrivateKey) (*mofubot.Client, error) {
	c, err := mofubot.New(mofubot.Options{
		Endpoint: endpoint, SiteKey: siteKey, IdentityKey: key, Source: s, OnChat: s.OnChat, OnProfile: s.OnProfile, OnAsk: s.OnAsk, OnSong: s.OnSong,
		Site: protocol.Hello{Name: "半亩植物店", URL: s.URL, Description: "卖室内绿植，也教人养护。", Locale: "zh-CN", Origins: []string{s.URL}},
	})
	if err != nil {
		return nil, err
	}
	s.bot = c
	object := func(properties string, required ...string) json.RawMessage {
		req, _ := json.Marshal(required)
		if required == nil {
			req = []byte("[]")
		}
		return json.RawMessage(`{"type":"object","properties":{` + properties + `},"required":` + string(req) + `}`)
	}
	return c, errors.Join(
		c.Handle(protocol.Function{Name: "list_stock", Title: "查询库存", Description: "列出全部植物的价格与库存", Risk: protocol.RiskRead, Public: true}, s.listStock),
		c.Handle(protocol.Function{Name: "add_to_cart", Title: "加入购物车", Description: "把植物加入当前用户的购物车", Risk: protocol.RiskWrite,
			Parameters: object(`"sku":{"type":"string"},"quantity":{"type":"integer","minimum":1}`, "sku", "quantity")}, s.addToCart),
		c.Handle(protocol.Function{Name: "my_orders", Title: "我的订单", Description: "列出当前用户自己的订单", Risk: protocol.RiskRead}, s.myOrders),
		c.Handle(protocol.Function{Name: "place_order", Title: "下单", Description: "为当前用户下单并扣减库存", Risk: protocol.RiskConfirm,
			Parameters: object(`"sku":{"type":"string"},"quantity":{"type":"integer","minimum":1}`, "sku", "quantity")}, s.placeOrder),
		c.RegisterPage(protocol.Function{Name: "open_page", Title: "打开页面", Description: "在当前标签页打开站内页面", Risk: protocol.RiskRead, Public: true,
			Parameters: object(`"path":{"type":"string","description":"以 / 开头的站内路径"}`, "path")}),
	)
}

func (p Plant) document(url string) protocol.Document {
	sum := sha256.Sum256(fmt.Appendf(nil, "%s\x00%s\x00%d", p.Name, p.Care, p.Price))
	return protocol.Document{ID: "plant:" + p.SKU, Type: "plant", TypeLabel: "植物", Title: p.Name, Body: p.Care,
		URL: url + "/plants/" + p.SKU, UpdatedAt: time.Unix(1_800_000_000, 0).UTC(), Revision: hex.EncodeToString(sum[:8])}
}

// Manifest 实现 mofubot.Source。
func (s *Shop) Manifest(context.Context) ([]protocol.ManifestEntry, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]protocol.ManifestEntry, 0, len(s.plants))
	for _, p := range s.plants {
		d := p.document(s.URL)
		out = append(out, protocol.ManifestEntry{ID: d.ID, Revision: d.Revision})
	}
	return out, nil
}

// Documents 实现 mofubot.Source。
func (s *Shop) Documents(_ context.Context, ids []string) ([]protocol.Document, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []protocol.Document
	for _, p := range s.plants {
		if slices.Contains(ids, "plant:"+p.SKU) {
			out = append(out, p.document(s.URL))
		}
	}
	return out, nil
}

func (s *Shop) listStock(context.Context, mofubot.Caller, json.RawMessage) (any, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	type row struct {
		SKU   string `json:"sku"`
		Name  string `json:"name"`
		Price int    `json:"price"`
		Stock int    `json:"stock"`
	}
	rows := make([]row, 0, len(s.plants))
	for _, p := range s.plants {
		rows = append(rows, row{p.SKU, p.Name, p.Price, p.Stock})
	}
	return rows, nil
}

type line struct {
	SKU      string `json:"sku"`
	Quantity int    `json:"quantity"`
}

func (s *Shop) parse(args json.RawMessage) (line, *Plant, error) {
	var in line
	if err := json.Unmarshal(args, &in); err != nil || in.Quantity < 1 {
		return in, nil, &protocol.Error{Code: "invalid_arguments", Message: "需要 sku 和大于 0 的 quantity"}
	}
	for i := range s.plants {
		if s.plants[i].SKU == in.SKU {
			return in, &s.plants[i], nil
		}
	}
	return in, nil, &protocol.Error{Code: "not_found", Message: "没有这种植物"}
}

func (s *Shop) addToCart(_ context.Context, caller mofubot.Caller, args json.RawMessage) (any, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	in, _, err := s.parse(args)
	if err != nil {
		return nil, err
	}
	cart := s.carts[caller.User.Subject]
	if cart == nil {
		cart = map[string]int{}
		s.carts[caller.User.Subject] = cart
	}
	cart[in.SKU] += in.Quantity
	return cart, nil
}

func (s *Shop) myOrders(_ context.Context, caller mofubot.Caller, _ json.RawMessage) (any, error) {
	return s.Orders(caller.User.Subject), nil
}

// Orders 返回某位顾客的订单。
func (s *Shop) Orders(customer string) []Order {
	s.mu.Lock()
	defer s.mu.Unlock()
	mine := []Order{}
	for _, o := range s.orders {
		if o.Customer == customer {
			mine = append(mine, o)
		}
	}
	return mine
}

func (s *Shop) placeOrder(_ context.Context, caller mofubot.Caller, args json.RawMessage) (any, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	in, plant, err := s.parse(args)
	if err != nil {
		return nil, err
	}
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	id := hex.EncodeToString(b)
	expires := time.Now().Add(5 * time.Minute)
	// 保存的是解析后的参数，确认后只会执行这一份，之后无法再改动。
	s.pending[id] = pendingOrder{callID: caller.CallID, customer: caller.User.Subject, expires: expires,
		order: Order{ID: id[:8], Customer: caller.User.Subject, SKU: in.SKU, Quantity: in.Quantity}}
	return nil, &mofubot.ConfirmationRequired{Confirmation: protocol.Confirmation{
		ID: id, Title: "确认下单", Summary: "下单后会立即扣减库存。", ExpiresAt: expires,
		Details: []protocol.ConfirmationDetail{{Label: "商品", Value: plant.Name}, {Label: "数量", Value: fmt.Sprint(in.Quantity)}, {Label: "合计", Value: fmt.Sprintf("¥%d", plant.Price*in.Quantity)}},
	}}
}

// Decide 处理用户在页面上的确认，customer 来自网站自己的登录状态。
func (s *Shop) Decide(ctx context.Context, customer, confirmationID string, approve bool) error {
	s.mu.Lock()
	p, ok := s.pending[confirmationID]
	if !ok || p.customer != customer || time.Now().After(p.expires) {
		s.mu.Unlock()
		return errors.New("确认不存在、已过期或不属于当前用户")
	}
	delete(s.pending, confirmationID)
	if !approve {
		s.mu.Unlock()
		return s.bot.Reject(ctx, p.callID)
	}
	var failed error
	for i := range s.plants {
		if s.plants[i].SKU != p.order.SKU {
			continue
		}
		if s.plants[i].Stock < p.order.Quantity {
			failed = &protocol.Error{Code: "out_of_stock", Message: s.plants[i].Name + "库存不足"}
			break
		}
		s.plants[i].Stock -= p.order.Quantity
		s.orders = append(s.orders, p.order)
	}
	s.mu.Unlock()
	return s.bot.Complete(ctx, p.callID, p.order, failed)
}

// Rename 修改植物名称并推送变更，演示增量同步。
func (s *Shop) Rename(ctx context.Context, sku, name string) error {
	s.mu.Lock()
	var doc protocol.Document
	for i := range s.plants {
		if s.plants[i].SKU == sku {
			s.plants[i].Name = strings.TrimSpace(name)
			doc = s.plants[i].document(s.URL)
		}
	}
	s.mu.Unlock()
	return s.bot.Push(ctx, doc)
}
