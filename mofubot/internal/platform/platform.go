// Package platform 让 MofuBot 用同一个人设出现在网站以外的聊天平台上。
//
// 每个平台只实现收发消息的 adapter。人设、记忆、发言方式和权限都由 chat 处理，与网站的聊天室相同。
package platform

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"reflect"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/VOD-Studio/mofubot/internal/broker"
	"github.com/VOD-Studio/mofubot/internal/chat"
	"github.com/VOD-Studio/mofubot/internal/memory"
	"github.com/VOD-Studio/mofubot/internal/secret"
	"github.com/VOD-Studio/mofubot/internal/site"
	"github.com/VOD-Studio/mofubot/internal/store"
	"github.com/VOD-Studio/mofubot/protocol"
)

// ErrInvalid 表示平台设置不合法。
var ErrInvalid = errors.New("平台设置无效")

// ErrRefused 表示平台拒绝了请求，说明可以直接给管理员看。
var ErrRefused = errors.New("平台没有接受")

// keep 是读取设置时密钥的占位，原样提交表示不修改。
const keep = "••••••"

// 谁可以私聊。
const (
	DirectAll = "all"
	// DirectLinked 只回复绑定了网站账号的人。
	DirectLinked = "linked"
	DirectNone   = "none"
)

// Field 是接入一个平台要填写的一项。
type Field struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Help  string `json:"help"`
	// Secret 的内容保存后不再显示。
	Secret   bool `json:"secret"`
	Optional bool `json:"optional"`
}

// Kind 是一种可以接入的平台。
type Kind struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Help  string `json:"help"`
	// Steps 是接入前在平台上要做的事。
	Steps  []string `json:"steps"`
	Fields []Field  `json:"fields"`
	// Scan 表示用手机扫码接入，不需要填写。
	Scan bool `json:"scan"`
	// Key 表示由 MofuBot 生成密钥，交给外部程序使用。
	Key       bool      `json:"key"`
	Abilities abilities `json:"abilities"`

	open func(s *Service, a Account) adapter
}

var kinds = []Kind{
	{ID: "telegram", Label: "Telegram", Help: "私聊和群聊都可以用，不需要公网地址。",
		Steps: []string{"在 Telegram 里找 @BotFather，发送 /newbot 创建机器人", "把它给出的令牌填在下面"},
		Fields: []Field{
			{ID: "token", Label: "机器人令牌", Help: "形如 123456:ABC-DEF", Secret: true},
			{ID: "base_url", Label: "接口地址", Help: "服务器不能直接访问 Telegram 时，填写你的反向代理地址", Optional: true},
		},
		open: func(_ *Service, a Account) adapter { return newTelegram(a.Config) }},
	{ID: "qq", Label: "QQ", Help: "使用 QQ 开放平台的官方机器人。",
		Steps: []string{"在 q.qq.com 注册并创建机器人，申请群聊和单聊权限", "在「开发设置」里把服务器地址加入 IP 白名单", "复制 AppID 和 AppSecret 填在下面"},
		Fields: []Field{
			{ID: "app_id", Label: "AppID"},
			{ID: "app_secret", Label: "AppSecret", Secret: true},
		},
		open: func(_ *Service, a Account) adapter { return newQQ(a.Config) }},
	{ID: "weixin", Label: "微信", Help: "用微信扫码授权，只支持私聊。", Steps: []string{}, Fields: []Field{}, Scan: true,
		open: func(s *Service, a Account) adapter { return newWeixin(a.Config, s.Version) }},
	{ID: "api", Label: "对外接口", Help: "让自己写的程序或其他聊天软件的机器人用密钥收发消息。", Steps: []string{}, Fields: []Field{}, Key: true,
		open: func(s *Service, a Account) adapter { return &api{id: a.ID, broker: s.Broker} }},
}

// Kinds 列出可以接入的平台。
func Kinds() []Kind {
	list := slices.Clone(kinds)
	for i := range list {
		list[i].Abilities = list[i].open(&Service{}, Account{}).abilities()
	}
	return list
}

func kind(id string) *Kind {
	if i := slices.IndexFunc(kinds, func(k Kind) bool { return k.ID == id }); i >= 0 {
		return &kinds[i]
	}
	return nil
}

// Account 是一个平台账号。
type Account struct {
	ID     string `json:"id"`
	SiteID string `json:"site_id"`
	Kind   string `json:"kind"`
	// Name 由管理员填写，用来区分同一平台的多个账号。
	Name    string `json:"name"`
	Enabled bool   `json:"enabled"`
	// Direct 是谁可以私聊。
	Direct string `json:"direct"`
	Groups bool   `json:"groups"`
	// Config 的含义由平台决定，读取时密钥已经隐去。
	Config    map[string]string `json:"config"`
	CreatedAt time.Time         `json:"created_at"`
}

// 连接情况。
const (
	stateOff        = "off"
	stateConnecting = "connecting"
	stateOnline     = "online"
	stateError      = "error"
)

// Status 是账号的连接情况。
type Status struct {
	State string `json:"state"`
	// Name 是它在平台上的名字。
	Name string `json:"name"`
	Hint string `json:"hint"`
	// Error 是最近一次断开的原因，连上之后清空。
	Error string `json:"error"`
}

// View 是后台看到的平台账号。
type View struct {
	Account
	Status Status `json:"status"`
	Links  []Link `json:"links"`
}

// running 是一个正在使用的账号。
type running struct {
	adapter adapter
	cancel  context.CancelFunc
	done    chan struct{}

	mu      sync.Mutex
	account Account
	status  Status
	// told 记录提醒过谁去绑定，避免每句话都提醒。
	told map[string]time.Time
}

func (r *running) view() (Account, Status) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.account, r.status
}

// Service 管理平台账号，并把消息交给 chat。
type Service struct {
	DB     *store.DB
	Box    *secret.Box
	Sites  *site.Service
	Chat   *chat.Service
	Memory *memory.Service
	// Broker 只用于对外接口的消息队列，以账号编号区分。
	Broker  *broker.Broker
	Version string
	// WeixinURL 覆盖微信扫码接口的地址，默认使用官方的。
	WeixinURL string
	// Backoff 是第一次重连前的等待时间，默认 2 秒。
	Backoff time.Duration

	// reloading 保证同时只有一次启停。
	reloading sync.Mutex
	mu        sync.Mutex
	ctx       context.Context
	running   map[string]*running
	codes     map[string]code
	logins    map[string]*login
}

var _ chat.Outlet = (*Service)(nil)

// Run 连接全部启用的平台，直到 ctx 取消。
func (s *Service) Run(ctx context.Context) {
	s.mu.Lock()
	s.ctx = ctx
	s.mu.Unlock()
	if err := s.Reload(ctx); err != nil {
		slog.Error("连接聊天平台失败", "error", err)
	}
	<-ctx.Done()
	s.mu.Lock()
	list := slices.Collect(maps.Values(s.running))
	s.mu.Unlock()
	for _, r := range list {
		<-r.done
	}
}

// Reload 按当前设置启动、停止或重启平台账号。网站停用或删除之后也要调用。
func (s *Service) Reload(ctx context.Context) error {
	s.reloading.Lock()
	defer s.reloading.Unlock()
	list, err := s.accounts(ctx, `p.enabled = 1 AND EXISTS (SELECT 1 FROM sites WHERE id = p.site_id AND enabled = 1)`)
	if err != nil {
		return err
	}
	wanted := map[string]Account{}
	for _, a := range list {
		wanted[a.ID] = a
	}
	s.mu.Lock()
	root := s.ctx
	var stopped []*running
	for id, r := range s.running {
		now, _ := r.view()
		if a, ok := wanted[id]; ok && reflect.DeepEqual(a.Config, now.Config) {
			r.mu.Lock()
			r.account = a // 名称和权限不影响连接
			r.mu.Unlock()
			delete(wanted, id)
			continue
		}
		r.cancel()
		stopped = append(stopped, r)
		delete(s.running, id)
	}
	s.mu.Unlock()
	for _, r := range stopped {
		<-r.done // 同一个账号不能有两个连接
	}
	if root == nil {
		return nil // 还没有开始运行
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.running == nil {
		s.running = map[string]*running{}
	}
	for id, a := range wanted {
		runCtx, cancel := context.WithCancel(root)
		r := &running{adapter: kind(a.Kind).open(s, a), cancel: cancel, done: make(chan struct{}), account: a, status: Status{State: stateConnecting}, told: map[string]time.Time{}}
		s.running[id] = r
		go func() {
			defer close(r.done)
			s.maintain(runCtx, r)
		}()
	}
	return nil
}

const (
	firstBackoff = 2 * time.Second
	maxBackoff   = 5 * time.Minute
)

// maintain 保持一个账号的连接，断开后逐渐拉长间隔重试。各账号互不影响。
func (s *Service) maintain(ctx context.Context, r *running) {
	first := s.Backoff
	if first <= 0 {
		first = firstBackoff
	}
	backoff := first
	for ctx.Err() == nil {
		connected := time.Time{}
		err := s.connect(ctx, r, func() { connected = time.Now() })
		if ctx.Err() != nil {
			return
		}
		if err == nil {
			err = errors.New("连接已经断开")
		}
		if !connected.IsZero() && time.Since(connected) > time.Minute {
			backoff = first
		}
		delay := backoff
		if _, ok := errors.AsType[permanentError](err); ok {
			delay = maxBackoff
		}
		backoff = min(backoff*2, maxBackoff)
		account, _ := r.view()
		slog.Warn("聊天平台断开，稍后重连", "platform", account.Kind, "name", account.Name, "error", err, "delay", delay)
		r.mu.Lock()
		r.status.State, r.status.Error = stateError, clip(err.Error(), 300)
		r.mu.Unlock()
		wait(ctx, delay)
	}
}

func (s *Service) connect(ctx context.Context, r *running, connected func()) (err error) {
	defer func() {
		// 平台返回的内容不可信，一个平台出错不能影响其他平台和网站。
		if v := recover(); v != nil {
			err = fmt.Errorf("处理平台消息时崩溃: %v", v)
		}
	}()
	account, _ := r.view()
	state, err := s.state(ctx, account.ID)
	if err != nil {
		return err
	}
	return r.adapter.run(ctx, host{
		state: state,
		ready: func(name, hint string) {
			connected()
			r.mu.Lock()
			defer r.mu.Unlock()
			r.status.State, r.status.Error = stateOnline, ""
			if name != "" || hint != "" {
				r.status.Name, r.status.Hint = name, hint
			}
		},
		save: func(v any) {
			if err := s.saveState(ctx, account.ID, v); err != nil && ctx.Err() == nil {
				slog.Warn("保存平台状态失败", "platform", account.Kind, "error", err)
			}
		},
		receive: func(ctx context.Context, in protocol.ChatIncoming) error { return s.receive(ctx, r, in) },
	})
}

func (s *Service) state(ctx context.Context, id string) (json.RawMessage, error) {
	var sealed string
	if err := s.DB.Read.QueryRowContext(ctx, `SELECT state FROM platforms WHERE id = ?`, id).Scan(&sealed); err != nil || sealed == "" {
		return nil, err
	}
	raw, err := s.Box.Open(sealed)
	return json.RawMessage(raw), err
}

func (s *Service) saveState(ctx context.Context, id string, v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	_, err = s.DB.Write.ExecContext(ctx, `UPDATE platforms SET state = ? WHERE id = ?`, s.Box.Seal(string(raw)), id)
	return err
}

func roomID(account, room string) string { return chat.ExternalPrefix + account + ":" + room }

func (s *Service) find(id string) (r *running, room string) {
	account, room, _ := strings.Cut(strings.TrimPrefix(id, chat.ExternalPrefix), ":")
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.running[account], room
}

const maxText = 8000

// receive 把平台上的一条消息交给 chat。
func (s *Service) receive(ctx context.Context, r *running, in protocol.ChatIncoming) error {
	account, _ := r.view()
	room, person := in.Room.ID, in.Message.Sender.ID
	if room == "" || (person == "" && !in.Message.Deleted) {
		return fmt.Errorf("%w: 需要聊天室和发言者的编号", ErrInvalid)
	}
	if !in.Message.Deleted && !in.Message.Sender.Automated {
		if handled, err := s.command(ctx, r, account, in); handled || err != nil {
			return err
		}
		if !in.Room.Direct && !account.Groups {
			return nil
		}
		if in.Room.Direct && account.Direct != DirectAll {
			if account.Direct == DirectNone {
				return nil
			}
			owner, err := s.owner(ctx, account.ID, person)
			if err != nil {
				return err
			}
			if owner == "" {
				s.invite(ctx, r, room, person)
				return nil
			}
		}
	}
	in.Room.ID, in.Room.Comments = roomID(account.ID, room), false
	in.Room.Name = clip(in.Room.Name, 80)
	// 不同平台的编号可能相同，加上平台避免认成同一个人。
	in.Message.Sender = protocol.ChatSender{ID: account.Kind + ":" + person, Name: clip(in.Message.Sender.Name, 80), Automated: in.Message.Sender.Automated}
	if in.Message.Sender.Name == "" {
		in.Message.Sender.Name = "用户 " + tail(person)
	}
	in.Message.Text = clip(in.Message.Text, maxText)
	current, err := s.Sites.Get(ctx, account.SiteID)
	if err != nil {
		return err
	}
	if err := s.Chat.Receive(ctx, current, in); err != nil {
		if errors.Is(err, chat.ErrInvalid) && account.Kind != "api" {
			// 再领取一次也还是这样，略过它才能收到后面的。
			slog.Warn("略过无法处理的平台消息", "platform", account.Kind, "error", err)
			return nil
		}
		return err
	}
	return nil
}

// Reach 见 chat.Outlet。
func (s *Service) Reach(id string) chat.Reach {
	r, room := s.find(id)
	if r == nil {
		account, _, _ := strings.Cut(strings.TrimPrefix(id, chat.ExternalPrefix), ":")
		var kindID, name string
		if err := s.DB.Read.QueryRow(`SELECT kind, name FROM platforms WHERE id = ?`, account).Scan(&kindID, &name); err != nil {
			return chat.Reach{Platform: "其他平台"}
		}
		return chat.Reach{Platform: label(Account{Kind: kindID, Name: name})}
	}
	account, status := r.view()
	can := r.adapter.abilities()
	return chat.Reach{Platform: label(account), Online: status.State == stateOnline && r.adapter.reachable(room), Pictures: can.Pictures, Voice: can.Voice}
}

// label 是告诉模型和后台的平台名称。对外接口用管理员取的名字，它说明了消息从哪里来。
func label(a Account) string {
	if k := kind(a.Kind); k != nil && !k.Key {
		return k.Label
	}
	return a.Name
}

// Send 见 chat.Outlet。
func (s *Service) Send(ctx context.Context, siteID string, out protocol.ChatOutgoing) error {
	r, room := s.find(out.RoomID)
	if r == nil {
		return broker.ErrOffline
	}
	account, status := r.view()
	if account.SiteID != siteID || status.State != stateOnline {
		return broker.ErrOffline
	}
	full := out.RoomID
	out.RoomID = room
	if out.Typing {
		if _, err := r.adapter.send(ctx, outgoing{ChatOutgoing: out}); err != nil {
			slog.Debug("显示正在输入失败", "platform", account.Kind, "error", err)
		}
		return nil // 只是一个提示，不影响后面的消息
	}
	names := map[string]string{}
	prefix := account.Kind + ":"
	for _, m := range mentioned.FindAllStringSubmatch(out.Text, -1) {
		person := strings.TrimPrefix(m[1], prefix)
		var name string
		if err := s.DB.Read.QueryRowContext(ctx, `SELECT sender_name FROM chat_messages WHERE site_id = ? AND room_id = ? AND sender_id = ? ORDER BY seq DESC LIMIT 1`, siteID, full, m[1]).Scan(&name); err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		names[person] = name
	}
	out.Text = strings.ReplaceAll(out.Text, "<@"+prefix, "<@")
	for i, text := range split(out.Text) {
		part := out
		part.Text = text
		if i > 0 {
			part = protocol.ChatOutgoing{ID: fmt.Sprintf("%s_%d", out.ID, i), RoomID: room, Text: text}
		}
		id, err := r.adapter.send(ctx, outgoing{part, names})
		if err != nil {
			return err
		}
		if err := s.remember(ctx, siteID, full, id, outgoing{part, names}); err != nil {
			return err
		}
	}
	return nil
}

// maxPiece 是一条消息的字数，各平台的上限不同，取都能发出的长度。
const maxPiece = 1500

// split 把太长的文字分成几条，尽量在换行处断开。至少返回一条。
func split(text string) (out []string) {
	for utf8.RuneCountInString(text) > maxPiece {
		head := string([]rune(text)[:maxPiece])
		if i := strings.LastIndex(head, "\n"); i > len(head)/2 {
			head = head[:i]
		}
		out, text = append(out, head), strings.TrimPrefix(text[len(head):], "\n")
	}
	return append(out, text)
}

// remember 把发出去的话记进聊天室。网站会转交 MofuBot 自己的发言，平台不会。
func (s *Service) remember(ctx context.Context, siteID, room, id string, out outgoing) error {
	if id == "" {
		id = out.ID
	}
	var direct bool
	if err := s.DB.Read.QueryRowContext(ctx, `SELECT direct FROM chat_rooms WHERE site_id = ? AND id = ?`, siteID, room).Scan(&direct); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil // 绑定的回复等，不属于聊天记录
		}
		return err
	}
	current, err := s.Sites.Get(ctx, siteID)
	if err != nil {
		return err
	}
	text := out.plain()
	switch {
	case out.Sticker != "":
		text = "［表情包］"
	case out.Image != "":
		text = "［图片］"
	}
	return s.Chat.Receive(ctx, current, protocol.ChatIncoming{Room: protocol.ChatRoom{ID: room, Direct: direct}, Message: protocol.ChatMessage{
		ID: id, Sender: protocol.ChatSender{ID: "mofubot", Name: "MofuBot", Self: true}, Text: text, ReplyTo: out.ReplyTo,
	}})
}

// About 见 chat.Outlet。
func (s *Service) About(ctx context.Context, siteID, room, person, text string) string {
	r, _ := s.find(room)
	if r == nil || s.Memory == nil {
		return ""
	}
	account, _ := r.view()
	owner, err := s.owner(ctx, account.ID, strings.TrimPrefix(person, account.Kind+":"))
	if err != nil {
		slog.Warn("读取绑定的账号失败", "error", err)
	}
	if owner == "" {
		return ""
	}
	return s.Memory.About(ctx, memory.Owner{SiteID: siteID, ID: owner}, text)
}

// accounts 返回符合条件的账号，包含密钥。
func (s *Service) accounts(ctx context.Context, where string, args ...any) ([]Account, error) {
	return store.Query(ctx, s.DB.Read, func(rows *sql.Rows) (a Account, err error) {
		var sealed string
		var created int64
		if err = rows.Scan(&a.ID, &a.SiteID, &a.Kind, &a.Name, &a.Enabled, &a.Direct, &a.Groups, &sealed, &created); err != nil {
			return a, err
		}
		if kind(a.Kind) == nil {
			return a, fmt.Errorf("不认识的平台 %q", a.Kind)
		}
		a.CreatedAt = time.Unix(created, 0).UTC()
		raw, err := s.Box.Open(sealed)
		if err != nil {
			return a, err
		}
		return a, json.Unmarshal([]byte(raw), &a.Config)
	}, `SELECT p.id, p.site_id, p.kind, p.name, p.enabled, p.direct, p.groups, p.config, p.created_at FROM platforms p WHERE `+where+` ORDER BY p.created_at, p.id`, args...)
}

func (s *Service) account(ctx context.Context, siteID, id string) (*Account, error) {
	list, err := s.accounts(ctx, `p.site_id = ? AND p.id = ?`, siteID, id)
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, store.ErrNotFound
	}
	return &list[0], nil
}

// List 列出网站的平台账号，密钥已经隐去。
func (s *Service) List(ctx context.Context, siteID string) ([]View, error) {
	list, err := s.accounts(ctx, `p.site_id = ?`, siteID)
	if err != nil {
		return nil, err
	}
	out := make([]View, len(list))
	for i, a := range list {
		if out[i], err = s.view(ctx, a); err != nil {
			return nil, err
		}
	}
	return out, nil
}

func (s *Service) view(ctx context.Context, a Account) (View, error) {
	v := View{Account: a, Status: Status{State: stateOff}}
	s.mu.Lock()
	r := s.running[a.ID]
	s.mu.Unlock()
	if r != nil {
		_, v.Status = r.view()
		if a.Kind == "api" && v.Status.State == stateOnline && !r.adapter.reachable("") {
			v.Status.State = stateConnecting // 等程序来取消息
		}
	}
	config := map[string]string{}
	for _, f := range kind(a.Kind).Fields {
		config[f.ID] = a.Config[f.ID]
		if f.Secret && config[f.ID] != "" {
			config[f.ID] = keep
		}
	}
	v.Config = config
	var err error
	v.Links, err = s.links(ctx, a.ID)
	return v, err
}

// Save 新增或修改账号。key 只在新增对外接口时返回，之后无法再次查看。
func (s *Service) Save(ctx context.Context, siteID string, in Account) (v *View, key string, err error) {
	k := kind(in.Kind)
	in.Name = strings.TrimSpace(in.Name)
	switch {
	case k == nil:
		return nil, "", fmt.Errorf("%w: 不支持这个平台", ErrInvalid)
	case in.Name == "" || utf8.RuneCountInString(in.Name) > 40:
		return nil, "", fmt.Errorf("%w: 名称必须为 1-40 字", ErrInvalid)
	case in.Direct != DirectAll && in.Direct != DirectLinked && in.Direct != DirectNone:
		return nil, "", fmt.Errorf("%w: 私聊范围不正确", ErrInvalid)
	}
	in.SiteID = siteID
	config := map[string]string{}
	if in.ID != "" {
		old, err := s.account(ctx, siteID, in.ID)
		if err != nil {
			return nil, "", err
		}
		if old.Kind != in.Kind {
			return nil, "", fmt.Errorf("%w: 不能改成另一个平台", ErrInvalid)
		}
		config = old.Config
	} else if k.Scan {
		return nil, "", fmt.Errorf("%w: 这个平台需要扫码接入", ErrInvalid)
	}
	before := maps.Clone(config)
	for _, f := range k.Fields {
		value := strings.TrimSpace(in.Config[f.ID])
		if f.Secret && value == keep {
			value = config[f.ID]
		}
		if value == "" && !f.Optional {
			return nil, "", fmt.Errorf("%w: 需要填写%s", ErrInvalid, f.Label)
		}
		if f.ID == "base_url" && value != "" && !strings.HasPrefix(value, "https://") && !strings.HasPrefix(value, "http://") {
			return nil, "", fmt.Errorf("%w: %s必须以 http:// 或 https:// 开头", ErrInvalid, f.Label)
		}
		config[f.ID] = value
	}
	if in.ID == "" {
		in.ID = store.NewID("pf")
		if k.Key {
			key, config["key"] = newKey(in.ID)
		}
	}
	in.Config = config
	if v, err = s.write(ctx, in, !maps.Equal(before, config)); err != nil {
		return nil, "", err
	}
	return v, key, nil
}

// write 保存账号并立即生效。changed 表示换了平台账号，收到哪里了等状态要重新开始。
func (s *Service) write(ctx context.Context, a Account, changed bool) (*View, error) {
	raw, err := json.Marshal(a.Config)
	if err != nil {
		return nil, err
	}
	if a.CreatedAt.IsZero() {
		a.CreatedAt = time.Now()
	}
	if _, err := s.DB.Write.ExecContext(ctx, `INSERT INTO platforms (id, site_id, kind, name, enabled, direct, groups, config, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET name = excluded.name, enabled = excluded.enabled, direct = excluded.direct, groups = excluded.groups, config = excluded.config, state = CASE WHEN ? THEN '' ELSE state END`,
		a.ID, a.SiteID, a.Kind, a.Name, a.Enabled, a.Direct, a.Groups, s.Box.Seal(string(raw)), a.CreatedAt.Unix(), changed); err != nil {
		return nil, err
	}
	if err := s.Reload(ctx); err != nil {
		return nil, err
	}
	saved, err := s.account(ctx, a.SiteID, a.ID)
	if err != nil {
		return nil, err
	}
	v, err := s.view(ctx, *saved)
	return &v, err
}

// Delete 断开并删除账号，以及它的聊天室、聊天记录和记忆。
func (s *Service) Delete(ctx context.Context, siteID, id string) error {
	if err := store.MustAffect(s.DB.Write.ExecContext(ctx, `DELETE FROM platforms WHERE site_id = ? AND id = ?`, siteID, id)); err != nil {
		return err
	}
	if err := s.Reload(ctx); err != nil {
		return err
	}
	prefix := roomID(id, "")
	return s.DB.Tx(ctx, func(tx *sql.Tx) error {
		for _, query := range []string{
			`DELETE FROM chat_rooms WHERE site_id = ? AND substr(id, 1, ?) = ?`, // 消息随聊天室删除
			`DELETE FROM learned WHERE site_id = ? AND substr(room_id, 1, ?) = ?`,
			`DELETE FROM room_memories WHERE site_id = ? AND substr(room_id, 1, ?) = ?`,
		} {
			if _, err := tx.ExecContext(ctx, query, siteID, len(prefix), prefix); err != nil {
				return err
			}
		}
		return nil
	})
}

// RotateKey 更换对外接口的密钥，旧的立即失效。
func (s *Service) RotateKey(ctx context.Context, siteID, id string) (string, error) {
	a, err := s.account(ctx, siteID, id)
	if err != nil {
		return "", err
	}
	if !kind(a.Kind).Key {
		return "", fmt.Errorf("%w: 这个平台不使用密钥", ErrInvalid)
	}
	key, sum := newKey(id)
	a.Config["key"] = sum
	_, err = s.write(ctx, *a, false)
	return key, err
}

const keyPrefix = "mfp_"

// newKey 生成密钥，只保存它的摘要。
func newKey(id string) (key, sum string) {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	key = keyPrefix + strings.TrimPrefix(id, "pf_") + "_" + hex.EncodeToString(b)
	return key, digest(key)
}

func digest(key string) string {
	sum := sha256.Sum256([]byte(key))
	return hex.EncodeToString(sum[:])
}

func (s *Service) byKey(key string) (*running, error) {
	id, _, _ := strings.Cut(strings.TrimPrefix(key, keyPrefix), "_")
	s.mu.Lock()
	r := s.running["pf_"+id]
	s.mu.Unlock()
	if r != nil {
		if a, _ := r.view(); a.Kind == "api" && subtle.ConstantTimeCompare([]byte(a.Config["key"]), []byte(digest(key))) == 1 {
			return r, nil
		}
	}
	return nil, site.ErrUnauthorized
}

// Accept 接收外部程序转交的一条消息。
func (s *Service) Accept(ctx context.Context, key string, in protocol.ChatIncoming) error {
	r, err := s.byKey(key)
	if err != nil {
		return err
	}
	if in.Message.Sender.Self {
		return nil // 发出去的话已经记下了
	}
	return s.receive(ctx, r, in)
}

// Poll 让外部程序领取 MofuBot 要说的话。
func (s *Service) Poll(ctx context.Context, key string, wait time.Duration, limit int) ([]protocol.Event, error) {
	r, err := s.byKey(key)
	if err != nil {
		return nil, err
	}
	a, _ := r.view()
	return s.Broker.Poll(ctx, a.ID, wait, limit), nil
}
