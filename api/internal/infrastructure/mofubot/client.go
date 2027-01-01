package mofubot

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"

	appchat "violet-api/internal/application/chat"
	app "violet-api/internal/application/mofubot"
	domain "violet-api/internal/domain/mofubot"
	domainshared "violet-api/internal/domain/shared"
)

const (
	protocolVersion = 1
	// maxEvents 限制一次取回的事件，一批里可能有几张图片。
	maxEvents = 128 << 20
)

// Client 按接入协议访问 MofuBot。协议正文见 https://github.com/VOD-Studio/MofuBot/blob/main/protocol/README.md。
type Client struct {
	base, key string
	http      *http.Client
}

func NewClient(base, siteKey string) *Client {
	// 超时必须长于轮询等待；内网直连，不使用出站代理。
	return &Client{base: base, key: siteKey, http: &http.Client{Timeout: 60 * time.Second, Transport: &http.Transport{
		MaxIdleConnsPerHost: 4, IdleConnTimeout: 90 * time.Second, ResponseHeaderTimeout: 45 * time.Second,
	}}}
}

var _ app.Client = (*Client)(nil)

type wireFunction struct {
	Name        string          `json:"name"`
	Title       string          `json:"title"`
	Description string          `json:"description"`
	Group       string          `json:"group,omitempty"`
	Parameters  json.RawMessage `json:"parameters,omitempty"`
	Risk        string          `json:"risk"`
	Target      string          `json:"target,omitempty"`
	Public      bool            `json:"public,omitempty"`
	Admin       bool            `json:"admin,omitempty"`
	Own         bool            `json:"own,omitempty"`
	Keywords    []string        `json:"keywords,omitempty"`
}

func toWire(f domain.Function) wireFunction {
	w := wireFunction{Name: f.Name, Title: f.Title, Description: f.Description, Group: f.Group, Parameters: f.Parameters, Risk: "read", Admin: f.Admin, Keywords: f.Keywords}
	switch f.Access {
	case domain.AccessPublic:
		w.Public = true
	case domain.AccessPage:
		w.Public, w.Target = true, "page"
	case domain.AccessWrite:
		w.Risk = "write"
	case domain.AccessOwn:
		w.Risk, w.Own = "write", true
	case domain.AccessConfirm, domain.AccessDanger:
		w.Risk = "confirm"
	}
	return w
}

func (c *Client) Connect(ctx context.Context, site app.Site, functions []domain.Function) (string, error) {
	hello := map[string]any{
		"protocol_version": protocolVersion, "name": site.Name, "url": site.URL, "description": site.Description, "locale": "zh-CN", "origins": site.Origins,
		"identity_keys": []map[string]string{{"id": site.KeyID, "public_key": base64.StdEncoding.EncodeToString(site.PublicKey)}},
		"cards":         app.Cards,
		"voice":         true,
		"files":         true,
		"chat_actions":  true,
		"chat_process":  true,
		"chat_controls": true,
		"chat_queue":    true,
		"emojis":        site.Emojis,
		"songs":         site.Songs,
		"grants":        site.Grants,
		"rooms":         site.Rooms,
		"link_url":      app.LinkPage,
	}
	if len(site.ChatCommands) > 0 {
		hello["chat_commands"] = site.ChatCommands
	}
	if len(site.Reactions) > 0 {
		hello["reactions"] = site.Reactions
	}
	var resp struct {
		SiteID string `json:"site_id"`
	}
	if err := c.do(ctx, http.MethodPut, "/v1/site", hello, &resp); err != nil {
		return "", err
	}
	wire := make([]wireFunction, len(functions))
	for i, f := range functions {
		wire[i] = toWire(f)
	}
	return resp.SiteID, c.do(ctx, http.MethodPut, "/v1/site/functions", map[string]any{"functions": wire}, nil)
}

func (c *Client) Reconcile(ctx context.Context, revisions map[string]string) ([]string, error) {
	type entry struct {
		ID       string `json:"id"`
		Revision string `json:"revision"`
	}
	entries := make([]entry, 0, len(revisions))
	for id, revision := range revisions {
		entries = append(entries, entry{id, revision})
	}
	var resp struct {
		Missing []string `json:"missing"`
	}
	err := c.do(ctx, http.MethodPost, "/v1/site/documents/manifest", map[string]any{"entries": entries, "allow_empty": true}, &resp)
	return resp.Missing, err
}

func (c *Client) Push(ctx context.Context, docs []app.Document) error {
	return c.do(ctx, http.MethodPut, "/v1/site/documents", map[string]any{"documents": docs}, nil)
}

func (c *Client) SetReleases(ctx context.Context, list []app.Release) error {
	return c.do(ctx, http.MethodPut, "/v1/site/releases", map[string]any{"releases": list}, nil)
}

func (c *Client) LinkChannels(ctx context.Context, userID string) ([]app.LinkChannel, error) {
	var out struct {
		Channels []app.LinkChannel `json:"channels"`
	}
	err := c.do(ctx, http.MethodPost, "/v1/site/links", map[string]string{"user_id": userID}, &out)
	var failure *statusError
	if errors.As(err, &failure) && failure.status == http.StatusNotFound {
		return nil, nil // 旧版本的 MofuBot 没有这个接口
	}
	return out.Channels, err
}

func (c *Client) StartLink(ctx context.Context, user app.User, channel string) (*app.LinkStarted, error) {
	out := &app.LinkStarted{}
	err := c.do(ctx, http.MethodPost, "/v1/site/links/start", map[string]string{"user_id": user.ID, "user_name": user.Name, "channel": channel}, out)
	if err != nil {
		return nil, linkError(err)
	}
	return out, nil
}

func (c *Client) RemoveLink(ctx context.Context, userID, channel, person string) error {
	return linkError(c.do(ctx, http.MethodPost, "/v1/site/links/remove", map[string]string{"user_id": userID, "channel": channel, "person": person}, nil))
}

// linkError 把对方已经写给用户看的原因带回来。
func linkError(err error) error {
	var failure *statusError
	if !errors.As(err, &failure) {
		return err
	}
	switch failure.status {
	case http.StatusBadRequest:
		return domainshared.BadRequest(failure.message)
	case http.StatusNotFound:
		return domainshared.NotFound("这个平台或绑定")
	}
	return err
}

func (c *Client) RevokeIdentities(ctx context.Context, grantIDs []string) error {
	return c.do(ctx, http.MethodPost, "/v1/site/identities/revoke", map[string]any{"token_ids": grantIDs}, nil)
}

func (c *Client) Poll(ctx context.Context) ([]app.Event, error) {
	var resp struct {
		Events []app.Event `json:"events"`
	}
	if err := c.do(ctx, http.MethodPost, "/v1/site/events", map[string]int{"wait_seconds": 25, "max": 4}, &resp); err != nil {
		return nil, err
	}
	return resp.Events, nil
}

func (c *Client) Chat(ctx context.Context, in app.Incoming) error {
	return chatError(c.do(ctx, http.MethodPost, "/v1/site/chat", in, nil))
}

func (c *Client) ChatPolicy(ctx context.Context) (app.ChatPolicy, error) {
	var out app.ChatPolicy
	err := c.do(ctx, http.MethodGet, "/v1/site/chat/policy", nil, &out)
	return out, err
}

func (c *Client) ChatCommands(ctx context.Context, in app.CommandsRequest) ([]appchat.BotCommand, error) {
	var out struct {
		Commands []appchat.BotCommand `json:"commands"`
	}
	err := c.do(ctx, http.MethodPost, "/v1/site/chat/commands", in, &out)
	var failure *statusError
	if errors.As(err, &failure) && failure.status == http.StatusNotFound {
		return nil, nil // 旧版本的 MofuBot 没有这个接口
	}
	return out.Commands, chatError(err)
}

func (c *Client) StopChat(ctx context.Context, roomID, chatID string) error {
	return goneError(c.do(ctx, http.MethodPost, "/v1/site/chat/stop", map[string]string{"room_id": roomID, "id": chatID}, nil))
}

func (c *Client) NextChat(ctx context.Context, roomID, messageID string) error {
	return goneError(c.do(ctx, http.MethodPost, "/v1/site/chat/next", map[string]string{"room_id": roomID, "message_id": messageID}, nil))
}

func (c *Client) DecideChat(ctx context.Context, approvalID string, in app.ChatDecision) error {
	return goneError(c.do(ctx, http.MethodPost, "/v1/site/chat/approvals/"+url.PathEscape(approvalID), in, nil))
}

// goneError 把 404 换成“已经不在进行”。旧版本的 MofuBot 没有这些接口，但它也不会给出可以停下的回复以外的东西。
func goneError(err error) error {
	var failure *statusError
	if errors.As(err, &failure) && failure.status == http.StatusNotFound {
		return appchat.ErrBotReplyGone
	}
	return err
}

func chatError(err error) error {
	var failure *statusError
	if errors.As(err, &failure) && failure.code == "chat_disabled" {
		return app.ErrChatDisabled
	}
	return err
}

func (c *Client) Finish(ctx context.Context, callID string, result app.Result) error {
	return c.do(ctx, http.MethodPost, "/v1/site/calls/"+callID+"/result", result, nil)
}

func (c *Client) FinishSong(ctx context.Context, id string, result app.SongResult) error {
	return c.do(ctx, http.MethodPost, "/v1/site/songs/"+id+"/result", result, nil)
}

func (c *Client) FinishGrants(ctx context.Context, id string, result app.GrantsResult) error {
	return c.do(ctx, http.MethodPost, "/v1/site/grants/"+id+"/result", result, nil)
}

func (c *Client) FinishRoom(ctx context.Context, id string, result app.RoomResult) error {
	return c.do(ctx, http.MethodPost, "/v1/site/rooms/"+id+"/result", result, nil)
}

func (c *Client) ReportChatEvent(ctx context.Context, ev app.ChatEvent) error {
	err := c.do(ctx, http.MethodPost, "/v1/site/chat/events", ev, nil)
	var failure *statusError
	if errors.As(err, &failure) && failure.status == http.StatusNotFound {
		return nil // 旧版本的 MofuBot 没有这个接口
	}
	return chatError(err)
}

func (c *Client) ReportChatReaction(ctx context.Context, ev app.ChatReactionEvent) error {
	err := c.do(ctx, http.MethodPost, "/v1/site/chat/reactions", ev, nil)
	var failure *statusError
	if errors.As(err, &failure) && failure.status == http.StatusNotFound {
		return nil // 旧版本的 MofuBot 没有这个接口
	}
	return chatError(err)
}

func (c *Client) ListGuardTasks(ctx context.Context, userID string) ([]app.GuardTaskDTO, error) {
	var out struct {
		Tasks []app.GuardTaskDTO `json:"tasks"`
	}
	err := c.do(ctx, http.MethodGet, "/v1/site/chat/tasks?user_id="+url.QueryEscape(userID), nil, &out)
	if err != nil {
		return nil, taskClientError(err)
	}
	if out.Tasks == nil {
		return []app.GuardTaskDTO{}, nil
	}
	return out.Tasks, nil
}

func (c *Client) CreateGuardTask(ctx context.Context, in app.CreateGuardTaskInput) (app.GuardTaskDTO, error) {
	var out app.GuardTaskDTO
	body := map[string]any{
		"creator_user_id": in.CreatorUserID,
		"dm_room_id":      in.DMRoomID,
		"room_id":         in.RoomID,
		"room_name":       in.RoomName,
		"peer":            in.Peer,
		"target_user_id":  in.TargetUserID,
		"target_name":     in.TargetName,
		"triggers":        in.Triggers,
	}
	if err := c.do(ctx, http.MethodPost, "/v1/site/chat/tasks", body, &out); err != nil {
		return app.GuardTaskDTO{}, taskClientError(err)
	}
	return out, nil
}

func (c *Client) ToggleGuardTask(ctx context.Context, userID, taskID string) (app.GuardTaskDTO, error) {
	var out app.GuardTaskDTO
	path := "/v1/site/chat/tasks/" + url.PathEscape(taskID) + "/toggle?user_id=" + url.QueryEscape(userID)
	if err := c.do(ctx, http.MethodPost, path, map[string]string{"user_id": userID}, &out); err != nil {
		return app.GuardTaskDTO{}, taskClientError(err)
	}
	return out, nil
}

func (c *Client) DeleteGuardTask(ctx context.Context, userID, taskID string) error {
	path := "/v1/site/chat/tasks/" + url.PathEscape(taskID) + "?user_id=" + url.QueryEscape(userID)
	if err := c.do(ctx, http.MethodDelete, path, nil, nil); err != nil {
		return taskClientError(err)
	}
	return nil
}

func taskClientError(err error) error {
	var failure *statusError
	if !errors.As(err, &failure) {
		return err
	}
	switch failure.status {
	case http.StatusBadRequest:
		return domainshared.BadRequest(failure.message)
	case http.StatusNotFound:
		return domainshared.NotFound("守护任务")
	}
	return err
}

type statusError struct {
	status        int
	code, message string
}

func (e *statusError) Error() string { return fmt.Sprintf("HTTP %d %s", e.status, e.message) }

func (c *Client) do(ctx context.Context, method, path string, in, out any) error {
	var body io.Reader
	if in != nil {
		data, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(data)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.base+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.key)
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode >= 300 {
		var failure struct {
			Error app.ResultError `json:"error"`
		}
		_ = json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&failure)
		return fmt.Errorf("MofuBot %s %s: %w", method, path, &statusError{resp.StatusCode, failure.Error.Code, failure.Error.Message})
	}
	if out == nil {
		return nil
	}
	return json.NewDecoder(io.LimitReader(resp.Body, maxEvents)).Decode(out)
}
