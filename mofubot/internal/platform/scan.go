package platform

import (
	"context"
	"fmt"
	"sync"
	"time"

	"github.com/VOD-Studio/mofubot/internal/store"
)

// login 是一次进行中的扫码接入。
type login struct {
	mu      sync.Mutex
	flow    *weixinLogin
	siteID  string
	account string
	started time.Time
	// view 是接入成功的账号，重复查询时直接返回。
	view *View
}

const loginLife = 10 * time.Minute

// Scan 是扫码接入的进展。
type Scan struct {
	ID string `json:"id"`
	// Image 是要显示成二维码的内容，只在开始时返回。
	Image    string `json:"image,omitempty"`
	State    string `json:"state"`
	Platform *View  `json:"platform,omitempty"`
}

// StartScan 开始扫码接入。account 不为空时给已有的账号重新授权。
func (s *Service) StartScan(ctx context.Context, siteID, account string) (*Scan, error) {
	if _, err := s.Sites.Get(ctx, siteID); err != nil {
		return nil, err
	}
	if account != "" {
		a, err := s.account(ctx, siteID, account)
		if err != nil {
			return nil, err
		}
		if !kind(a.Kind).Scan {
			return nil, fmt.Errorf("%w: 这个平台不需要扫码", ErrInvalid)
		}
	}
	flow, err := startWeixin(ctx, s.WeixinURL)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrRefused, err)
	}
	id := store.NewID("scan")
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.logins == nil {
		s.logins = map[string]*login{}
	}
	for k, l := range s.logins {
		if time.Since(l.started) > loginLife {
			delete(s.logins, k)
		}
	}
	s.logins[id] = &login{flow: flow, siteID: siteID, account: account, started: time.Now()}
	return &Scan{ID: id, Image: flow.Image, State: loginWaiting}, nil
}

// PollScan 查询扫码的进展，code 是手机上显示的数字，不需要时为空。没有进展时会等一会儿才返回。
func (s *Service) PollScan(ctx context.Context, siteID, id, code string) (*Scan, error) {
	s.mu.Lock()
	l := s.logins[id]
	s.mu.Unlock()
	if l == nil || l.siteID != siteID || time.Since(l.started) > loginLife {
		return &Scan{ID: id, State: loginExpired}, nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.view != nil {
		return &Scan{ID: id, State: loginDone, Platform: l.view}, nil
	}
	state, config, err := l.flow.poll(ctx, code)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrRefused, err)
	}
	if state != loginDone {
		return &Scan{ID: id, State: state}, nil
	}
	// 授权只会给出一次，浏览器断开也要保存下来。
	ctx = context.WithoutCancel(ctx)
	a := Account{ID: store.NewID("pf"), SiteID: siteID, Kind: "weixin", Name: "微信", Enabled: true, Direct: DirectAll}
	existing, err := s.accounts(ctx, `p.site_id = ? AND p.kind = 'weixin'`, siteID)
	if err != nil {
		return nil, err
	}
	for _, v := range existing {
		// 同一个微信再次扫码时更新原来的账号。
		if v.ID == l.account || (l.account == "" && v.Config["account"] == config["account"] && config["account"] != "") {
			a = v
			a.Enabled = true
		}
	}
	a.Config = config
	if l.view, err = s.write(ctx, a, true); err != nil {
		return nil, err
	}
	return &Scan{ID: id, State: loginDone, Platform: l.view}, nil
}
