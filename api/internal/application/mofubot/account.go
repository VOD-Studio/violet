package mofubot

import (
	"context"
	"errors"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

// errUsernameTaken 配置的用户名属于真人，不能用来发言。
var errUsernameTaken = shared.Conflict("MofuBot 的用户名已被其他账号使用")

// Account 是 MofuBot 在聊天室和推文里使用的自动账号。
type Account struct {
	Username    string `json:"username"`
	Name        string `json:"name"`
	Description string `json:"description"`
	AvatarID    string `json:"avatar_id"`
	AvatarURL   string `json:"avatar_url"`
	// Enabled 为 false 时不接收也不发送站内消息。
	Enabled bool `json:"enabled"`
	// ShowThinking 是否把思考过程展示给聊天室里的人。
	ShowThinking bool `json:"show_thinking"`
	// ThinkingDefaultExpanded 展示的思考过程是否默认展开。
	ThinkingDefaultExpanded bool `json:"thinking_default_expanded"`
	// FederationAddress 供其他站点邀请，没有启用联邦时为空。
	FederationAddress string `json:"federation_address"`
}

// AccountInput 要修改的资料，nil 表示不改。
type AccountInput struct {
	Name        *string
	Description *string
	// AvatarID 空串表示清除头像。
	AvatarID *string
	Enabled  *bool
	// ShowThinking 与 ThinkingDefaultExpanded 决定思考过程怎样展示。
	ShowThinking            *bool
	ThinkingDefaultExpanded *bool
}

// Account 返回自动账号的资料。
func (r *Rooms) Account(ctx context.Context) (Account, error) {
	user, bot, err := r.identity(ctx)
	if err != nil {
		return Account{}, err
	}
	if bot == nil {
		return Account{Username: r.username, Name: user.DisplayName().String()}, nil
	}
	dto, err := r.Accounts.GetBot(ctx, bot.ID())
	if err != nil {
		return Account{}, err
	}
	return toAccount(dto), nil
}

// UpdateAccount 修改自动账号的资料。账号曾被吊销时重新启用，历史消息仍归它。
func (r *Rooms) UpdateAccount(ctx context.Context, in AccountInput) (Account, error) {
	user, bot, err := r.identity(ctx)
	if err != nil {
		return Account{}, err
	}
	var id shared.ID
	if bot != nil {
		id = bot.ID()
	} else {
		name := user.DisplayName().String()
		if name == "" {
			name = defaultName
		}
		created, err := r.Accounts.CreateBot(ctx, appchat.CreateBotInput{Name: name, Username: r.username})
		if err != nil {
			return Account{}, err
		}
		if id, err = shared.ParseID(created.ID); err != nil {
			return Account{}, err
		}
	}
	dto, err := r.Accounts.UpdateBot(ctx, appchat.UpdateBotInput{ID: id, Name: in.Name, Description: in.Description, AvatarID: in.AvatarID, Enabled: in.Enabled, ShowThinking: in.ShowThinking, ThinkingDefaultExpanded: in.ThinkingDefaultExpanded})
	if err != nil {
		return Account{}, err
	}
	return toAccount(dto), nil
}

// ChannelBots 返回可以加进频道的自动账号，停用时为空。
func (r *Rooms) ChannelBots(ctx context.Context) ([]appchat.BotRef, error) {
	bot, err := r.account(ctx)
	if err != nil || bot == nil {
		return []appchat.BotRef{}, err
	}
	return []appchat.BotRef{{ID: bot.ID().String(), Name: bot.Name()}}, nil
}

// identity 返回自动账号的用户与凭证，凭证被吊销时 bot 为 nil。
//
// 只在用户名从未被使用时创建账号：管理员吊销凭证后留下的空壳表示不想让它发言。
func (r *Rooms) identity(ctx context.Context) (*domainuser.User, *domainchat.Bot, error) {
	username, err := domainuser.ParseUsername(r.username)
	if err != nil {
		return nil, nil, err
	}
	user, err := r.Users.FindByUsername(ctx, username)
	if errors.Is(err, domainuser.ErrNotFound) {
		if _, err := r.Accounts.CreateBot(ctx, appchat.CreateBotInput{Name: defaultName, Username: r.username}); err != nil {
			return nil, nil, err
		}
		user, err = r.Users.FindByUsername(ctx, username)
	}
	if err != nil {
		return nil, nil, err
	}
	if !user.IsBot() || user.IsShadow() {
		return nil, nil, errUsernameTaken
	}
	bot, err := r.Accounts.FindByUserID(ctx, user.GetID())
	if errors.Is(err, domainchat.ErrBotNotFound) {
		return user, nil, nil
	}
	return user, bot, err
}

func toAccount(dto appchat.BotDTO) Account {
	return Account{
		Username: dto.Username, Name: dto.Name, Description: dto.Description, AvatarID: dto.AvatarID,
		AvatarURL: dto.AvatarURL, Enabled: dto.Enabled, ShowThinking: dto.ShowThinking, ThinkingDefaultExpanded: dto.ThinkingDefaultExpanded, FederationAddress: dto.FederationAddress,
	}
}
