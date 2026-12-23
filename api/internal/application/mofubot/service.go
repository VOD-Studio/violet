package mofubot

import (
	"context"
	"net/http"
	"net/url"
	"slices"
	"sync"
	"time"

	"github.com/rs/zerolog/log"

	domain "violet-api/internal/domain/mofubot"
)

const (
	syncInterval = 10 * time.Minute
	// syncDelay 合并短时间内的多次内容变更。
	syncDelay = 3 * time.Second
	// setupInterval 站点可能稍后才填写 LLM 设置，因此隔一会儿再看一次。
	setupInterval = time.Minute
	concurrency   = 8
)

// Config 连接 MofuBot 所需的本站信息。
type Config struct {
	// Secret 派生身份签名私钥，不能与站点密钥相同。
	Secret []byte
	// Origins 允许嵌入聊天窗口的页面来源。
	Origins []string
	// PublicURL 浏览器访问 MofuBot 的地址。
	PublicURL string
}

// Service 维持与 MofuBot 的连接，并处理身份、调用与确认。
type Service struct {
	cfg        Config
	client     Client
	store      Store
	dispatcher Dispatcher
	signer     signer
	catalog    []domain.Function
	functions  map[string]domain.Function
	// readers 按路径模板索引的详情查询，用于在确认卡片上显示对象名称。
	readers map[string]domain.Function
	now     func() time.Time
	changed chan struct{}
	rooms   *Rooms
	setup   func(context.Context) (done bool, err error)

	mu     sync.RWMutex
	siteID string
}

func NewService(cfg Config, client Client, store Store, dispatcher Dispatcher, catalog []domain.Function) *Service {
	s := &Service{
		cfg: cfg, client: client, store: store, dispatcher: dispatcher, signer: newSigner(cfg.Secret), catalog: catalog,
		functions: map[string]domain.Function{}, readers: map[string]domain.Function{}, now: time.Now, changed: make(chan struct{}, 1),
	}
	for _, f := range catalog {
		s.functions[f.Name] = f
		if f.Method == http.MethodGet && !f.Access.NeedsConfirmation() {
			s.readers[f.Path] = f
		}
	}
	return s
}

// WithRooms 接入聊天室与推文评论区。
func (s *Service) WithRooms(rooms *Rooms) *Service {
	s.rooms = rooms
	return s
}

// WithSetup 在连接后反复调用 setup 完成首次配置，直到它返回 true。
func (s *Service) WithSetup(setup func(context.Context) (done bool, err error)) *Service {
	s.setup = setup
	return s
}

// Embed 页面加载聊天窗口所需的信息。
type Embed struct {
	SiteID    string `json:"site_id"`
	ScriptURL string `json:"script_url"`
}

// Embed 尚未连接到 MofuBot 时返回 nil。
func (s *Service) Embed() *Embed {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.siteID == "" {
		return nil
	}
	return &Embed{SiteID: s.siteID, ScriptURL: s.cfg.PublicURL + "/widget.js"}
}

// SignIdentity 为当前登录会话签发短期身份。
func (s *Service) SignIdentity(ctx context.Context, user User, sessionID, clientIP, userAgent string) (string, error) {
	grant := domain.Grant{ID: randomID(), SessionID: sessionID, UserID: user.ID, ClientIP: clientIP, UserAgent: userAgent}
	if err := s.store.SaveGrant(ctx, grant, identityTTL); err != nil {
		return "", err
	}
	return s.signer.sign(user, grant.ID, s.now()), nil
}

// SessionsEnded 在登录会话结束后撤销由它们签发的身份，不阻塞调用方。
// MofuBot 暂时不可用时一直重试到这些身份自然过期。
func (s *Service) SessionsEnded(userID string, sessionIDs []string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), identityTTL)
		defer cancel()
		for backoff := time.Second; ; backoff = min(backoff*2, time.Minute) {
			err := s.revoke(ctx, userID, sessionIDs)
			if err == nil {
				return
			}
			log.Warn().Err(err).Dur("retry_in", backoff).Msg("撤销 MofuBot 用户身份失败")
			sleep(ctx, backoff)
			if ctx.Err() != nil {
				return
			}
		}
	}()
}

func (s *Service) revoke(ctx context.Context, userID string, sessionIDs []string) error {
	grants, err := s.store.UserGrants(ctx, userID)
	if err != nil {
		return err
	}
	var ids []string
	for _, grant := range grants {
		if slices.Contains(sessionIDs, grant.SessionID) {
			ids = append(ids, grant.ID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	if err := s.client.RevokeIdentities(ctx, ids); err != nil {
		return err
	}
	return s.store.DeleteGrants(ctx, userID, ids)
}

// ContentChanged 通知公开内容可能变化，可以频繁调用。
func (s *Service) ContentChanged() {
	select {
	case s.changed <- struct{}{}:
	default:
	}
}

// Run 保持连接直到 ctx 结束。MofuBot 不可用时退避重试，不影响网站其他功能。
func (s *Service) Run(ctx context.Context) {
	var workers sync.WaitGroup
	defer workers.Wait()
	if s.rooms != nil {
		workers.Go(func() { s.rooms.run(ctx) })
	}
	backoff := time.Second
	for ctx.Err() == nil {
		err := s.session(ctx, &workers, func() { backoff = time.Second })
		if ctx.Err() != nil {
			return
		}
		log.Warn().Err(err).Dur("retry_in", backoff).Msg("MofuBot 连接中断，稍后重试")
		sleep(ctx, backoff)
		backoff = min(backoff*2, time.Minute)
	}
}

func (s *Service) session(ctx context.Context, workers *sync.WaitGroup, healthy func()) error {
	site, err := s.describeSite(ctx)
	if err != nil {
		return err
	}
	siteID, err := s.client.Connect(ctx, *site, s.catalog)
	if err != nil {
		return err
	}
	s.mu.Lock()
	s.siteID = siteID
	s.mu.Unlock()
	log.Info().Str("site_id", siteID).Int("functions", len(s.catalog)).Msg("已连接 MofuBot")

	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	workers.Go(func() { s.syncLoop(ctx) })
	if s.setup != nil {
		workers.Go(func() { s.setupLoop(ctx) })
	}
	slots := make(chan struct{}, concurrency)
	for {
		events, err := s.client.Poll(ctx)
		if err != nil {
			return err
		}
		healthy()
		for _, event := range events {
			if event.Chat != nil && s.rooms != nil {
				// 同一次回复会分成几条，必须按顺序发出。
				s.rooms.Deliver(*event.Chat)
			}
			if event.Call == nil {
				continue
			}
			call := *event.Call
			slots <- struct{}{}
			// 调用只投递一次，取走后必须执行完并回传，不随连接中断而取消。
			detached := context.WithoutCancel(ctx)
			workers.Go(func() {
				defer func() { <-slots }()
				result := s.Execute(detached, call)
				send, cancel := context.WithTimeout(detached, 30*time.Second)
				defer cancel()
				if err := s.client.Finish(send, call.ID, result); err != nil {
					log.Warn().Err(err).Str("function", call.Function).Msg("回传 MofuBot 调用结果失败")
				}
			})
		}
	}
}

func (s *Service) setupLoop(ctx context.Context) {
	for ctx.Err() == nil {
		done, err := s.setup(ctx)
		if err != nil && ctx.Err() == nil {
			log.Warn().Err(err).Msg("自动配置 MofuBot 的模型失败，稍后重试")
		}
		if done {
			return
		}
		sleep(ctx, setupInterval)
	}
}

func (s *Service) syncLoop(ctx context.Context) {
	for {
		wait := syncInterval
		if err := s.Sync(ctx); err != nil {
			if ctx.Err() != nil {
				return
			}
			log.Warn().Err(err).Msg("MofuBot 内容核对失败")
			wait = time.Minute
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		case <-s.changed:
			sleep(ctx, syncDelay)
			select { // 等待期间的变更已包含在这次核对中
			case <-s.changed:
			default:
			}
		}
	}
}

func (s *Service) describeSite(ctx context.Context) (*Site, error) {
	settings, err := s.settings(ctx)
	if err != nil {
		return nil, err
	}
	site := &Site{Name: settings.Name, URL: settings.URL, Description: settings.Bio, Origins: s.cfg.Origins, KeyID: s.signer.id, PublicKey: s.signer.public()}
	if u, err := url.Parse(settings.URL); err == nil && u.Host != "" {
		if origin := u.Scheme + "://" + u.Host; !slices.Contains(site.Origins, origin) {
			site.Origins = append([]string{origin}, site.Origins...)
		}
	} else if len(s.cfg.Origins) > 0 {
		site.URL = s.cfg.Origins[0]
	}
	return site, nil
}

func sleep(ctx context.Context, d time.Duration) {
	select {
	case <-ctx.Done():
	case <-time.After(d):
	}
}
