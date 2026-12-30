package gorm

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	domainchat "violet-api/internal/domain/chat"
	domainshared "violet-api/internal/domain/shared"
	"violet-api/internal/infrastructure/persistence/gorm/model"
)

// 数据与事件同事务：事件写不进去时，编辑、删除、回复和阅读位置都不能单独生效，否则其他成员永远收不到变化。
func TestChatRepositoryRollsBackWhenEventFails(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "test.db")), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.ChatConversation{}, &model.ChatMessage{}, &model.ChatMessageMedia{}, &model.ChatReadPosition{}, &model.ChatEvent{}))
	repo, ctx, now := NewChatRepository(db), context.Background(), time.Now().UTC()
	conversationID, sender, peer := domainshared.NewID(), domainshared.NewID(), domainshared.NewID()
	recipients := []domainshared.ID{sender, peer}
	message, err := domainchat.NewTextMessage(conversationID, sender, "原文", "tx-1", now, nil)
	require.NoError(t, err)
	_, err = repo.SaveMessage(ctx, message, recipients, nil)
	require.NoError(t, err)
	reply, err := domainchat.NewBotReplyMessage(conversationID, sender, "tx-2", now, nil)
	require.NoError(t, err)
	require.NoError(t, reply.AdvanceBotReply(domainchat.BotReplyUpdate{Content: "一半", Status: domainchat.BotReplyStreaming}, now))
	_, err = repo.SaveMessage(ctx, reply, recipients, nil)
	require.NoError(t, err)

	last := message.ID()
	position := domainchat.ReconstructReadPosition(conversationID, peer, &last, &now)
	require.NoError(t, message.Edit("改过", nil, now.Add(time.Second)))
	require.NoError(t, reply.AdvanceBotReply(domainchat.BotReplyUpdate{Content: "写完", Status: domainchat.BotReplyCompleted}, now.Add(time.Second)))

	require.NoError(t, db.Migrator().RenameTable("chat_events", "chat_events_off"))
	_, err = repo.UpdateMessage(ctx, message, recipients)
	require.Error(t, err)
	_, err = repo.UpdateBotReply(ctx, reply, recipients)
	require.Error(t, err)
	_, _, err = repo.SaveReadPosition(ctx, position, recipients, map[string]any{})
	require.Error(t, err)
	stored, err := repo.FindMessage(ctx, conversationID, message.ID())
	require.NoError(t, err)
	require.Equal(t, "原文", stored.Content())
	storedReply, err := repo.FindMessage(ctx, conversationID, reply.ID())
	require.NoError(t, err)
	require.Equal(t, "一半", storedReply.Content())
	read, err := repo.FindReadPosition(ctx, conversationID, peer)
	require.NoError(t, err)
	require.Nil(t, read)

	require.NoError(t, db.Migrator().RenameTable("chat_events_off", "chat_events"))
	events, err := repo.UpdateMessage(ctx, message, recipients)
	require.NoError(t, err)
	require.Len(t, events, 2)
	require.Equal(t, message.ID().String(), events[0].Payload["message_id"])
	events, err = repo.UpdateBotReply(ctx, reply, recipients)
	require.NoError(t, err)
	require.Len(t, events, 2)
	advanced, events, err := repo.SaveReadPosition(ctx, position, []domainshared.ID{sender}, map[string]any{"user_id": peer.String()})
	require.NoError(t, err)
	require.True(t, advanced)
	require.Len(t, events, 1)
	advanced, events, err = repo.SaveReadPosition(ctx, position, []domainshared.ID{sender}, map[string]any{"user_id": peer.String()})
	require.NoError(t, err)
	require.False(t, advanced)
	require.Empty(t, events)

	require.NoError(t, message.Delete(sender, now.Add(time.Minute)))
	require.NoError(t, db.Migrator().RenameTable("chat_events", "chat_events_off"))
	_, err = repo.DeleteMessage(ctx, message, recipients)
	require.Error(t, err)
	stored, err = repo.FindMessage(ctx, conversationID, message.ID())
	require.NoError(t, err)
	require.Nil(t, stored.DeletedAt())
}
