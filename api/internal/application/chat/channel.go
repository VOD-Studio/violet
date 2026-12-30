package chat

import (
	"context"
	"time"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
)

// channelPreviewLimit 未加入的用户最多预览最近这么多条消息，翻看更早的历史需要加入。
const channelPreviewLimit = 30

// ChannelDTO 频道目录项。
type ChannelDTO struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Description string `json:"description"`
	// MemberCount 当前在场人数（含 Bot）。
	MemberCount int `json:"member_count"`
	// Joined 查看者是否已加入；加入后它同时出现在会话列表里。
	Joined bool `json:"joined"`
	// Muted 查看者是否静音该频道。
	Muted bool `json:"muted"`
	// ArchivedAt 归档时间；未归档为 null。
	ArchivedAt *string  `json:"archived_at"`
	CreatedAt  string   `json:"created_at"`
	Bots       []BotRef `json:"bots,omitempty"`
}

// BotRef 频道里在场的 Bot。
type BotRef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// ChannelInput 站长创建或修改频道的参数；BotIDs 为 nil 时不改在场 Bot。
type ChannelInput struct {
	Title       string
	Description string
	BotIDs      []domainshared.ID
}

// WithChannels 注入频道目录端口。
func (s *Service) WithChannels(repo domainchat.ChannelRepository) *Service {
	s.channels = repo
	return s
}

// WithChannelBots 注入可以加进频道的机器人。
func (s *Service) WithChannelBots(list func(context.Context) ([]BotRef, error)) *Service {
	s.channelBotOptions = list
	return s
}

// ChannelBotOptions 返回站长可以加进频道的机器人。
func (s *Service) ChannelBotOptions(ctx context.Context) ([]BotRef, error) {
	if s.channelBotOptions == nil {
		return []BotRef{}, nil
	}
	return s.channelBotOptions(ctx)
}

func (s *Service) channelRepo() (domainchat.ChannelRepository, error) {
	if s.channels == nil {
		return nil, domainshared.Internal("频道未启用", nil)
	}
	return s.channels, nil
}

func formatOptionalTime(t *time.Time) *string {
	if t == nil {
		return nil
	}
	v := t.UTC().Format(time.RFC3339)
	return &v
}

func channelToDTO(summary domainchat.ChannelSummary) ChannelDTO {
	c := summary.Channel
	return ChannelDTO{
		ID: c.ID().String(), Title: c.Title(), Description: c.Description(),
		MemberCount: summary.MemberCount, Joined: summary.Joined, Muted: summary.Muted,
		ArchivedAt: formatOptionalTime(c.ArchivedAt()), CreatedAt: c.CreatedAt.UTC().Format(time.RFC3339),
	}
}

// ListChannels 频道目录：登录用户看到全部未归档频道及自己的加入状态；
// 自己已加入的归档频道也列出（带归档时间），会话列表只拉第一页时成员仍能从目录点回去看历史。
func (s *Service) ListChannels(ctx context.Context, viewerID domainshared.ID) ([]ChannelDTO, error) {
	repo, err := s.channelRepo()
	if err != nil {
		return nil, err
	}
	rows, err := repo.ListChannels(ctx, viewerID, true)
	if err != nil {
		return nil, err
	}
	out := make([]ChannelDTO, 0, len(rows))
	for _, row := range rows {
		if row.Channel.IsArchived() && !row.Joined {
			continue
		}
		out = append(out, channelToDTO(row))
	}
	return out, nil
}

// GetChannel 读取单个频道（含已归档，供已加入的成员查看）。
func (s *Service) GetChannel(ctx context.Context, viewerID, channelID domainshared.ID) (ChannelDTO, error) {
	repo, err := s.channelRepo()
	if err != nil {
		return ChannelDTO{}, err
	}
	rows, err := repo.ListChannels(ctx, viewerID, true)
	if err != nil {
		return ChannelDTO{}, err
	}
	for _, row := range rows {
		if row.Channel.ID().Equal(channelID) {
			if row.Channel.IsArchived() && !row.Joined {
				return ChannelDTO{}, domainchat.ErrConversationNotFound
			}
			return channelToDTO(row), nil
		}
	}
	return ChannelDTO{}, domainchat.ErrConversationNotFound
}

// PreviewChannelMessages 未加入的用户预览频道最近的消息；归档频道只对成员可见。
func (s *Service) PreviewChannelMessages(ctx context.Context, viewerID, channelID domainshared.ID) (ListResult[MessageDTO], error) {
	repo, err := s.channelRepo()
	if err != nil {
		return ListResult[MessageDTO]{}, err
	}
	channel, err := repo.FindChannel(ctx, channelID)
	if err != nil {
		return ListResult[MessageDTO]{}, err
	}
	if channel.IsArchived() {
		if _, err := s.repo.FindByIDForMember(ctx, channelID, viewerID); err != nil {
			return ListResult[MessageDTO]{}, err
		}
	}
	page, err := s.listMessagePage(ctx, viewerID, channelID, nil, channelPreviewLimit)
	if err != nil {
		return ListResult[MessageDTO]{}, err
	}
	page.HasMore, page.NextCursor = false, ""
	return page, nil
}

// JoinChannel 登录用户无需邀请加入频道；重复加入是幂等的。
func (s *Service) JoinChannel(ctx context.Context, userID, channelID domainshared.ID) (ConversationDTO, error) {
	repo, err := s.channelRepo()
	if err != nil {
		return ConversationDTO{}, err
	}
	channel, err := repo.FindChannel(ctx, channelID)
	if err != nil {
		return ConversationDTO{}, err
	}
	if member, err := s.repo.FindMember(ctx, channelID, userID); err == nil && member.IsActive() {
		return s.conversationDTO(ctx, channel, userID, true)
	}
	if channel.IsArchived() {
		return ConversationDTO{}, domainchat.ErrChannelArchived
	}
	user, err := s.users.FindByID(ctx, userID)
	if err != nil {
		return ConversationDTO{}, err
	}
	if user.IsShadow() {
		return ConversationDTO{}, domainshared.Forbidden("远端用户不能加入本站频道")
	}
	if err := s.repo.SaveMember(ctx, mustMember(channelID, userID, domainchat.MemberMember, s.now())); err != nil {
		return ConversationDTO{}, err
	}
	if err := s.saveSystemMessage(ctx, channelID, userID, userToDTO(user).DisplayName+"加入了频道"); err != nil {
		return ConversationDTO{}, err
	}
	if err := s.notifyChannelMembership(ctx, channelID, userID); err != nil {
		return ConversationDTO{}, err
	}
	return s.conversationDTO(ctx, channel, userID, true)
}

// notifyChannelMembership 加入者刷新会话列表，其余成员刷新成员列表。
func (s *Service) notifyChannelMembership(ctx context.Context, channelID, userID domainshared.ID) error {
	created, err := s.repo.SaveEvent(ctx, []domainshared.ID{userID}, domainchat.EventConversationCreated, map[string]any{"conversation_id": channelID.String()})
	if err != nil {
		return err
	}
	members, err := s.repo.ListMembers(ctx, channelID, false)
	if err != nil {
		return err
	}
	changed, err := s.repo.SaveEvent(ctx, withoutID(memberIDs(members), userID), domainchat.EventMemberChanged, map[string]any{
		"conversation_id": channelID.String(), "user_id": userID.String(),
	})
	if err != nil {
		return err
	}
	s.notifyEvents(ctx, append(created, changed...))
	return nil
}

// --- 站长管理 ---

// AdminListChannels 后台频道列表，含已归档与在场 Bot。
func (s *Service) AdminListChannels(ctx context.Context) ([]ChannelDTO, error) {
	repo, err := s.channelRepo()
	if err != nil {
		return nil, err
	}
	rows, err := repo.ListChannels(ctx, domainshared.ID{}, true)
	if err != nil {
		return nil, err
	}
	out := make([]ChannelDTO, len(rows))
	for i, row := range rows {
		out[i] = channelToDTO(row)
		if out[i].Bots, err = s.channelBots(ctx, row.Channel.ID()); err != nil {
			return nil, err
		}
	}
	return out, nil
}

// CreateChannel 站长创建频道，并让选定的 Bot 在场。
func (s *Service) CreateChannel(ctx context.Context, adminID domainshared.ID, in ChannelInput) (ChannelDTO, error) {
	channel, err := domainchat.NewChannel(adminID, in.Title, in.Description, s.now())
	if err != nil {
		return ChannelDTO{}, err
	}
	// 先确认选定的 Bot 都存在，再落库频道：Bot 失效时整次创建失败且不留下频道，重试不会建出重复的。
	wantBots, err := s.resolveChannelBots(ctx, in.BotIDs)
	if err != nil {
		return ChannelDTO{}, err
	}
	if err := s.repo.SaveConversation(ctx, channel, nil); err != nil {
		return ChannelDTO{}, err
	}
	if err := s.applyChannelBots(ctx, channel.ID(), wantBots); err != nil {
		return ChannelDTO{}, err
	}
	return s.adminChannel(ctx, channel.ID())
}

// UpdateChannel 修改频道名称、简介；BotIDs 非 nil 时同步在场 Bot。
func (s *Service) UpdateChannel(ctx context.Context, channelID domainshared.ID, in ChannelInput) (ChannelDTO, error) {
	repo, err := s.channelRepo()
	if err != nil {
		return ChannelDTO{}, err
	}
	channel, err := repo.FindChannel(ctx, channelID)
	if err != nil {
		return ChannelDTO{}, err
	}
	if err := channel.UpdateChannelProfile(in.Title, in.Description, s.now()); err != nil {
		return ChannelDTO{}, err
	}
	// 同样先校验 Bot，免得名称已保存、在场 Bot 却因失效 ID 没更新。
	var wantBots map[domainshared.ID]bool
	if in.BotIDs != nil {
		if wantBots, err = s.resolveChannelBots(ctx, in.BotIDs); err != nil {
			return ChannelDTO{}, err
		}
	}
	if err := repo.UpdateChannel(ctx, channel); err != nil {
		return ChannelDTO{}, err
	}
	if in.BotIDs != nil {
		if err := s.applyChannelBots(ctx, channelID, wantBots); err != nil {
			return ChannelDTO{}, err
		}
	}
	if err := s.notifyChannelChanged(ctx, channelID); err != nil {
		return ChannelDTO{}, err
	}
	return s.adminChannel(ctx, channelID)
}

// SetChannelArchived 归档或恢复频道；归档保留成员与历史，只是不能再加入或发言。
func (s *Service) SetChannelArchived(ctx context.Context, channelID domainshared.ID, archived bool) (ChannelDTO, error) {
	repo, err := s.channelRepo()
	if err != nil {
		return ChannelDTO{}, err
	}
	channel, err := repo.FindChannel(ctx, channelID)
	if err != nil {
		return ChannelDTO{}, err
	}
	if err := channel.SetArchived(archived, s.now()); err != nil {
		return ChannelDTO{}, err
	}
	if err := repo.UpdateChannel(ctx, channel); err != nil {
		return ChannelDTO{}, err
	}
	if err := s.notifyChannelChanged(ctx, channelID); err != nil {
		return ChannelDTO{}, err
	}
	return s.adminChannel(ctx, channelID)
}

// notifyChannelChanged 站长改了频道名称、简介、在场 Bot 或归档状态后，通知在场成员刷新会话、成员与命令目录，
// 正开着频道的人不必等下一次重新拉取才看到新配置。
func (s *Service) notifyChannelChanged(ctx context.Context, channelID domainshared.ID) error {
	members, err := s.repo.ListMembers(ctx, channelID, false)
	if err != nil {
		return err
	}
	if len(members) == 0 {
		return nil
	}
	events, err := s.repo.SaveEvent(ctx, memberIDs(members), domainchat.EventMemberChanged, map[string]any{
		"conversation_id": channelID.String(),
	})
	if err != nil {
		return err
	}
	s.notifyEvents(ctx, events)
	return nil
}

func (s *Service) adminChannel(ctx context.Context, channelID domainshared.ID) (ChannelDTO, error) {
	rows, err := s.AdminListChannels(ctx)
	if err != nil {
		return ChannelDTO{}, err
	}
	for _, row := range rows {
		if row.ID == channelID.String() {
			return row, nil
		}
	}
	return ChannelDTO{}, domainchat.ErrConversationNotFound
}

// channelBots 频道当前在场的 Bot。
func (s *Service) channelBots(ctx context.Context, channelID domainshared.ID) ([]BotRef, error) {
	out := []BotRef{}
	if s.botRepo == nil {
		return out, nil
	}
	members, err := s.repo.ListMembers(ctx, channelID, false)
	if err != nil {
		return nil, err
	}
	bots, err := s.botRepo.ListByUserIDs(ctx, memberIDs(members))
	if err != nil {
		return nil, err
	}
	for _, bot := range bots {
		out = append(out, BotRef{ID: bot.ID().String(), Name: bot.Name()})
	}
	return out, nil
}

// resolveChannelBots 把选定的 Bot ID 解析成它们的账号 ID；任一 Bot 不存在即报错，不做任何写入。
// 返回 nil 表示 Bot 未启用且没有选 Bot，此时不必同步。
func (s *Service) resolveChannelBots(ctx context.Context, botIDs []domainshared.ID) (map[domainshared.ID]bool, error) {
	if len(botIDs) == 0 && s.botRepo == nil {
		return nil, nil
	}
	if s.botRepo == nil {
		return nil, domainshared.Internal("Bot 未启用", nil)
	}
	want := make(map[domainshared.ID]bool, len(botIDs))
	for _, id := range uniqueIDs(botIDs) {
		bot, err := s.botRepo.FindByID(ctx, id)
		if err != nil {
			return nil, err
		}
		want[bot.UserID()] = true
	}
	return want, nil
}

// applyChannelBots 让在场 Bot 与 want 一致：缺的加入，多的离开，真人成员不受影响。want 为 nil 时不做任何事。
func (s *Service) applyChannelBots(ctx context.Context, channelID domainshared.ID, want map[domainshared.ID]bool) error {
	if want == nil {
		return nil
	}
	current, err := s.channelBots(ctx, channelID)
	if err != nil {
		return err
	}
	now := s.now()
	for _, ref := range current {
		id, _ := domainshared.ParseID(ref.ID)
		bot, err := s.botRepo.FindByID(ctx, id)
		if err != nil {
			return err
		}
		if want[bot.UserID()] {
			delete(want, bot.UserID())
			continue
		}
		if err := s.repo.LeaveMember(ctx, channelID, bot.UserID(), domainchat.MemberMember, now); err != nil {
			return err
		}
	}
	for userID := range want {
		if err := s.repo.SaveMember(ctx, mustMember(channelID, userID, domainchat.MemberMember, now)); err != nil {
			return err
		}
	}
	return nil
}
