package chat

import (
	"cmp"
	"context"
	"slices"
	"sync"
	"time"

	"github.com/rs/zerolog/log"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	domainuser "violet-api/internal/domain/user"
)

const (
	// botCommandsLife 是命令清单的缓存时间：插件启停后很快能看到，又不会每次打开输入框都去问。
	botCommandsLife = 30 * time.Second
	// botCommandsTimeout 到时不再等没有答复的机器人，不能让输入框一直没有提示。
	botCommandsTimeout = 5 * time.Second
	// maxCommandBots 限制一次询问的机器人数量。
	maxCommandBots = 10
)

// BotCommand 是机器人接受的一个以 / 开头的命令，字段与 MofuBot 和 Kizuna 的协议一致。
type BotCommand struct {
	// Name 不含开头的斜杠。
	Name string `json:"name"`
	// Aliases 同样能用的其他写法，例如中文名。
	Aliases     []string `json:"aliases,omitempty"`
	Description string   `json:"description,omitempty"`
	// Source 提供它的插件名称，机器人自己的命令为空。
	Source string `json:"source,omitempty"`
	// Admin 只有网站管理员能用，不会给其他站点。
	Admin bool `json:"admin,omitempty"`
	// RequiresMention 要同时 @ 机器人才执行。
	RequiresMention bool `json:"requires_mention,omitempty"`
}

// BotCommandsDTO 是会话里一个机器人和它接受的命令。
type BotCommandsDTO struct {
	Bot      UserDTO      `json:"bot"`
	Commands []BotCommand `json:"commands"`
}

// LocalBotCommands 查询本站机器人在会话里接受的命令。viewer 为 nil 表示其他站点的成员在问，只返回普通成员可用的。
type LocalBotCommands func(ctx context.Context, conversation *domainchat.Conversation, bot, viewer *domainuser.User) ([]BotCommand, error)

// FederatedBotCommands 向其他站点查询它的机器人接受的命令，对方不支持时返回空。
type FederatedBotCommands func(ctx context.Context, conversationID domainshared.ID, federationID string) ([]BotCommand, error)

// WithLocalBotCommands 注入本站机器人的命令来源。
func (s *Service) WithLocalBotCommands(list LocalBotCommands) *Service {
	s.localBotCommands = list
	return s
}

// WithFederatedBotCommands 注入其他站点机器人的命令来源。
func (s *Service) WithFederatedBotCommands(list FederatedBotCommands) *Service {
	s.federatedBotCommands = list
	return s
}

// ListBotCommands 列出会话里每个机器人接受的命令，没有命令的不返回。某个机器人没有答复时不影响其他的。
func (s *Service) ListBotCommands(ctx context.Context, userID, conversationID domainshared.ID) ([]BotCommandsDTO, error) {
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, userID)
	if err != nil {
		return nil, err
	}
	members, err := s.repo.ListMembers(ctx, conversationID, false)
	if err != nil {
		return nil, err
	}
	// 被禁言的机器人收不到消息，命令不会执行。
	members = slices.DeleteFunc(members, func(m *domainchat.Member) bool { return m.IsSilenced() })
	users, err := s.users.FindByIDs(ctx, append(memberIDs(members), userID))
	if err != nil {
		return nil, err
	}
	var viewer *domainuser.User
	var bots []*domainuser.User
	for _, user := range users {
		if user.GetID().Equal(userID) {
			viewer = user
		}
		if user.IsBot() {
			bots = append(bots, user)
		}
	}
	// 本站的排在前面，其余顺序固定，提示不会每次变动。
	slices.SortFunc(bots, func(a, b *domainuser.User) int {
		return cmp.Or(cmp.Compare(a.FederationID(), b.FederationID()), cmp.Compare(a.GetID().String(), b.GetID().String()))
	})
	bots = bots[:min(len(bots), maxCommandBots)]
	lists := make([][]BotCommand, len(bots))
	var wg sync.WaitGroup
	for i, bot := range bots {
		wg.Go(func() { lists[i] = s.botCommands(ctx, conversation, bot, viewer) })
	}
	wg.Wait()
	out := []BotCommandsDTO{}
	for i, bot := range bots {
		if len(lists[i]) > 0 {
			out = append(out, BotCommandsDTO{Bot: userToDTO(bot), Commands: lists[i]})
		}
	}
	return out, nil
}

// PublicBotCommands 返回本站机器人在会话里给普通成员用的命令，供其他站点提示。用户不在会话里时返回未找到，不是机器人时返回空。
func (s *Service) PublicBotCommands(ctx context.Context, botID, conversationID domainshared.ID) ([]BotCommand, error) {
	conversation, err := s.repo.FindByIDForMember(ctx, conversationID, botID)
	if err != nil {
		return nil, err
	}
	bot, err := s.users.FindByID(ctx, botID)
	if err != nil {
		return nil, err
	}
	out := []BotCommand{}
	if !bot.IsBot() || bot.IsShadow() {
		return out, nil
	}
	for _, c := range s.botCommands(ctx, conversation, bot, nil) {
		if !c.Admin {
			out = append(out, c)
		}
	}
	return out, nil
}

type botCommandsKey struct{ conversation, bot, viewer string }

type botCommandsEntry struct {
	expires time.Time
	// ready 关闭后 list 才能读，同时来问的人共用一次查询。
	ready chan struct{}
	list  []BotCommand
}

// botCommands 查询一个机器人的命令。查不到时当作没有，同样缓存，免得对方出问题时反复去问。
func (s *Service) botCommands(ctx context.Context, conversation *domainchat.Conversation, bot, viewer *domainuser.User) []BotCommand {
	key := botCommandsKey{conversation: conversation.ID().String(), bot: bot.GetID().String()}
	if viewer != nil && !bot.IsShadow() {
		// 本站按每个人的权限列出，其他站点对谁都一样。
		key.viewer = viewer.GetID().String()
	}
	now := time.Now()
	s.botCommandsMu.Lock()
	for k, e := range s.botCommandsCache {
		if now.After(e.expires) {
			delete(s.botCommandsCache, k)
		}
	}
	entry := s.botCommandsCache[key]
	fresh := entry == nil
	if fresh {
		if s.botCommandsCache == nil {
			s.botCommandsCache = map[botCommandsKey]*botCommandsEntry{}
		}
		entry = &botCommandsEntry{expires: now.Add(botCommandsLife), ready: make(chan struct{})}
		s.botCommandsCache[key] = entry
	}
	s.botCommandsMu.Unlock()
	if fresh {
		// 结果给所有人共用，不随第一个来问的人离开而取消。
		go func() {
			defer close(entry.ready)
			ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), botCommandsTimeout)
			defer cancel()
			list, err := s.askBotCommands(ctx, conversation, bot, viewer)
			if err != nil {
				log.Warn().Err(err).Str("conversation_id", key.conversation).Str("bot_id", key.bot).Msg("查询机器人的命令失败")
				return
			}
			entry.list = list
		}()
	}
	select {
	case <-entry.ready:
		return entry.list
	case <-ctx.Done():
		return nil
	}
}

func (s *Service) askBotCommands(ctx context.Context, conversation *domainchat.Conversation, bot, viewer *domainuser.User) ([]BotCommand, error) {
	switch {
	case bot.FederationID() != "":
		if s.federatedBotCommands == nil {
			return nil, nil
		}
		return s.federatedBotCommands(ctx, conversation.ID(), bot.FederationID())
	case bot.IsShadow() || s.localBotCommands == nil:
		return nil, nil
	}
	return s.localBotCommands(ctx, conversation, bot, viewer)
}
