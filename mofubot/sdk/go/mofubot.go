// Package mofubot 是网站接入 MofuBot 的 Go SDK，只依赖标准库。
//
// 典型用法：创建 Client，用 Handle 登记功能，再调用 Run。Run 会登记网站、
// 同步内容与功能，然后持续领取调用请求，断线后自动重试，直到 ctx 结束。
package mofubot

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/VOD-Studio/mofubot/protocol"
)

// Caller 是发起调用的用户。访客调用时 User 为空。
type Caller struct {
	User   *protocol.Identity
	CallID string
	// Images 是 MofuBot 画好、要随发布一起使用的图片，使用 data URL。只在 Own 功能中出现。
	Images []string
}

// Handler 执行一项功能并返回可序列化为 JSON 的结果。
//
// 需要用户确认时返回 *ConfirmationRequired，确认后用 Client.Complete 回传最终结果。
type Handler func(ctx context.Context, caller Caller, args json.RawMessage) (any, error)

// ConfirmationRequired 表示操作要等用户确认，尚未执行。
type ConfirmationRequired struct{ protocol.Confirmation }

func (c *ConfirmationRequired) Error() string { return "需要用户确认: " + c.Title }

// Source 提供网站允许公开的全部内容，用于启动和定期核对。
type Source interface {
	// Manifest 返回当前全部公开内容的 ID 与版本。
	Manifest(ctx context.Context) ([]protocol.ManifestEntry, error)
	// Documents 返回指定内容，已不存在或不再公开的应略过。
	Documents(ctx context.Context, ids []string) ([]protocol.Document, error)
}

// Options 配置 Client。
type Options struct {
	// Endpoint 是 MofuBot 的地址，例如 http://mofubot:8787。
	Endpoint string
	// SiteKey 是在 MofuBot 后台取得的站点密钥。
	SiteKey string
	Site    protocol.Hello
	// IdentityKey 用于签发用户身份，留空则不支持登录用户调用。
	IdentityKey ed25519.PrivateKey
	Source      Source
	// SyncInterval 是定期核对内容的间隔，默认 24 小时。
	SyncInterval time.Duration
	// Concurrency 限制同时执行的调用数，默认 8。
	Concurrency int
	HTTPClient  *http.Client
	Logger      *slog.Logger
	// OnChat 处理 MofuBot 要在站内聊天发出的消息。
	OnChat func(context.Context, protocol.ChatOutgoing) error
	// OnProfile 在 MofuBot 换了人设后更换聊天账号的名字和头像，留空时不处理。
	OnProfile func(context.Context, protocol.Profile) error
	// OnAsk 在有人让 MofuBot 代办事情时调用，留空表示聊天室不支持代办。
	// 查出 Call.Asker 那条消息是谁发的，在聊天室里请他本人确认，再返回 *ConfirmationRequired。不能直接执行。
	// 他决定之后，用 Complete 或 Reject 提交结果，编号是 Call.ID。
	OnAsk func(context.Context, protocol.Call, protocol.Function) error
	// OnSong 在有人点歌时提供原曲，供 MofuBot 翻唱，留空表示不提供。只给有权使用的歌，没有时返回错误。
	OnSong func(context.Context, protocol.SongRequest) (*protocol.SongResult, error)
}

// Client 维护网站与 MofuBot 的连接。
type Client struct {
	opts      Options
	keyID     string
	mu        sync.RWMutex
	functions []protocol.Function
	handlers  map[string]Handler
	resync    chan struct{}
	siteID    string
}

// New 创建 Client，不发起网络请求。
func New(opts Options) (*Client, error) {
	if opts.Endpoint == "" || opts.SiteKey == "" {
		return nil, errors.New("缺少 Endpoint 或 SiteKey")
	}
	opts.Endpoint = strings.TrimRight(opts.Endpoint, "/")
	if opts.HTTPClient == nil {
		opts.HTTPClient = &http.Client{Timeout: 60 * time.Second}
	}
	if opts.Logger == nil {
		opts.Logger = slog.Default()
	}
	if opts.SyncInterval <= 0 {
		opts.SyncInterval = 24 * time.Hour
	}
	if opts.Concurrency <= 0 {
		opts.Concurrency = 8
	}
	c := &Client{opts: opts, handlers: map[string]Handler{}, resync: make(chan struct{}, 1)}
	c.opts.Site.ProtocolVersion, c.opts.Site.ChatActions, c.opts.Site.Songs = protocol.Version, opts.OnAsk != nil, opts.OnSong != nil
	if opts.IdentityKey != nil {
		if len(opts.IdentityKey) != ed25519.PrivateKeySize {
			return nil, errors.New("IdentityKey 不是有效的 Ed25519 私钥")
		}
		pub := opts.IdentityKey.Public().(ed25519.PublicKey)
		sum := sha256.Sum256(pub)
		c.keyID = hex.EncodeToString(sum[:8])
		c.opts.Site.IdentityKeys = []protocol.IdentityKey{{ID: c.keyID, PublicKey: base64.StdEncoding.EncodeToString(pub)}}
	}
	return c, nil
}

// Handle 登记一项由服务端执行的功能。必须在 Run 之前调用。
func (c *Client) Handle(f protocol.Function, h Handler) error {
	if f.Target == protocol.TargetPage {
		return fmt.Errorf("页面功能 %q 应使用 RegisterPage", f.Name)
	}
	return c.register(f, h)
}

// RegisterPage 登记一项由页面执行的功能，实现写在页面脚本里。
func (c *Client) RegisterPage(f protocol.Function) error {
	f.Target = protocol.TargetPage
	return c.register(f, nil)
}

func (c *Client) register(f protocol.Function, h Handler) error {
	if err := f.Validate(); err != nil {
		return err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if _, exists := c.handlers[f.Name]; exists {
		return fmt.Errorf("功能 %q 重复登记", f.Name)
	}
	c.handlers[f.Name] = h
	c.functions = append(c.functions, f)
	return nil
}

// SiteID 返回登记后的站点 ID，尚未连接时为空。页面嵌入脚本需要它。
func (c *Client) SiteID() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.siteID
}

// SignIdentity 为当前登录用户签发短期身份。tokenID 应能让网站定位并撤销这次授权，
// 留空时随机生成。
func (c *Client) SignIdentity(id protocol.Identity, ttl time.Duration) (string, error) {
	if c.opts.IdentityKey == nil {
		return "", errors.New("未配置 IdentityKey")
	}
	if id.TokenID == "" {
		b := make([]byte, 16)
		_, _ = rand.Read(b)
		id.TokenID = hex.EncodeToString(b)
	}
	return protocol.SignIdentity(c.keyID, c.opts.IdentityKey, id, time.Now(), ttl)
}

// VerifyIdentity 校验本站签发的身份。
func (c *Client) VerifyIdentity(token string) (*protocol.Identity, error) {
	if c.opts.IdentityKey == nil {
		return nil, protocol.ErrInvalidIdentity
	}
	keys := map[string]ed25519.PublicKey{c.keyID: c.opts.IdentityKey.Public().(ed25519.PublicKey)}
	return protocol.VerifyIdentity(token, keys, time.Now())
}

// RevokeIdentities 让已签发的身份立即失效。用户退出登录或修改密码时，用签发时的 tokenID 调用。
func (c *Client) RevokeIdentities(ctx context.Context, tokenIDs ...string) error {
	for ids := range slices.Chunk(tokenIDs, protocol.MaxRevocations) {
		if err := c.do(ctx, http.MethodPost, "/v1/site/identities/revoke", protocol.RevokeIdentities{TokenIDs: ids}, nil); err != nil {
			return err
		}
	}
	return nil
}

// Push 推送新增或变更的内容，自动分批。
func (c *Client) Push(ctx context.Context, docs ...protocol.Document) error {
	const batchBytes = 8 << 20
	for len(docs) > 0 {
		n, size := 0, 0
		for n < len(docs) && n < protocol.MaxDocumentsPerPush && (n == 0 || size+len(docs[n].Body) <= batchBytes) {
			size += len(docs[n].Body)
			n++
		}
		if err := c.do(ctx, http.MethodPut, "/v1/site/documents", protocol.PushDocuments{Documents: docs[:n]}, nil); err != nil {
			return err
		}
		docs = docs[n:]
	}
	return nil
}

// Delete 移除不再公开的内容。
func (c *Client) Delete(ctx context.Context, ids ...string) error {
	if len(ids) == 0 {
		return nil
	}
	return c.do(ctx, http.MethodPost, "/v1/site/documents/delete", protocol.DeleteDocuments{IDs: ids}, nil)
}

// RequestSync 请求尽快重新核对全部内容，可重复调用。
func (c *Client) RequestSync() {
	select {
	case c.resync <- struct{}{}:
	default:
	}
}

// Sync 用 Source 核对全部内容，只推送缺失或变化的部分。
func (c *Client) Sync(ctx context.Context) error {
	if c.opts.Source == nil {
		return nil
	}
	entries, err := c.opts.Source.Manifest(ctx)
	if err != nil {
		return fmt.Errorf("读取内容清单: %w", err)
	}
	var resp protocol.ManifestResponse
	// Source 是全部公开内容的权威来源，空清单代表确实没有公开内容。
	if err := c.do(ctx, http.MethodPost, "/v1/site/documents/manifest", protocol.Manifest{Entries: entries, AllowEmpty: true}, &resp); err != nil {
		return err
	}
	missing := resp.Missing
	for len(missing) > 0 {
		n := min(len(missing), protocol.MaxDocumentsPerPush)
		docs, err := c.opts.Source.Documents(ctx, missing[:n])
		if err != nil {
			return fmt.Errorf("读取内容: %w", err)
		}
		if err := c.Push(ctx, docs...); err != nil {
			return err
		}
		missing = missing[n:]
	}
	c.opts.Logger.Info("MofuBot 内容已核对", "total", len(entries), "pushed", len(resp.Missing), "removed", resp.Removed)
	return nil
}

// Chat 转交一条站内聊天消息。
func (c *Client) Chat(ctx context.Context, in protocol.ChatIncoming) error {
	return c.do(ctx, http.MethodPost, "/v1/site/chat", in, nil)
}

// ChatCommands 列出一个聊天室里现在能用的命令，用来在输入 / 时提示。结果随插件的安装和设置变化，不要长期保存。
func (c *Client) ChatCommands(ctx context.Context, in protocol.ChatCommandsRequest) ([]protocol.ChatCommand, error) {
	var out protocol.ChatCommands
	err := c.do(ctx, http.MethodPost, "/v1/site/chat/commands", in, &out)
	return out.Commands, err
}

// Complete 回传需要确认的调用的最终结果。
func (c *Client) Complete(ctx context.Context, callID string, content any, err error) error {
	return c.finish(ctx, callID, resultOf(content, err))
}

// Reject 告知用户拒绝了操作。
func (c *Client) Reject(ctx context.Context, callID string) error {
	return c.finish(ctx, callID, protocol.CallResult{Status: protocol.ResultRejected})
}

func (c *Client) finish(ctx context.Context, callID string, r protocol.CallResult) error {
	return c.do(ctx, http.MethodPost, "/v1/site/calls/"+callID+"/result", r, nil)
}

// SetReleases 提交网站已经上线的版本更新，整体替换旧的。
func (c *Client) SetReleases(ctx context.Context, list ...protocol.Release) error {
	return c.do(ctx, http.MethodPut, "/v1/site/releases", protocol.SetReleases{Releases: append([]protocol.Release{}, list...)}, nil)
}

// Connect 登记网站信息与功能。
func (c *Client) Connect(ctx context.Context) error {
	var resp protocol.HelloResponse
	if err := c.do(ctx, http.MethodPut, "/v1/site", c.opts.Site, &resp); err != nil {
		return err
	}
	c.mu.Lock()
	c.siteID = resp.SiteID
	functions := c.functions
	c.mu.Unlock()
	if functions == nil {
		functions = []protocol.Function{}
	}
	return c.do(ctx, http.MethodPut, "/v1/site/functions", protocol.RegisterFunctions{Functions: functions}, nil)
}

// Run 保持连接直到 ctx 结束。网络或服务故障时退避重试，不会返回错误。
func (c *Client) Run(ctx context.Context) {
	var workers sync.WaitGroup
	defer workers.Wait()
	backoff := time.Second
	for ctx.Err() == nil {
		err := c.session(ctx, &workers, func() { backoff = time.Second })
		if ctx.Err() != nil {
			return
		}
		c.opts.Logger.Warn("MofuBot 连接中断，稍后重试", "error", err, "retry_in", backoff)
		select {
		case <-ctx.Done():
		case <-time.After(backoff):
		}
		backoff = min(backoff*2, time.Minute)
	}
}

func (c *Client) session(ctx context.Context, workers *sync.WaitGroup, healthy func()) error {
	if err := c.Connect(ctx); err != nil {
		return err
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	workers.Go(func() { c.syncLoop(ctx) })

	slots := make(chan struct{}, c.opts.Concurrency)
	for {
		var resp protocol.PollResponse
		if err := c.do(ctx, http.MethodPost, "/v1/site/events", protocol.PollRequest{WaitSeconds: 25, Max: 1}, &resp); err != nil {
			return err
		}
		healthy()
		for _, e := range resp.Events {
			slots <- struct{}{}
			// 已取走的事件必须执行完并回传，不能随连接中断而取消。
			detached := context.WithoutCancel(ctx)
			workers.Go(func() {
				defer func() { <-slots }()
				c.dispatch(detached, e)
			})
		}
	}
}

func (c *Client) syncLoop(ctx context.Context) {
	retry := time.Minute
	for {
		wait := c.opts.SyncInterval
		if err := c.Sync(ctx); err != nil {
			if ctx.Err() != nil {
				return
			}
			c.opts.Logger.Warn("MofuBot 内容核对失败", "error", err)
			wait = min(retry, wait)
		}
		select {
		case <-ctx.Done():
			return
		case <-c.resync:
		case <-time.After(wait):
		}
	}
}

func (c *Client) dispatch(ctx context.Context, e protocol.Event) {
	switch {
	case e.Type == protocol.EventCall && e.Call != nil:
		result := c.execute(ctx, *e.Call)
		sendCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
		defer cancel()
		if err := c.finish(sendCtx, e.Call.ID, result); err != nil {
			c.opts.Logger.Warn("回传调用结果失败", "call", e.Call.ID, "function", e.Call.Function, "error", err)
		}
	case e.Type == protocol.EventSong && e.Song != nil && c.opts.OnSong != nil:
		result := c.song(ctx, *e.Song)
		sendCtx, cancel := context.WithTimeout(ctx, time.Minute)
		defer cancel()
		if err := c.do(sendCtx, http.MethodPost, "/v1/site/songs/"+e.Song.ID+"/result", result, nil); err != nil {
			c.opts.Logger.Warn("提供原曲失败", "title", e.Song.Title, "error", err)
		}
	case e.Type == protocol.EventProfile && e.Profile != nil && c.opts.OnProfile != nil:
		if err := c.opts.OnProfile(ctx, *e.Profile); err != nil {
			c.opts.Logger.Warn("更换聊天账号的资料失败", "error", err)
		}
	case e.Type == protocol.EventChat && e.Chat != nil && c.opts.OnChat != nil:
		if err := c.opts.OnChat(ctx, *e.Chat); err != nil {
			c.opts.Logger.Warn("发送聊天消息失败", "room", e.Chat.RoomID, "error", err)
		}
	}
}

func (c *Client) song(ctx context.Context, want protocol.SongRequest) protocol.SongResult {
	ctx, cancel := context.WithDeadline(ctx, want.ExpiresAt)
	defer cancel()
	found, err := c.opts.OnSong(ctx, want)
	if err == nil && found == nil {
		err = &protocol.Error{Code: "not_found", Message: "没有这首歌"}
	}
	if err != nil {
		return protocol.SongResult{Error: resultOf(nil, err).Error}
	}
	return *found
}

func (c *Client) execute(ctx context.Context, call protocol.Call) (result protocol.CallResult) {
	defer func() {
		if v := recover(); v != nil {
			c.opts.Logger.Error("功能执行崩溃", "function", call.Function, "panic", v)
			result = failure("internal", "网站执行该功能时出错")
		}
	}()
	c.mu.RLock()
	handler := c.handlers[call.Function]
	var function protocol.Function
	for _, f := range c.functions {
		if f.Name == call.Function {
			function = f
		}
	}
	c.mu.RUnlock()
	if handler == nil {
		return failure("unknown_function", "网站没有登记该功能")
	}
	caller := Caller{CallID: call.ID}
	if function.Own != call.Own {
		return failure("invalid_call", "调用方式与登记的功能不一致")
	}
	if function.Own {
		caller.Images = call.Images
	}
	if call.Identity != "" {
		user, err := c.VerifyIdentity(call.Identity)
		if err != nil {
			return failure("invalid_identity", err.Error())
		}
		caller.User = user
	}
	if call.Asker != nil {
		if c.opts.OnAsk == nil {
			return failure("unavailable", "网站不支持在聊天室里代办")
		}
		ctx, cancel := context.WithDeadline(ctx, call.ExpiresAt)
		defer cancel()
		if err := c.opts.OnAsk(ctx, call, function); err != nil {
			return resultOf(nil, err)
		}
		return failure("internal", "网站没有请本人确认")
	}
	if caller.User == nil && !function.Public && !function.Own {
		return failure("login_required", "该功能需要登录")
	}
	ctx, cancel := context.WithDeadline(ctx, call.ExpiresAt)
	defer cancel()
	return resultOf(handler(ctx, caller, call.Arguments))
}

func failure(code, message string) protocol.CallResult {
	return protocol.CallResult{Status: protocol.ResultError, Error: &protocol.Error{Code: code, Message: message}}
}

func resultOf(content any, err error) protocol.CallResult {
	if confirm, ok := errors.AsType[*ConfirmationRequired](err); ok {
		return protocol.CallResult{Status: protocol.ResultConfirmation, Confirmation: &confirm.Confirmation}
	}
	if err != nil {
		if e, ok := errors.AsType[*protocol.Error](err); ok {
			return protocol.CallResult{Status: protocol.ResultError, Error: e}
		}
		return failure("failed", err.Error())
	}
	raw, err := json.Marshal(content)
	if err != nil {
		return failure("internal", "结果无法序列化")
	}
	if len(raw) > protocol.MaxResultContent {
		return failure("result_too_large", "结果过大，请缩小查询范围")
	}
	return protocol.CallResult{Status: protocol.ResultOK, Content: raw}
}

func (c *Client) do(ctx context.Context, method, path string, in, out any) error {
	body, err := json.Marshal(in)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, method, c.opts.Endpoint+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.opts.SiteKey)
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.opts.HTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode >= 300 {
		var e protocol.ErrorResponse
		if json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&e) != nil || e.Error.Code == "" {
			return fmt.Errorf("%s %s: HTTP %d", method, path, resp.StatusCode)
		}
		return fmt.Errorf("%s %s: %w", method, path, &e.Error)
	}
	if out == nil {
		return nil
	}
	return json.NewDecoder(resp.Body).Decode(out)
}
