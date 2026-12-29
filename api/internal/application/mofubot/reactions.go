package mofubot

import (
	"cmp"
	"context"
	"strings"
	"unicode"

	appchat "violet-api/internal/application/chat"
	domainchat "violet-api/internal/domain/chat"
	"violet-api/internal/domain/shared"
)

// RoomReactions 是 RoomChat 的可选扩展接口，负责以机器人身份添加或移除消息表情回应。
type RoomReactions interface {
	AddMessageReaction(ctx context.Context, in appchat.AddMessageReactionInput) error
	RemoveMessageReaction(ctx context.Context, in appchat.RemoveMessageReactionInput) error
}

// ReactionEntry 是站点公开表情库中可用于消息回应的一条映射。
type ReactionEntry struct {
	EmojiID     int32
	Label       string
	Name        string
	Token       string
	TextContent string
}

func reactionCandidateLabel(textContent, token, name string) string {
	for _, raw := range []string{textContent, token, name} {
		v := strings.TrimSpace(raw)
		if v == "" || len(v) > 100 || strings.ContainsFunc(v, unicode.IsSpace) {
			continue
		}
		return v
	}
	return ""
}

func reactionLabels(entries []ReactionEntry, limit int) []string {
	if len(entries) == 0 || limit <= 0 {
		return nil
	}
	n := min(len(entries), limit)
	out := make([]string, 0, n)
	for _, e := range entries[:n] {
		out = append(out, e.Label)
	}
	return out
}

// SetReactionCatalog 更新机器人用于消息回应的表情映射表。
func (r *Rooms) SetReactionCatalog(entries []ReactionEntry) {
	byKey := make(map[string]int32, len(entries)*3)
	byID := make(map[int32]string, len(entries))
	register := func(raw string, id int32) {
		k := strings.ToLower(strings.TrimSpace(raw))
		if k == "" {
			return
		}
		if _, exists := byKey[k]; !exists {
			byKey[k] = id
		}
	}
	for _, e := range entries {
		if e.EmojiID <= 0 {
			continue
		}
		label := cmp.Or(strings.TrimSpace(e.Label), strings.TrimSpace(e.Token), strings.TrimSpace(e.Name))
		if label != "" {
			byID[e.EmojiID] = label
		}
		register(e.Label, e.EmojiID)
		register(e.TextContent, e.EmojiID)
		register(e.Token, e.EmojiID)
		register(e.Name, e.EmojiID)
		if e.Name != "" {
			register("["+e.Name+"]", e.EmojiID)
		}
	}
	r.reactionMu.Lock()
	r.reactionByKey = byKey
	r.reactionLabelByID = byID
	r.reactionMu.Unlock()
}

func (r *Rooms) resolveReactionEmojiID(label string) (int32, bool) {
	key := strings.ToLower(strings.TrimSpace(label))
	if key == "" {
		return 0, false
	}
	r.reactionMu.RLock()
	defer r.reactionMu.RUnlock()
	if id, ok := r.reactionByKey[key]; ok {
		return id, true
	}
	trimmed := strings.Trim(key, "[]")
	if trimmed != key {
		if id, ok := r.reactionByKey[trimmed]; ok {
			return id, true
		}
	}
	return 0, false
}

func (r *Rooms) reactionLabel(emojiID int32) string {
	r.reactionMu.RLock()
	defer r.reactionMu.RUnlock()
	return r.reactionLabelByID[emojiID]
}

// sendReaction 代表机器人对聊天室里的某条消息添加或取消表情回应。
func (r *Rooms) sendReaction(ctx context.Context, bot *domainchat.Bot, conversationID shared.ID, rx Reaction) error {
	reactions, ok := r.Chat.(RoomReactions)
	if !ok {
		return nil
	}
	messageID, err := shared.ParseID(strings.TrimSpace(rx.MessageID))
	if err != nil {
		return err
	}
	emojiID, ok := r.resolveReactionEmojiID(rx.Emoji)
	if !ok {
		return shared.BadRequest("未找到对应的表情回应：" + rx.Emoji)
	}
	if rx.Remove {
		return reactions.RemoveMessageReaction(ctx, appchat.RemoveMessageReactionInput{
			UserID:         bot.UserID(),
			ConversationID: conversationID,
			MessageID:      messageID,
			EmojiID:        emojiID,
		})
	}
	return reactions.AddMessageReaction(ctx, appchat.AddMessageReactionInput{
		UserID:         bot.UserID(),
		ConversationID: conversationID,
		MessageID:      messageID,
		EmojiID:        emojiID,
	})
}

// MessageReactionChanged 异步把群友给机器人消息点下的表情回应上报给 MofuBot 短期语境。
func (r *Rooms) MessageReactionChanged(ev appchat.MessageReactionEvent) {
	if ev.ConversationID.IsZero() || ev.MessageID.IsZero() || ev.ActorUserID.IsZero() || ev.EmojiID <= 0 {
		return
	}
	r.enqueue(ev.ConversationID.String(), func(ctx context.Context) error {
		return r.reportReactionEvent(ctx, ev)
	})
}

func (r *Rooms) reportReactionEvent(ctx context.Context, ev appchat.MessageReactionEvent) error {
	rc, ok := r.client.(ReactionClient)
	if !ok {
		return nil
	}
	bot, err := r.account(ctx)
	if err != nil || bot == nil {
		return err
	}
	// 只关心别人给机器人自己发言点下的表情回应，忽略机器人自身操作或别人之间的互动。
	if !ev.MessageSenderID.Equal(bot.UserID()) || ev.ActorUserID.Equal(bot.UserID()) {
		return nil
	}
	emoji := r.reactionLabel(ev.EmojiID)
	if emoji == "" {
		return nil
	}
	actorName := ""
	if r.Users != nil {
		if users, err := r.Users.FindByIDs(ctx, []shared.ID{ev.ActorUserID}); err == nil && len(users) > 0 {
			actorName = displayName(users[0])
		}
	}
	return rc.ReportChatReaction(ctx, ChatReactionEvent{
		EventID:     ev.EventID,
		RoomID:      ev.ConversationID.String(),
		RoomName:    strings.TrimSpace(ev.ConversationName),
		MessageID:   ev.MessageID.String(),
		MessageText: clip(strings.TrimSpace(ev.MessageText), 80),
		Emoji:       emoji,
		ActorUserID: ev.ActorUserID.String(),
		ActorName:   actorName,
		Removed:     ev.Removed,
		OccurredAt:  ev.OccurredAt,
	})
}
