package chat

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	v1 "github.com/VOD-Studio/kizuna/adapter/v1"
	"github.com/google/uuid"

	appshared "violet-api/internal/application/shared"
	apptweet "violet-api/internal/application/tweet"
	domainchat "violet-api/internal/domain/chat"
	domainchatreaction "violet-api/internal/domain/chatreaction"
	domainshared "violet-api/internal/domain/shared"
	domainupload "violet-api/internal/domain/upload"
	domainuser "violet-api/internal/domain/user"
)

// conversationBatchReader 由真实 GORM 仓储实现的可选批量接口，消除列表页 N+1 查询；
// 测试用内存桩无需实现全部方法，未实现时自动回退到逐条查询。
type conversationBatchReader interface {
	CountUnreadByConversations(ctx context.Context, conversationIDs []domainshared.ID, userID domainshared.ID) (map[string]int64, error)
	ListLatestMessages(ctx context.Context, conversationIDs []domainshared.ID) (map[string]*domainchat.Message, error)
	ListMembersByConversations(ctx context.Context, conversationIDs []domainshared.ID) (map[string][]*domainchat.Member, error)
	FindMessagesByIDs(ctx context.Context, conversationID domainshared.ID, messageIDs []domainshared.ID) (map[string]*domainchat.Message, error)
}

type conversationUnreadMentionReader interface {
	CountUnreadMentionsByConversations(ctx context.Context, conversationIDs []domainshared.ID, userID domainshared.ID) (map[string]int64, error)
}

type fileBatchReader interface {
	FindByIDs(ctx context.Context, ids []domainshared.ID) ([]*domainupload.File, error)
}

// messageHydrationCache 一次请求内批量预取用户、文件、表情、Bot、联邦媒体与推文快照，避免每条消息重复打库。
type messageHydrationCache struct {
	users          map[string]*domainuser.User
	files          map[string]*domainupload.File
	customEmojis   map[domainshared.ID]CustomEmojiRefDTO
	replies        map[string]*domainchat.Message
	bots           map[string]*domainchat.Bot
	botsMissing    map[string]bool
	tweets         map[string]apptweet.TweetDTO
	federatedMedia map[uuid.UUID][]v1.MediaItem
	hasFedBatch    bool
	videos         map[domainshared.ID][]domainchat.VideoRendition
	queued         map[domainshared.ID]bool
}

func (s *Service) preloadMessageBatch(
	ctx context.Context,
	messages []*domainchat.Message,
	viewerUserID domainshared.ID,
	conversationID *domainshared.ID,
	extraUserIDs []domainshared.ID,
) (*messageHydrationCache, error) {
	cache := &messageHydrationCache{
		users:        make(map[string]*domainuser.User),
		files:        make(map[string]*domainupload.File),
		customEmojis: make(map[domainshared.ID]CustomEmojiRefDTO),
		replies:      make(map[string]*domainchat.Message),
		bots:         make(map[string]*domainchat.Bot),
		botsMissing:  make(map[string]bool),
		tweets:       make(map[string]apptweet.TweetDTO),
	}

	// 1. 批量加载同会话内被引用的消息（仅在列表页提供了 conversationID 时做批量预取）。
	if conversationID != nil {
		replyIDs := make([]domainshared.ID, 0)
		seenReply := make(map[string]struct{})
		for _, m := range messages {
			if m == nil || m.DeletedAt() != nil || m.ReplyToID() == nil {
				continue
			}
			key := m.ReplyToID().String()
			if _, ok := seenReply[key]; !ok {
				seenReply[key] = struct{}{}
				replyIDs = append(replyIDs, *m.ReplyToID())
			}
		}
		if len(replyIDs) > 0 {
			if batch, ok := s.repo.(conversationBatchReader); ok {
				loaded, err := batch.FindMessagesByIDs(ctx, *conversationID, replyIDs)
				if err != nil {
					return nil, err
				}
				cache.replies = loaded
			}
		}
	}

	// 2. 统一收集所有需要的用户 ID、文件 ID、自定义表情 ID、推文 ID。
	userIDSet := make(map[string]struct{})
	userIDs := make([]domainshared.ID, 0, len(extraUserIDs)+len(messages))
	addUser := func(id domainshared.ID) {
		if id.IsZero() {
			return
		}
		key := id.String()
		if _, ok := userIDSet[key]; ok {
			return
		}
		userIDSet[key] = struct{}{}
		userIDs = append(userIDs, id)
	}
	for _, id := range extraUserIDs {
		addUser(id)
	}

	fileIDSet := make(map[string]struct{})
	fileIDs := make([]domainshared.ID, 0)
	addFile := func(id domainshared.ID) {
		if id.IsZero() {
			return
		}
		key := id.String()
		if _, ok := fileIDSet[key]; ok {
			return
		}
		fileIDSet[key] = struct{}{}
		fileIDs = append(fileIDs, id)
	}

	emojiIDSet := make(map[domainshared.ID]struct{})
	emojiIDs := make([]domainshared.ID, 0)
	tweetIDSet := make(map[string]struct{})
	tweetIDs := make([]domainshared.ID, 0)

	var err error
	if cache.videos, err = s.loadVideoRenditions(ctx, messages); err != nil {
		return nil, err
	}
	if cache.queued, err = s.loadBotQueue(ctx, messages); err != nil {
		return nil, err
	}
	for _, renditions := range cache.videos {
		for _, rendition := range renditions {
			if rendition.MediaID != nil {
				addFile(*rendition.MediaID)
			}
		}
	}
	for _, m := range messages {
		if m == nil {
			continue
		}
		addUser(m.SenderID())
		if m.DeletedAt() != nil {
			continue
		}
		if origin := m.ForwardedFrom(); origin != nil {
			addUser(*origin)
		}
		if m.HasTextContent() {
			content := m.Content()
			mentionIDs, _ := parseMentionTokens(content)
			for _, id := range mentionIDs {
				addUser(id)
			}
			if s.customEmojis != nil && strings.Contains(content, "[") {
				cleaned := appshared.WithoutInlineImagePlaceholders(content)
				for _, match := range customEmojiBodyPattern.FindAllString(cleaned, -1) {
					if len(match) < 2 {
						continue
					}
					if id, ok := appshared.ParseCustomEmojiToken(match[1 : len(match)-1]); ok {
						if _, seen := emojiIDSet[id]; !seen {
							emojiIDSet[id] = struct{}{}
							emojiIDs = append(emojiIDs, id)
						}
					}
				}
			}
		}
		for _, mediaID := range m.MediaIDs() {
			addFile(mediaID)
		}
		if m.SharedTweetID() != nil {
			key := m.SharedTweetID().String()
			if _, seen := tweetIDSet[key]; !seen {
				tweetIDSet[key] = struct{}{}
				tweetIDs = append(tweetIDs, *m.SharedTweetID())
			}
		}
	}
	for _, reply := range cache.replies {
		if reply == nil {
			continue
		}
		addUser(reply.SenderID())
		if reply.DeletedAt() == nil {
			mentionIDs, _ := parseMentionTokens(reply.Content())
			for _, id := range mentionIDs {
				addUser(id)
			}
			if ids := reply.MediaIDs(); len(ids) > 0 {
				addFile(ids[0])
			}
		}
	}

	// 3. 批量查用户。
	if len(userIDs) > 0 {
		loadedUsers, err := s.users.FindByIDs(ctx, userIDs)
		if err != nil {
			return nil, err
		}
		for _, u := range loadedUsers {
			cache.users[u.GetID().String()] = u
		}
	}

	// 4. 批量查文件（若底层仓储支持 FindByIDs）。
	if len(fileIDs) > 0 && s.files != nil {
		if batchFiles, ok := s.files.(fileBatchReader); ok {
			loadedFiles, err := batchFiles.FindByIDs(ctx, fileIDs)
			if err != nil {
				return nil, err
			}
			for _, f := range loadedFiles {
				cache.files[f.ID().String()] = f
			}
		}
	}

	// 5. 批量查自定义表情（零值 viewerUserID 表示事件共享基础水合，自定义表情按收件人单独解析）。
	if len(emojiIDs) > 0 && s.customEmojis != nil && !viewerUserID.IsZero() {
		refs, err := s.customEmojis.ResolveByIDs(ctx, emojiIDs, viewerUserID)
		if err != nil {
			return nil, err
		}
		cache.customEmojis = refs
	}

	// 6. 仅在确实有推文分享时批量查推文。
	if len(tweetIDs) > 0 && s.tweetReader != nil {
		items, err := s.tweetReader.GetByIDs(ctx, tweetIDs)
		if err != nil {
			return nil, err
		}
		for _, item := range items {
			cache.tweets[item.ID] = item
		}
	}

	// 7. 批量预取同会话内远端联邦成员消息的附件元数据，消除分页消息 N+1。
	if conversationID != nil && s.federationMediaBatch != nil {
		fedMsgIDs := make([]uuid.UUID, 0)
		seenFed := make(map[uuid.UUID]struct{})
		collectFed := func(m *domainchat.Message) {
			if m == nil || m.DeletedAt() != nil || !messageMayHaveFederatedMedia(m) {
				return
			}
			u := cache.users[m.SenderID().String()]
			if u == nil || u.FederationID() == "" {
				return
			}
			id := m.ID().UUID()
			if _, ok := seenFed[id]; ok {
				return
			}
			seenFed[id] = struct{}{}
			fedMsgIDs = append(fedMsgIDs, id)
		}
		for _, m := range messages {
			collectFed(m)
		}
		for _, reply := range cache.replies {
			collectFed(reply)
		}
		if len(fedMsgIDs) > 0 {
			loaded, err := s.federationMediaBatch(ctx, conversationID.UUID(), fedMsgIDs)
			if err != nil {
				return nil, err
			}
			cache.federatedMedia = loaded
			cache.hasFedBatch = true
		}
	}

	return cache, nil
}

func (s *Service) userFromCache(ctx context.Context, cache *messageHydrationCache, id domainshared.ID) (*domainuser.User, error) {
	if cache != nil {
		if u, ok := cache.users[id.String()]; ok {
			return u, nil
		}
	}
	u, err := s.users.FindByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if u == nil {
		return nil, domainshared.NotFound("用户")
	}
	if cache != nil {
		cache.users[id.String()] = u
	}
	return u, nil
}

func (s *Service) mediaDTOFromCache(ctx context.Context, cache *messageHydrationCache, message *domainchat.Message, id domainshared.ID) (*MediaDTO, error) {
	if cache != nil {
		if file, ok := cache.files[id.String()]; ok {
			return localMediaDTO(message, file), nil
		}
	}
	return s.mediaDTO(ctx, message, id)
}

func (s *Service) botFromCache(ctx context.Context, cache *messageHydrationCache, userID domainshared.ID) (*domainchat.Bot, error) {
	if s.botRepo == nil {
		return nil, domainchat.ErrBotNotFound
	}
	key := userID.String()
	if cache != nil {
		if b, ok := cache.bots[key]; ok {
			return b, nil
		}
		if cache.botsMissing[key] {
			return nil, domainchat.ErrBotNotFound
		}
	}
	b, err := s.botRepo.FindByUserID(ctx, userID)
	if errors.Is(err, domainchat.ErrBotNotFound) {
		if cache != nil {
			cache.botsMissing[key] = true
		}
		return nil, err
	}
	if err != nil {
		return nil, err
	}
	if cache != nil {
		cache.bots[key] = b
	}
	return b, nil
}

func (s *Service) resolveCustomEmoteFromCache(ctx context.Context, cache *messageHydrationCache, content string, viewerUserID domainshared.ID) (map[string]CustomEmojiRefDTO, error) {
	if cache == nil {
		return s.resolveCustomEmote(ctx, content, viewerUserID)
	}
	if s.customEmojis == nil || content == "" || !strings.Contains(content, "[") {
		return nil, nil
	}
	cleaned := appshared.WithoutInlineImagePlaceholders(content)
	result := make(map[string]CustomEmojiRefDTO)
	for _, token := range customEmojiBodyPattern.FindAllString(cleaned, -1) {
		if len(token) < 2 {
			continue
		}
		id, ok := appshared.ParseCustomEmojiToken(token[1 : len(token)-1])
		if !ok {
			continue
		}
		if ref, found := cache.customEmojis[id]; found {
			ref.CustomEmojiID = id.String()
			result[token] = ref
		}
	}
	if len(result) == 0 {
		return nil, nil
	}
	return result, nil
}

func (s *Service) resolveMentionsFromCache(ctx context.Context, cache *messageHydrationCache, content string) (map[string]UserDTO, error) {
	if cache == nil {
		return s.resolveMentions(ctx, content)
	}
	ids, tokensByID := parseMentionTokens(content)
	if len(ids) == 0 {
		return nil, nil
	}
	result := make(map[string]UserDTO, len(tokensByID))
	for _, id := range ids {
		user, ok := cache.users[id.String()]
		if !ok {
			continue
		}
		dto := userToDTO(user)
		for _, token := range tokensByID[id] {
			result[token] = dto
		}
	}
	if len(result) == 0 {
		return nil, nil
	}
	return result, nil
}

func messageMayHaveFederatedMedia(message *domainchat.Message) bool {
	switch message.Type() {
	case domainchat.MessageImage, domainchat.MessageVideo, domainchat.MessageVoice, domainchat.MessageFile:
		return true
	}
	return strings.Contains(message.Content(), "![img:")
}

func (s *Service) hydrateMessageDTO(
	ctx context.Context,
	cache *messageHydrationCache,
	message *domainchat.Message,
	reactions []domainchatreaction.AggregatedReaction,
	viewerUserID domainshared.ID,
) (MessageDTO, error) {
	sender, err := s.userFromCache(ctx, cache, message.SenderID())
	if err != nil {
		return MessageDTO{}, err
	}
	dto := MessageDTO{
		ID:             message.ID().String(),
		ConversationID: message.ConversationID().String(),
		Sender:         userToDTO(sender),
		Type:           string(message.Type()),
		Reactions:      messageReactionDTOs(reactions),
		CreatedAt:      message.CreatedAt().Format(time.RFC3339Nano),
	}
	if message.SenderID().Equal(viewerUserID) {
		dto.ClientMessageID = message.IdempotencyKey()
	}
	if message.DeletedAt() != nil {
		dto.IsDeleted, dto.IsRecalled = true, message.IsRecalled()
		deletedAt := message.DeletedAt().Format(time.RFC3339Nano)
		dto.DeletedAt = &deletedAt
		dto.Reactions = []MessageReactionDTO{}
		return dto, nil
	}
	dto.BotQueued = cache.queued[message.ID()]
	if reply := message.BotReply(); reply != nil {
		details := reply.Details()
		botReply := &BotReplyDTO{
			Status: string(reply.StatusAt(s.now())), Revision: reply.Revision(), UpdatedAt: reply.UpdatedAt().Format(time.RFC3339Nano),
			ToolCalls: botToolCallDTOs(reply.ToolCalls()),
			Model:     details.Model, Tokens: details.Tokens, DurationMS: details.DurationMS,
			Stoppable:     !reply.Settled() && details.Reference != "" && s.botReplyControl != nil,
			StoppedByUser: details.StoppedByUser, Problem: details.Problem, Reason: details.Reason, ResetsAt: details.ResetsAt,
			Choices: details.Choices, Approval: details.Approval, Picks: details.Picks,
		}
		if s.botRepo != nil {
			bot, err := s.botFromCache(ctx, cache, message.SenderID())
			if err != nil && !errors.Is(err, domainchat.ErrBotNotFound) {
				return MessageDTO{}, err
			}
			if err == nil {
				if bot.ShowThinking() {
					botReply.Thinking = reply.Thinking()
				} else {
					botReply.ToolCalls = slices.DeleteFunc(botReply.ToolCalls, func(c BotToolCallDTO) bool { return c.Kind == domainchat.BotStepThink })
				}
				botReply.ThinkingDefaultExpanded = bot.ThinkingDefaultExpanded()
			}
		}
		dto.BotReply = botReply
	}
	if origin := message.ForwardedFrom(); origin != nil {
		if author, err := s.userFromCache(ctx, cache, *origin); err == nil {
			from := userToDTO(author)
			dto.ForwardedFrom = &from
		}
	}
	if message.EditedAt() != nil {
		editedAt := message.EditedAt().Format(time.RFC3339Nano)
		dto.EditedAt = &editedAt
	}
	if message.Type() == domainchat.MessageSystem {
		dto.Content = message.Content()
	}
	if message.HasTextContent() {
		dto.Content = message.Content()
		dto.CustomEmote, err = s.resolveCustomEmoteFromCache(ctx, cache, dto.Content, viewerUserID)
		if err != nil {
			return MessageDTO{}, err
		}
		dto.Mentions, err = s.resolveMentionsFromCache(ctx, cache, dto.Content)
		if err != nil {
			return MessageDTO{}, err
		}
	}
	if message.SharedTweetID() != nil {
		dto.SharedTweet, err = s.sharedTweetDTO(ctx, *message.SharedTweetID(), cache.tweets)
		if err != nil {
			return MessageDTO{}, err
		}
	}
	if song := message.MusicShare(); song != nil {
		dto.MusicShare = &MusicShareDTO{TrackID: song.TrackID, Title: song.Title, Artists: song.Artists, DurationMS: song.DurationMS, CoverURL: song.CoverURL}
	}
	for _, mediaID := range message.MediaIDs() {
		media, err := s.mediaDTOFromCache(ctx, cache, message, mediaID)
		if err != nil {
			return MessageDTO{}, err
		}
		if media.Qualities, err = s.videoQualityDTOs(ctx, cache, message); err != nil {
			return MessageDTO{}, err
		}
		dto.Media = append(dto.Media, *media)
	}
	if sender.FederationID() != "" && (s.federationMedia != nil || (cache != nil && cache.hasFedBatch)) && messageMayHaveFederatedMedia(message) {
		media, err := s.federatedMediaDTOsFromCache(ctx, cache, message)
		if err != nil {
			return MessageDTO{}, err
		}
		if len(media) > 0 {
			dto.Type, dto.Media = string(federatedMediaMessageType(media)), media
		}
	}
	dto.Poll, err = s.messagePoll(ctx, message, viewerUserID)
	if err != nil {
		return MessageDTO{}, err
	}
	dto.Card, err = s.messageFederationCard(ctx, message)
	if err != nil {
		return MessageDTO{}, err
	}
	if message.ReplyToID() != nil {
		var target *domainchat.Message
		if cache != nil {
			target = cache.replies[message.ReplyToID().String()]
		}
		if target == nil && cache == nil {
			var findErr error
			target, findErr = s.repo.FindMessage(ctx, message.ConversationID(), *message.ReplyToID())
			if findErr != nil && !errors.Is(findErr, domainchat.ErrMessageNotFound) {
				return MessageDTO{}, findErr
			}
		} else if target == nil {
			// 若未通过批量 Reader 预取（如内存桩），单条补查。
			if _, isBatch := s.repo.(conversationBatchReader); !isBatch {
				var findErr error
				target, findErr = s.repo.FindMessage(ctx, message.ConversationID(), *message.ReplyToID())
				if findErr != nil && !errors.Is(findErr, domainchat.ErrMessageNotFound) {
					return MessageDTO{}, findErr
				}
			}
		}
		if target != nil {
			dto.ReplyTo, err = s.hydrateMessageReferenceDTO(ctx, cache, target)
			if err != nil {
				return MessageDTO{}, err
			}
		}
	}
	return dto, nil
}

func (s *Service) hydrateMessageReferenceDTO(ctx context.Context, cache *messageHydrationCache, message *domainchat.Message) (*MessageReferenceDTO, error) {
	sender, err := s.userFromCache(ctx, cache, message.SenderID())
	if err != nil {
		return nil, err
	}
	dto := &MessageReferenceDTO{ID: message.ID().String(), Sender: userToDTO(sender), Type: string(message.Type())}
	if message.DeletedAt() != nil {
		dto.IsDeleted, dto.IsRecalled = true, message.IsRecalled()
		return dto, nil
	}
	if message.HasTextContent() {
		mentions, err := s.resolveMentionsFromCache(ctx, cache, message.Content())
		if err != nil {
			return nil, err
		}
		dto.Content = truncatePreview(humanizeMentionTokens(stripChatEmojiTokens(stripChatImageTokens(message.Content())), mentions), 120)
	}
	if ids := message.MediaIDs(); len(ids) > 0 {
		dto.Media, err = s.mediaDTOFromCache(ctx, cache, message, ids[0])
		if err != nil {
			return nil, err
		}
	} else if sender.FederationID() != "" && (s.federationMedia != nil || (cache != nil && cache.hasFedBatch)) && messageMayHaveFederatedMedia(message) {
		media, err := s.federatedMediaDTOsFromCache(ctx, cache, message)
		if err != nil {
			return nil, err
		}
		if len(media) > 0 {
			dto.Type, dto.Media = string(federatedMediaMessageType(media)), &media[0]
		}
	}
	return dto, nil
}

// hydrateConversationList 批量水合会话列表，将每页 20 条会话的 SQL 次数从 ~200 次压至固定个位数。
func (s *Service) hydrateConversationList(ctx context.Context, conversations []*domainchat.Conversation, userID domainshared.ID) ([]ConversationDTO, error) {
	if len(conversations) == 0 {
		return []ConversationDTO{}, nil
	}
	batch, ok := s.repo.(conversationBatchReader)
	if !ok {
		out := make([]ConversationDTO, 0, len(conversations))
		for _, conv := range conversations {
			dto, err := s.conversationDTO(ctx, conv, userID, true)
			if err != nil {
				return nil, err
			}
			out = append(out, dto)
		}
		return out, nil
	}

	convIDs := make([]domainshared.ID, 0, len(conversations))
	for _, conv := range conversations {
		convIDs = append(convIDs, conv.ID())
	}

	unreadByConv, err := batch.CountUnreadByConversations(ctx, convIDs, userID)
	if err != nil {
		return nil, err
	}
	var unreadMentionsByConv map[string]int64
	if mentionReader, ok := s.repo.(conversationUnreadMentionReader); ok {
		unreadMentionsByConv, err = mentionReader.CountUnreadMentionsByConversations(ctx, convIDs, userID)
		if err != nil {
			return nil, err
		}
	}
	latestByConv, err := batch.ListLatestMessages(ctx, convIDs)
	if err != nil {
		return nil, err
	}
	membersByConv, err := batch.ListMembersByConversations(ctx, convIDs)
	if err != nil {
		return nil, err
	}
	for _, conv := range conversations {
		if conv.Removal() == nil {
			continue
		}
		key := conv.ID().String()
		membersByConv[key] = readableMembers(conv, membersByConv[key])
		before, err := s.repo.ListMessages(ctx, conv.ID(), cursorFor(conv, nil), 1)
		if err != nil {
			return nil, err
		}
		delete(latestByConv, key)
		if len(before) > 0 {
			latestByConv[key] = before[0]
		}
	}
	var federationRooms map[uuid.UUID]v1.Room
	if s.federationRoomsBatch != nil {
		roomUUIDs := make([]uuid.UUID, 0, len(conversations))
		for _, conv := range conversations {
			roomUUIDs = append(roomUUIDs, conv.ID().UUID())
		}
		federationRooms, err = s.federationRoomsBatch(ctx, roomUUIDs)
		if err != nil {
			return nil, err
		}
	}

	extraUserIDs := make([]domainshared.ID, 0, len(conversations)*3)
	allMemberIDs := make([]domainshared.ID, 0, len(conversations)*3)
	latestMessages := make([]*domainchat.Message, 0, len(latestByConv))
	for _, conv := range conversations {
		extraUserIDs = append(extraUserIDs, conv.OwnerID())
		for _, m := range membersByConv[conv.ID().String()] {
			extraUserIDs = append(extraUserIDs, m.UserID())
			allMemberIDs = append(allMemberIDs, m.UserID())
		}
		if msg := latestByConv[conv.ID().String()]; msg != nil {
			latestMessages = append(latestMessages, msg)
		}
	}

	active, err := s.activeBotReplies(ctx, conversations, membersByConv, userID)
	if err != nil {
		return nil, err
	}
	for _, replies := range active {
		latestMessages = append(latestMessages, replies...)
	}

	cache, err := s.preloadMessageBatch(ctx, latestMessages, userID, nil, extraUserIDs)
	if err != nil {
		return nil, err
	}
	hidden, err := s.hiddenOnline(ctx, uniqueIDs(allMemberIDs))
	if err != nil {
		return nil, err
	}

	out := make([]ConversationDTO, 0, len(conversations))
	for _, conv := range conversations {
		owner, err := s.userFromCache(ctx, cache, conv.OwnerID())
		if err != nil {
			return nil, err
		}
		convKey := conv.ID().String()
		dto := ConversationDTO{
			ID:                 convKey,
			Kind:               string(conv.Kind()),
			Title:              conv.Title(),
			Description:        conv.Description(),
			ArchivedAt:         formatOptionalTime(conv.ArchivedAt()),
			Owner:              userToDTO(owner),
			UnreadCount:        unreadByConv[convKey],
			UnreadMentionCount: unreadMentionsByConv[convKey],
			CreatedAt:          conv.CreatedAt.Format(time.RFC3339Nano),
			UpdatedAt:          conv.UpdatedAt.Format(time.RFC3339Nano),
		}
		s.fillRoomDTO(ctx, &dto, conv)
		if federationRooms != nil {
			if room, exists := federationRooms[conv.ID().UUID()]; exists {
				roomCopy := room
				dto.Federation = &roomCopy
			}
		} else if s.federationRoom != nil {
			room, err := s.federationRoom(ctx, conv.ID().UUID())
			if err != nil {
				return nil, err
			}
			dto.Federation = &room
		}
		if latest := latestByConv[convKey]; latest != nil {
			// 会话列表预览不需要加载表情反应。
			lastDTO, err := s.hydrateMessageDTO(ctx, cache, latest, nil, userID)
			if err != nil {
				return nil, err
			}
			dto.LastMessage = &lastDTO
		}
		for _, reply := range active[convKey] {
			replyDTO, err := s.hydrateMessageDTO(ctx, cache, reply, nil, userID)
			if err != nil {
				return nil, err
			}
			dto.ActiveReplies = append(dto.ActiveReplies, replyDTO)
		}
		members := membersByConv[convKey]
		memberDTOs := make([]MemberDTO, 0, len(members))
		for _, member := range members {
			if member.UserID().Equal(userID) {
				dto.IsPinned = member.PinnedAt() != nil
			}
			u := cache.users[member.UserID().String()]
			if u == nil {
				continue
			}
			online := !u.IsBot() && s.isOnline(member.UserID()) && (member.UserID().Equal(userID) || !hidden[member.UserID()])
			memberDTOs = append(memberDTOs, MemberDTO{
				User:           userToDTO(u),
				Role:           string(member.Role()),
				JoinedAt:       member.JoinedAt().Format(time.RFC3339Nano),
				IsMuted:        member.IsMuted(),
				Online:         online,
				CanSpeak:       !member.IsSilenced(),
				SilencedUntil:  formatOptionalTime(member.SilencedUntil()),
				SilencedReason: member.SilencedReason(),
			})
		}
		dto.Members = memberDTOs
		out = append(out, dto)
	}
	return out, nil
}
