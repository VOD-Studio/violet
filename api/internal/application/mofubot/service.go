package mofubot

import (
	"context"
	"net/http"
	"net/url"
	"reflect"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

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
	// Version 正在运行的版本，不含前导 v。比它新的版本还没有上线。
	Version string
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
	songs   SongLibrary
	audio   AudioFetcher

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

// WithSongs 在有人点歌时提供站点展示的歌。
func (s *Service) WithSongs(songs SongLibrary, audio AudioFetcher) *Service {
	s.songs, s.audio = songs, audio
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
	// IconURL 后面接上域名，就是回答里出现过的那个网站的图标。
	IconURL string `json:"icon_url"`
}

// Embed 尚未连接到 MofuBot 时返回 nil。
func (s *Service) Embed() *Embed {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.siteID == "" {
		return nil
	}
	return &Embed{SiteID: s.siteID, ScriptURL: s.cfg.PublicURL + "/widget.js", IconURL: s.cfg.PublicURL + "/v1/icons/"}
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
	if emojis, reactions, err := s.emojiCatalog(ctx); err != nil {
		// 少了表情不影响其他功能。
		log.Warn().Err(err).Msg("读取站点表情失败，MofuBot 暂时不使用它们")
	} else {
		site.Emojis = emojis
		if s.rooms != nil {
			s.rooms.SetReactionCatalog(reactions)
			site.Reactions = reactionLabels(reactions, maxReactionLabels)
		}
	}
	site.Songs = s.songs != nil
	site.Grants = s.rooms != nil && s.rooms.sites != nil
	site.Rooms = s.rooms != nil
	if s.rooms != nil {
		site.ChatCommands = DirectCommands()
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
			if event.Profile != nil && s.rooms != nil {
				s.rooms.Introduce(*event.Profile)
			}
			if event.Song != nil && s.songs != nil {
				want := *event.Song
				workers.Go(func() { s.provide(ctx, want) })
			}
			if event.Grants != nil && s.rooms != nil && s.rooms.sites != nil {
				want := *event.Grants
				workers.Go(func() { s.answerGrants(ctx, want) })
			}
			if event.Room != nil && s.rooms != nil {
				want := *event.Room
				workers.Go(func() { s.answerRoom(ctx, want) })
			}
			if event.Call == nil {
				continue
			}
			call := *event.Call
			// 调用只投递一次，取走后必须执行完并回传，不随连接中断而取消。
			detached := context.WithoutCancel(ctx)
			finish := func(result Result) error {
				send, cancel := context.WithTimeout(detached, 30*time.Second)
				defer cancel()
				return s.client.Finish(send, call.ID, result)
			}
			peer := call.Asker != nil && s.rooms != nil && strings.HasPrefix(call.Function, peerPrefix)
			// 同一群的两次申请不能相互覆盖。即使有人立刻答复，回执也要排在保存和报告卡片之后。
			if peer && s.rooms.incoming.push(call.Asker.RoomID, laneTask{drain: true, run: func(context.Context) error {
				return finish(s.Execute(detached, call))
			}}) {
				continue
			}
			slots <- struct{}{}
			workers.Go(func() {
				defer func() { <-slots }()
				var result Result
				if peer {
					result = failure("busy", "聊天室暂时无法接收请求，没有发起本次操作")
				} else {
					result = s.Execute(detached, call)
				}
				if err := finish(result); err != nil {
					log.Warn().Err(err).Str("function", call.Function).Msg("回传 MofuBot 调用结果失败")
				}
			})
		}
	}
}

func (s *Service) answerRoom(ctx context.Context, want RoomRequest) {
	if !want.ExpiresAt.IsZero() && !time.Now().Before(want.ExpiresAt) {
		return
	}
	base := context.WithoutCancel(ctx)
	checkCtx, cancel := context.WithTimeout(base, 10*time.Second)
	defer cancel()
	if !want.ExpiresAt.IsZero() {
		var deadlineCancel context.CancelFunc
		checkCtx, deadlineCancel = context.WithDeadline(checkCtx, want.ExpiresAt)
		defer deadlineCancel()
	}
	result := s.rooms.CheckAccess(checkCtx, want)
	if !want.ExpiresAt.IsZero() && !time.Now().Before(want.ExpiresAt) {
		return
	}
	sendCtx, sendCancel := context.WithTimeout(base, 10*time.Second)
	defer sendCancel()
	if !want.ExpiresAt.IsZero() {
		var sendDeadlineCancel context.CancelFunc
		sendCtx, sendDeadlineCancel = context.WithDeadline(sendCtx, want.ExpiresAt)
		defer sendDeadlineCancel()
	}
	if err := s.client.FinishRoom(sendCtx, want.ID, result); err != nil {
		log.Warn().Err(err).Str("room_id", want.RoomID).Msg("回传 MofuBot 聊天室成员核对结果失败")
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
	var registered []Release
	for {
		wait := syncInterval
		// 更新日志来自 GitHub，读不到时保留已经登记的，不影响内容核对。
		if list, err := s.releases(ctx); err != nil {
			if ctx.Err() == nil {
				log.Warn().Err(err).Msg("读取更新日志失败，稍后重试")
			}
		} else if len(list) > 0 && !reflect.DeepEqual(list, registered) {
			if err := s.client.SetReleases(ctx, list); err == nil {
				registered = list
			} else if ctx.Err() == nil {
				log.Warn().Err(err).Msg("向 MofuBot 登记更新日志失败，稍后重试")
			}
		}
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

// maxEmojis 是接入协议允许登记的表情数量。
const (
	maxEmojis         = 1000
	maxReactionLabels = 32
)

// emojis 返回站点公开的图片表情，不含用户的自定义表情。
func (s *Service) emojis(ctx context.Context) ([]string, error) {
	emojis, _, err := s.emojiCatalog(ctx)
	return emojis, err
}

// emojiCatalog 一次读取站内公开表情目录，分别生成正文可用表情与消息回应可用目录。
func (s *Service) emojiCatalog(ctx context.Context) ([]string, []ReactionEntry, error) {
	var groups []struct {
		Emojis []struct {
			ID          int32  `json:"id"`
			Name        string `json:"name"`
			Token       string `json:"token"`
			URL         string `json:"url"`
			TextContent string `json:"text_content"`
		} `json:"emojis"`
	}
	if _, _, err := s.get(ctx, "/emojis", nil, &groups); err != nil {
		return nil, nil, err
	}
	var out []string
	var reactions []ReactionEntry
	seen := map[string]bool{}
	seenReaction := map[string]bool{}
	for _, g := range groups {
		for _, e := range g.Emojis {
			if e.URL != "" && e.Token != "" && len(e.Token) <= 100 && !strings.ContainsFunc(e.Token, unicode.IsSpace) && !seen[e.Token] {
				seen[e.Token] = true
				if len(out) < maxEmojis {
					out = append(out, e.Token)
				}
			}
			if e.ID <= 0 {
				continue
			}
			label := reactionCandidateLabel(e.TextContent, e.Token, e.Name)
			if label == "" || seenReaction[label] {
				continue
			}
			seenReaction[label] = true
			reactions = append(reactions, ReactionEntry{
				EmojiID:     e.ID,
				Label:       label,
				Name:        strings.TrimSpace(e.Name),
				Token:       strings.TrimSpace(e.Token),
				TextContent: strings.TrimSpace(e.TextContent),
			})
		}
	}
	return out, reactions, nil
}

func sleep(ctx context.Context, d time.Duration) {
	select {
	case <-ctx.Done():
	case <-time.After(d):
	}
}
