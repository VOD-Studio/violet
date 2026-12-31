package chat

import (
	"context"
	"time"

	"violet-api/internal/domain/shared"
)

// ConversationCursor 会话列表游标。
type ConversationCursor struct {
	// Pinned 上一页末会话是否置顶；置顶的排在前面。
	Pinned bool
	// UpdatedAt 上一页末会话更新时间。
	UpdatedAt time.Time
	// ID 上一页末会话 ID，用于同一时间戳下稳定排序。
	ID shared.ID
}

// MessageCursor 消息历史游标。
type MessageCursor struct {
	// CreatedAt 上一页末消息创建时间。
	CreatedAt time.Time
	// ID 上一页末消息 ID，用于同一时间戳下稳定排序。
	ID shared.ID
}

// ConversationRepository 聊天持久化端口。
type ConversationRepository interface {
	// FindByIDForMember 按会话 ID 查找当前有效成员可见的会话。
	FindByIDForMember(ctx context.Context, conversationID, userID shared.ID) (*Conversation, error)
	// FindDirect 查找两个用户之间已存在的一对一会话。
	FindDirect(ctx context.Context, userA, userB shared.ID) (*Conversation, error)
	// ListForMember 列出用户加入的会话，包括被移出、还能翻旧消息的房间（带 Removal）。
	ListForMember(ctx context.Context, userID shared.ID, cursor *ConversationCursor, limit int) ([]*Conversation, error)
	// SaveConversation 保存新会话。
	SaveConversation(ctx context.Context, conversation *Conversation, members []*Member) error
	// RenameConversation 修改房间名称并更新时间。
	RenameConversation(ctx context.Context, conversation *Conversation) error
	// DeleteConversation 删除已无成员的私有房间。
	DeleteConversation(ctx context.Context, conversationID shared.ID) error
	// ListMembers 列出会话成员；includeInactive 控制是否包含已离开成员。
	ListMembers(ctx context.Context, conversationID shared.ID, includeInactive bool) ([]*Member, error)
	// FindMember 查找会话成员记录。
	FindMember(ctx context.Context, conversationID, userID shared.ID) (*Member, error)
	// SaveMember 新增或重新激活成员，已经在里面的不变；在不能再加入的名单里时返回 ErrMemberBanned。
	SaveMember(ctx context.Context, member *Member) error
	// LeaveMember 标记成员离开。role 是离开前读到的身份，此后才成为房主的不能直接离开。
	LeaveMember(ctx context.Context, conversationID, userID shared.ID, role MemberRole, now time.Time) error
	// RemoveMember 移出成员，按参数保留他翻旧消息的权利或加进不能再加入的名单。
	RemoveMember(ctx context.Context, in RemoveMemberInput) error
	// TransferOwnership 原子更新会话房主，原来的房主成为房管；接手的人已经不在时什么都不改。
	TransferOwnership(ctx context.Context, conversationID, previousOwnerID, nextOwnerID shared.ID, now time.Time) error
	// ListCoMemberIDs 列出与用户同在任一会话中的其他有效成员（去重，不含自己）。
	ListCoMemberIDs(ctx context.Context, userID shared.ID) ([]shared.ID, error)
	// SetMemberSilenced 更新成员是否被房主禁言。
	SetMemberSilenced(ctx context.Context, conversationID, userID shared.ID, silenced bool) error
	// FindSaved 查找用户的收藏会话。
	FindSaved(ctx context.Context, userID shared.ID) (*Conversation, error)
	// SetMemberPinned 置顶会话或取消，超过 MaxPinnedConversations 时返回冲突。
	SetMemberPinned(ctx context.Context, conversationID, userID shared.ID, at *time.Time) error
	// FindPoll 读取消息的投票与全部票；消息不是投票或已删除时返回 nil。
	FindPoll(ctx context.Context, messageID shared.ID) (*Poll, error)
	// SavePollVote 记下一个人的选择，换掉之前的；optionIDs 为空时收回。
	SavePollVote(ctx context.Context, messageID, userID shared.ID, optionIDs []string, now time.Time) error
	// ClosePoll 结束投票，已结束时不变。
	ClosePoll(ctx context.Context, messageID shared.ID, now time.Time) error
	// ListVideoRenditions 批量读取视频消息的各档清晰度，没有分档的消息不在结果里。
	ListVideoRenditions(ctx context.Context, messageIDs []shared.ID) (map[shared.ID][]VideoRendition, error)
	// AttachVideoRendition 补上还没传完的一档；消息已删除或这一档不再等待时返回未找到。
	AttachVideoRendition(ctx context.Context, messageID shared.ID, rendition VideoRendition) error
	// DropPendingVideoRendition 去掉还没传完的一档，已经传好的不动。
	DropPendingVideoRendition(ctx context.Context, messageID shared.ID, quality VideoQuality) error
	// PinMessage 置顶一条消息，已置顶时不变，超过 MaxPinnedMessages 时返回冲突。
	PinMessage(ctx context.Context, message *Message, userID shared.ID, now time.Time) error
	// UnpinMessages 取消置顶；messageIDs 为空时取消会话的全部置顶。
	UnpinMessages(ctx context.Context, conversationID shared.ID, messageIDs []shared.ID) error
	// ListPins 按消息时间正序列出会话的置顶。
	ListPins(ctx context.Context, conversationID shared.ID) ([]MessagePin, error)
	// SetMemberMuted 更新当前成员的会话通知静音状态。
	SetMemberMuted(ctx context.Context, conversationID, userID shared.ID, muted bool) error

	// SaveEvent 为指定用户追加聊天事件并返回持久化序号。
	SaveEvent(ctx context.Context, userIDs []shared.ID, eventType ChatEventType, payload map[string]any) ([]Event, error)
	FindMessageByIdempotency(ctx context.Context, conversationID, senderID shared.ID, key string) (*Message, error)
	// SaveMessage 保存消息、更新时间和成员事件。
	SaveMessage(ctx context.Context, message *Message, recipientIDs []shared.ID, payload map[string]any) ([]Event, error)
	// ListMessages 按创建时间倒序列出会话历史。
	ListMessages(ctx context.Context, conversationID shared.ID, cursor *MessageCursor, limit int) ([]*Message, error)
	// FindMessage 查找当前会话中的消息。
	FindMessage(ctx context.Context, conversationID, messageID shared.ID) (*Message, error)
	// SearchMessages 在一个会话的全部历史里找消息。
	SearchMessages(ctx context.Context, query MessageQuery) ([]*Message, error)
	// DeleteMessage 标记消息删除，并在同一事务写入收件人的 message.deleted 事件。
	DeleteMessage(ctx context.Context, message *Message, recipientIDs []shared.ID) ([]Event, error)
	// UpdateMessage 保存发送者的消息编辑结果（正文、编辑时间与媒体关联），并在同一事务写入收件人的 message.updated 事件。
	UpdateMessage(ctx context.Context, message *Message, recipientIDs []shared.ID) ([]Event, error)
	// UpdateBotReply 保存正在生成的回复；它已被删除或已经结束时返回冲突。
	// 回复结束时在同一事务写入收件人的 message.updated 事件，中途更新不写事件。
	UpdateBotReply(ctx context.Context, message *Message, recipientIDs []shared.ID) ([]Event, error)

	// SaveReadPosition 原子推进阅读位置，推进时在同一事务写入收件人的 read.advanced 事件。
	// 重复或更早的位置不更新也不写事件；返回是否发生推进。
	SaveReadPosition(ctx context.Context, position *ReadPosition, recipientIDs []shared.ID, payload map[string]any) (bool, []Event, error)
	// CountUnread 统计用户在指定会话中的未读消息数。
	CountUnread(ctx context.Context, conversationID, userID shared.ID) (int64, error)
	// CountAllUnread 统计用户全部会话的未读消息数。
	CountAllUnread(ctx context.Context, userID shared.ID) (int64, error)

	// FindReadPosition 查找用户在会话中的阅读位置；从未标记过时返回 (nil, nil)。
	FindReadPosition(ctx context.Context, conversationID, userID shared.ID) (*ReadPosition, error)
	// ListMemberReadStates 列出会话当前有效成员的已读水位（含从未标记的成员）。
	ListMemberReadStates(ctx context.Context, conversationID shared.ID) ([]MemberReadState, error)

	// FindEventsAfter 查找用户事件流中指定序号之后的事件。
	FindEventsAfter(ctx context.Context, userID shared.ID, afterSequence int64, limit int) ([]Event, error)
	// SavePushSubscription 保存或更新浏览器推送订阅。
	SavePushSubscription(ctx context.Context, subscription *PushSubscription) error
	// DeletePushSubscription 删除失效的推送订阅。
	DeletePushSubscription(ctx context.Context, userID shared.ID, endpoint string) error
	// ListPushSubscriptions 列出用户全部推送订阅。
	ListPushSubscriptions(ctx context.Context, userID shared.ID) ([]*PushSubscription, error)
}

var (
	// ErrConversationNotFound 会话不存在或当前用户不可见。
	ErrConversationNotFound = shared.NotFound("会话")
	// ErrMemberNotFound 成员不存在或已离开。
	ErrMemberNotFound = shared.NotFound("会话成员")
	// ErrMemberBanned 对方在不能再加入的名单里。
	ErrMemberBanned = shared.Conflict("对方在不能再加入的名单里，先由房主或房管放行")
	// ErrMessageNotFound 消息不存在或不属于会话。
	ErrMessageNotFound = shared.NotFound("消息")
	// ErrDirectConversationExists 私聊已存在时由应用层转为返回既有会话。
	ErrDirectConversationExists = shared.Conflict("私聊已存在")
)

// UserSettingsRepository 聊天用户设置端口，目前只有在线状态的可见性。
type UserSettingsRepository interface {
	// HiddenOnline 返回 ids 中选择对其他成员隐身的用户。
	HiddenOnline(ctx context.Context, ids []shared.ID) (map[shared.ID]bool, error)
	// SetHideOnline 保存用户是否对其他成员隐身。
	SetHideOnline(ctx context.Context, userID shared.ID, hide bool) error
}
