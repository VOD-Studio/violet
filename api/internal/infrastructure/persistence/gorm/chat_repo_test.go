package gorm

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

func TestChatRepositoryUpdateMessageReplacesContentAndMedia(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "test.db")), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ChatMessage{}, &model.ChatMessageMedia{}))
	repo := NewChatRepository(db)
	ctx := context.Background()

	messageID := uuid.New()
	conversationID := uuid.New()
	senderID := uuid.New()
	mediaA := uuid.New()
	mediaB := uuid.New()
	mediaC := uuid.New()
	require.NoError(t, db.Create(&model.ChatMessage{
		ID: messageID, ConversationID: conversationID, SenderID: senderID, MessageType: "image",
		Content: "旧说明", IdempotencyKey: "update-1", CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}).Error)
	require.NoError(t, db.Create(&[]model.ChatMessageMedia{
		{MessageID: messageID, MediaID: mediaA, Position: 0},
		{MessageID: messageID, MediaID: mediaB, Position: 1},
	}).Error)

	message, err := repo.FindMessage(ctx, domainshared.IDFromUUID(conversationID), domainshared.IDFromUUID(messageID))
	require.NoError(t, err)
	require.Len(t, message.MediaIDs(), 2)

	editedAt := time.Now().Add(time.Hour)
	require.NoError(t, message.Edit("新说明", []domainshared.ID{domainshared.IDFromUUID(mediaA), domainshared.IDFromUUID(mediaC)}, editedAt))
	require.NoError(t, repo.UpdateMessage(ctx, message))

	reloaded, err := repo.FindMessage(ctx, domainshared.IDFromUUID(conversationID), domainshared.IDFromUUID(messageID))
	require.NoError(t, err)
	require.Equal(t, "新说明", reloaded.Content())
	require.Equal(t, []domainshared.ID{domainshared.IDFromUUID(mediaA), domainshared.IDFromUUID(mediaC)}, reloaded.MediaIDs())
	require.NotNil(t, reloaded.EditedAt())
}

func TestChatRepositoryBotReplyRejectsStaleSnapshot(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "bot-reply.db")), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ChatMessage{}, &model.ChatMessageMedia{}, &model.ChatEvent{}))
	repo := NewChatRepository(db)
	now := time.Now().UTC()
	message, err := domainchat.NewPendingBotMessage(domainshared.NewID(), domainshared.NewID(), "reply-cas", now, nil)
	require.NoError(t, err)
	require.NoError(t, db.Create(messageToPO(message)).Error)
	stale, err := repo.FindMessage(context.Background(), message.ConversationID(), message.ID())
	require.NoError(t, err)
	require.NoError(t, message.AdvanceBotReply("新正文", "", nil, domainchat.BotReplyStreaming, 1, now.Add(time.Second)))
	events, err := repo.UpdateBotReply(context.Background(), message, 0, []domainshared.ID{domainshared.NewID()})
	require.NoError(t, err)
	require.Len(t, events, 1)
	require.NoError(t, stale.AdvanceBotReply("旧正文", "", nil, domainchat.BotReplyStreaming, 1, now.Add(time.Second)))
	_, err = repo.UpdateBotReply(context.Background(), stale, 0, nil)
	require.Error(t, err)
	reloaded, err := repo.FindMessage(context.Background(), message.ConversationID(), message.ID())
	require.NoError(t, err)
	require.Equal(t, "新正文", reloaded.Content())
	require.EqualValues(t, 1, reloaded.BotReply().Revision())
}

// 已读回执的数据基础：阅读位置查询与成员水位列表。
func TestChatRepositoryReadPositions(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "test.db")), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ChatMessage{}, &model.ChatConversationMember{}, &model.ChatReadPosition{}))
	repo := NewChatRepository(db)
	ctx := context.Background()

	conversationID := domainshared.NewID()
	userA := domainshared.NewID()
	userB := domainshared.NewID()
	userC := domainshared.NewID()
	now := time.Now().UTC()
	leftAt := now.Add(-time.Hour)
	require.NoError(t, db.Create(&[]model.ChatConversationMember{
		{ConversationID: conversationID.UUID(), UserID: userA.UUID(), Role: "member", JoinedAt: now.Add(-2 * time.Hour)},
		{ConversationID: conversationID.UUID(), UserID: userB.UUID(), Role: "member", JoinedAt: now.Add(-2 * time.Hour)},
		{ConversationID: conversationID.UUID(), UserID: userC.UUID(), Role: "member", JoinedAt: now.Add(-2 * time.Hour), LeftAt: &leftAt},
	}).Error)

	t1 := now.Add(-30 * time.Minute)
	t2 := now.Add(-20 * time.Minute)
	m1 := domainshared.NewID()
	m2 := domainshared.NewID()
	for _, seed := range []struct {
		id domainshared.ID
		at time.Time
	}{{m1, t1}, {m2, t2}} {
		require.NoError(t, db.Create(&model.ChatMessage{
			ID: seed.id.UUID(), ConversationID: conversationID.UUID(), SenderID: userA.UUID(),
			MessageType: "text", Content: "hi", IdempotencyKey: "k-" + seed.id.String(),
			CreatedAt: seed.at, UpdatedAt: seed.at,
		}).Error)
	}

	// A 读到 m1；C 读到 m2 后离开会话。
	readAtA := now.Add(-10 * time.Minute)
	_, err = repo.SaveReadPosition(ctx, domainchat.ReconstructReadPosition(conversationID, userA, &m1, &readAtA))
	require.NoError(t, err)
	_, err = repo.SaveReadPosition(ctx, domainchat.ReconstructReadPosition(conversationID, userC, &m2, &now))
	require.NoError(t, err)

	pos, err := repo.FindReadPosition(ctx, conversationID, userA)
	require.NoError(t, err)
	require.NotNil(t, pos)
	require.NotNil(t, pos.LastMessageID())
	require.True(t, pos.LastMessageID().Equal(m1))

	missing, err := repo.FindReadPosition(ctx, conversationID, userB)
	require.NoError(t, err)
	require.Nil(t, missing)

	states, err := repo.ListMemberReadStates(ctx, conversationID)
	require.NoError(t, err)
	require.Len(t, states, 2)
	byUser := make(map[domainshared.ID]domainchat.MemberReadState, len(states))
	for _, state := range states {
		byUser[state.UserID] = state
	}
	require.NotNil(t, byUser[userA].LastReadAt)
	require.WithinDuration(t, t1, *byUser[userA].LastReadAt, time.Second)
	require.NotNil(t, byUser[userA].ReadAt)
	require.Nil(t, byUser[userB].LastReadAt)
	require.Nil(t, byUser[userB].ReadAt)
	_, excluded := byUser[userC]
	require.False(t, excluded)
}

func TestChatRepositoryReadPositionDoesNotRegress(t *testing.T) {
	for _, gap := range []time.Duration{0, time.Minute} {
		t.Run(gap.String(), func(t *testing.T) {
			db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "test.db")), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
			require.NoError(t, err)
			require.NoError(t, db.AutoMigrate(&model.ChatMessage{}, &model.ChatReadPosition{}))
			repo := NewChatRepository(db)
			ctx := context.Background()
			conversationID, userID := domainshared.NewID(), domainshared.NewID()
			older := domainshared.IDFromUUID(uuid.MustParse("00000000-0000-0000-0000-000000000001"))
			newer := domainshared.IDFromUUID(uuid.MustParse("00000000-0000-0000-0000-000000000002"))
			now := time.Now().UTC()
			for i, id := range []domainshared.ID{older, newer} {
				at := now.Add(time.Duration(i) * gap)
				require.NoError(t, db.Create(&model.ChatMessage{ID: id.UUID(), ConversationID: conversationID.UUID(), SenderID: userID.UUID(), MessageType: "text", Content: "hi", IdempotencyKey: id.String(), CreatedAt: at, UpdatedAt: at}).Error)
			}
			earlier := now.Add(-time.Minute)
			advanced, err := repo.SaveReadPosition(ctx, domainchat.ReconstructReadPosition(conversationID, userID, &older, &earlier))
			require.NoError(t, err)
			require.True(t, advanced)
			advanced, err = repo.SaveReadPosition(ctx, domainchat.ReconstructReadPosition(conversationID, userID, &newer, &now))
			require.True(t, advanced)
			require.NoError(t, err)
			later := now.Add(time.Hour)
			for _, last := range []*domainshared.ID{&older, &newer, nil} {
				advanced, err = repo.SaveReadPosition(ctx, domainchat.ReconstructReadPosition(conversationID, userID, last, &later))
				require.False(t, advanced)
				require.NoError(t, err)
				position, err := repo.FindReadPosition(ctx, conversationID, userID)
				require.NoError(t, err)
				require.Equal(t, &newer, position.LastMessageID())
				require.True(t, position.ReadAt().Equal(now), "重复或过期上报不修改阅读时间")
			}
		})
	}
}

func TestChatRepositoryBotToolCallsRoundTrip(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "bot-tool-calls.db")), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ChatMessage{}, &model.ChatMessageMedia{}))
	repo := NewChatRepository(db)
	ctx := context.Background()
	now := time.Now().UTC()

	message, err := domainchat.NewPendingBotMessage(domainshared.NewID(), domainshared.NewID(), "tool-calls", now, nil)
	require.NoError(t, err)
	po := messageToPO(message)
	require.Equal(t, "[]", string(po.BotToolCalls), "空快照应落库为空数组")
	require.NoError(t, db.Create(po).Error)

	calls := []domainchat.BotToolCall{
		{ID: "call_1", Name: "web_search", Status: domainchat.BotToolCallRunning, Arguments: `{"q":"x"}`},
		{Name: "fetch_url", Status: domainchat.BotToolCallFailed, Error: "boom", DurationMS: 3120},
	}
	require.NoError(t, message.AdvanceBotReply("", "", calls, domainchat.BotReplyStreaming, 1, now.Add(time.Second)))
	_, err = repo.UpdateBotReply(ctx, message, 0, nil)
	require.NoError(t, err)

	reloaded, err := repo.FindMessage(ctx, message.ConversationID(), message.ID())
	require.NoError(t, err)
	require.Equal(t, calls, reloaded.BotReply().ToolCalls())

	legacyID, legacyConversationID := uuid.New(), uuid.New()
	require.NoError(t, db.Exec(
		`INSERT INTO chat_messages (id, conversation_id, sender_id, message_type, content, idempotency_key, bot_status, bot_thinking, bot_revision, bot_updated_at, created_at, updated_at)
		 VALUES (?, ?, ?, 'text', '旧消息', 'legacy-1', 'completed', '', 1, ?, ?, ?)`,
		legacyID, legacyConversationID, uuid.New(), now, now, now,
	).Error)
	legacy, err := repo.FindMessage(ctx, domainshared.IDFromUUID(legacyConversationID), domainshared.IDFromUUID(legacyID))
	require.NoError(t, err)
	require.NotNil(t, legacy.BotReply())
	require.Empty(t, legacy.BotReply().ToolCalls(), "历史行按列默认值读作空列表")

	require.NoError(t, db.Exec("UPDATE chat_messages SET bot_tool_calls = ? WHERE id = ?", "{broken", message.ID().UUID()).Error)
	degraded, err := repo.FindMessage(ctx, message.ConversationID(), message.ID())
	require.NoError(t, err, "损坏的工具调用 JSON 不应让读取失败")
	require.Empty(t, degraded.BotReply().ToolCalls())
}

func TestChatRepositoryCountUnreadMentionsByConversations(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "unread-mentions.db")), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ChatMessage{}, &model.ChatConversationMember{}, &model.ChatReadPosition{}))
	repo := NewChatRepository(db)
	ctx := context.Background()

	convID := domainshared.NewID()
	viewer := domainshared.NewID()
	other := domainshared.NewID()
	base := time.Now().UTC().Add(-time.Hour)
	require.NoError(t, db.Create(&[]model.ChatConversationMember{
		{ConversationID: convID.UUID(), UserID: viewer.UUID(), Role: "member", JoinedAt: base},
		{ConversationID: convID.UUID(), UserID: other.UUID(), Role: "member", JoinedAt: base},
	}).Error)

	readID := domainshared.NewID()
	deletedAt := base.Add(4 * time.Minute)
	rows := []model.ChatMessage{
		// 已读提及：不计入
		{ID: readID.UUID(), ConversationID: convID.UUID(), SenderID: other.UUID(), MessageType: "text", Content: "@(me:" + viewer.String() + ") 旧消息", IdempotencyKey: "k1", CreatedAt: base.Add(time.Minute), UpdatedAt: base.Add(time.Minute)},
		// 未读直接提及：计入
		{ID: domainshared.NewID().UUID(), ConversationID: convID.UUID(), SenderID: other.UUID(), MessageType: "text", Content: "看看 @(me:" + viewer.String() + ")", IdempotencyKey: "k2", CreatedAt: base.Add(2 * time.Minute), UpdatedAt: base.Add(2 * time.Minute)},
		// 未读全体提及：计入
		{ID: domainshared.NewID().UUID(), ConversationID: convID.UUID(), SenderID: other.UUID(), MessageType: "text", Content: "@(all:all) 通知", IdempotencyKey: "k3", CreatedAt: base.Add(3 * time.Minute), UpdatedAt: base.Add(3 * time.Minute)},
		// 未读但已删除：不计入
		{ID: domainshared.NewID().UUID(), ConversationID: convID.UUID(), SenderID: other.UUID(), MessageType: "text", Content: "@(me:" + viewer.String() + ") 已删", IdempotencyKey: "k4", DeletedAt: &deletedAt, CreatedAt: base.Add(4 * time.Minute), UpdatedAt: base.Add(4 * time.Minute)},
		// 自己发出的 @all：不计入
		{ID: domainshared.NewID().UUID(), ConversationID: convID.UUID(), SenderID: viewer.UUID(), MessageType: "text", Content: "@(all:all) 自己发的", IdempotencyKey: "k5", CreatedAt: base.Add(5 * time.Minute), UpdatedAt: base.Add(5 * time.Minute)},
		// 未读普通消息：不计入提及
		{ID: domainshared.NewID().UUID(), ConversationID: convID.UUID(), SenderID: other.UUID(), MessageType: "text", Content: "普通聊天", IdempotencyKey: "k6", CreatedAt: base.Add(6 * time.Minute), UpdatedAt: base.Add(6 * time.Minute)},
		// 大写 UUID 提及：计入（PG/SQLite 均忽略大小写）
		{ID: domainshared.NewID().UUID(), ConversationID: convID.UUID(), SenderID: other.UUID(), MessageType: "text", Content: "大小写 @(me:" + strings.ToUpper(viewer.String()) + ")", IdempotencyKey: "k7", CreatedAt: base.Add(7 * time.Minute), UpdatedAt: base.Add(7 * time.Minute)},
		// 其他前缀的全体提及 @(everyone:all)：计入（与 hasMentionAll 一致）
		{ID: domainshared.NewID().UUID(), ConversationID: convID.UUID(), SenderID: other.UUID(), MessageType: "text", Content: "@(everyone:all) 开会", IdempotencyKey: "k8", CreatedAt: base.Add(8 * time.Minute), UpdatedAt: base.Add(8 * time.Minute)},
		// 仅含 :uuid) 而无 @( 前缀的普通文本：不计入
		{ID: domainshared.NewID().UUID(), ConversationID: convID.UUID(), SenderID: other.UUID(), MessageType: "text", Content: "日志 ref:" + viewer.String() + ")", IdempotencyKey: "k9", CreatedAt: base.Add(9 * time.Minute), UpdatedAt: base.Add(9 * time.Minute)},
		// 系统消息含 @(all:all)：不计入
		{ID: domainshared.NewID().UUID(), ConversationID: convID.UUID(), SenderID: other.UUID(), MessageType: "system", Content: "@(all:all) 系统通知", IdempotencyKey: "k10", CreatedAt: base.Add(10 * time.Minute), UpdatedAt: base.Add(10 * time.Minute)},
	}
	require.NoError(t, db.Create(&rows).Error)
	readUUID := readID.UUID()
	readAt := base.Add(time.Minute)
	require.NoError(t, db.Create(&model.ChatReadPosition{
		ConversationID: convID.UUID(),
		UserID:         viewer.UUID(),
		LastMessageID:  &readUUID,
		ReadAt:         &readAt,
	}).Error)

	counts, err := repo.CountUnreadMentionsByConversations(ctx, []domainshared.ID{convID}, viewer)
	require.NoError(t, err)
	require.EqualValues(t, 4, counts[convID.String()])

	totalMentions, err := repo.CountAllUnreadMentions(ctx, viewer)
	require.NoError(t, err)
	require.EqualValues(t, 4, totalMentions)
}
