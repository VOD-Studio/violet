import type { AggregatedReaction } from "@entities/reaction/model/types";
import { apiDelete, apiGet, apiGetPaged, apiPatch, apiPost, apiPut } from "@shared/api/request";
import type {
	ChatBotCommands,
	ChatConversation,
	ChatMember,
	ChatMessage,
	ChatReadPosition,
	ChatSettings,
	ChatUnreadCount,
	ChatUser,
	CreateConversationInput,
	EditChatMessageInput,
	PushConfig,
	PushSubscriptionInput,
	SendMessageInput,
	SetMemberSilencedInput,
} from "../model/types";

export const fetchChatConversations = (cursor?: string, limit = 20, signal?: AbortSignal) =>
	apiGetPaged<ChatConversation>("/chat/conversations", {
		params: { cursor, limit },
		signal,
	});

export const fetchChatContacts = (query = "", cursor?: string, limit = 50, signal?: AbortSignal) =>
	apiGetPaged<ChatUser>("/chat/contacts", {
		params: { q: query.trim() || undefined, cursor, limit },
		signal,
	});

export const fetchChatConversation = (id: string, signal?: AbortSignal) =>
	apiGet<ChatConversation>(`/chat/conversations/${id}`, { signal });

export const fetchChatMembers = (id: string) =>
	apiGet<ChatMember[]>(`/chat/conversations/${id}/members`);
export const fetchChatBotCommands = (id: string) =>
	apiGet<ChatBotCommands[]>(`/chat/conversations/${id}/commands`);

export const fetchChatMessages = (id: string, cursor?: string, limit = 50, signal?: AbortSignal) =>
	apiGetPaged<ChatMessage>(`/chat/conversations/${id}/messages`, {
		params: { cursor, limit },
		signal,
	});

export const fetchChatMessageReactions = (conversationID: string, messageID: string) =>
	apiGet<AggregatedReaction[]>(
		`/chat/conversations/${conversationID}/messages/${messageID}/reactions`,
	);

export const fetchChatReadPositions = (conversationID: string, signal?: AbortSignal) =>
	apiGet<ChatReadPosition[]>(`/chat/conversations/${conversationID}/read-positions`, { signal });

export const fetchChatUser = (username: string) =>
	apiGet<ChatUser>(`/chat/users/${encodeURIComponent(username)}`);

export const fetchChatUnreadCount = (signal?: AbortSignal) =>
	apiGet<ChatUnreadCount>("/chat/unread-count", { signal });

export const createChatConversation = (input: CreateConversationInput) =>
	apiPost<ChatConversation>("/chat/conversations", input);

export const renameChatConversation = (id: string, title: string) =>
	apiPatch<ChatConversation>(`/chat/conversations/${id}`, { title });

export const inviteChatMember = (id: string, userId: string) =>
	apiPost<null>(`/chat/conversations/${id}/members`, { user_id: userId });

/** 移出时一并删掉他的消息、以后不能再加入，都不能只靠重新邀请恢复。 */
export interface RemoveMemberOptions {
	clear_messages?: boolean;
	ban?: boolean;
}

export const removeChatMember = (id: string, userId: string, options: RemoveMemberOptions = {}) =>
	apiDelete<null>(`/chat/conversations/${id}/members/${userId}`, { params: options });

export const setChatMuted = (id: string, muted: boolean) =>
	apiPatch<{ conversation_id: string; is_muted: boolean }>(`/chat/conversations/${id}/mute`, {
		muted,
	});

/** 放到自己的列表最前面，至多 10 个。 */
export const setConversationPinned = (id: string, pinned: boolean) =>
	apiPatch<null>(`/chat/conversations/${id}/pin`, { pinned });

export const deleteChatMessage = (conversationID: string, messageID: string) =>
	apiDelete<null>(`/chat/conversations/${conversationID}/messages/${messageID}`);
export const editChatMessage = (
	conversationID: string,
	messageID: string,
	input: EditChatMessageInput,
) => apiPatch<ChatMessage>(`/chat/conversations/${conversationID}/messages/${messageID}`, input);

export const leaveChatConversation = (id: string) =>
	apiDelete<null>(`/chat/conversations/${id}/members/me`);

export const sendChatMessage = (id: string, input: SendMessageInput, idempotencyKey: string) =>
	apiPost<ChatMessage>(`/chat/conversations/${id}/messages`, input, {
		headers: { "Idempotency-Key": idempotencyKey },
		// 同时在传文件时，慢线路上要排一会儿队，默认的 15 秒会误报没发出去
		timeout: 60_000,
	});

const videoQualityPath = (conversationID: string, messageID: string, quality: string) =>
	`/chat/conversations/${conversationID}/messages/${messageID}/videos/${quality}`;

/** 给自己发的视频补上一档。 */
export const attachVideoQuality = (
	conversationID: string,
	messageID: string,
	quality: string,
	mediaID: string,
) => apiPut<null>(videoQualityPath(conversationID, messageID, quality), { media_id: mediaID });

/** 放弃还没传的一档，看的人不再等它。 */
export const dropVideoQuality = (conversationID: string, messageID: string, quality: string) =>
	apiDelete<null>(videoQualityPath(conversationID, messageID, quality));

export const addChatMessageReaction = (
	conversationID: string,
	messageID: string,
	emojiID: number,
) =>
	apiPost<null>(`/chat/conversations/${conversationID}/messages/${messageID}/reactions`, {
		emoji_id: emojiID,
	});

export const removeChatMessageReaction = (
	conversationID: string,
	messageID: string,
	emojiID: number,
) =>
	apiDelete<null>(
		`/chat/conversations/${conversationID}/messages/${messageID}/reactions/${emojiID}`,
	);

export const markChatRead = (id: string, messageId?: string) =>
	apiPost<{ conversation_id: string; unread_count: number }>(`/chat/conversations/${id}/read`, {
		message_id: messageId,
	});

export const setChatTyping = (id: string, isTyping: boolean) =>
	apiPost<null>(`/chat/conversations/${id}/typing`, { is_typing: isTyping });

export const fetchChatPushConfig = (endpointHash?: string) =>
	apiGet<PushConfig>("/chat/push/config", { params: { endpoint_hash: endpointHash } });

export const saveChatPushSubscription = (input: PushSubscriptionInput) =>
	apiPost<null>("/chat/push/subscription", input);

export const deleteChatPushSubscription = (endpoint: string) =>
	apiDelete<null>("/chat/push/subscription", { data: { endpoint } });

export const chatEventStreamURL = "/api/v1/chat/events";

export const fetchChatSettings = () => apiGet<ChatSettings>("/chat/settings");

export const updateChatSettings = (settings: Partial<ChatSettings>) =>
	apiPatch<ChatSettings>("/chat/settings", settings);

export const setBotSpeaking = (id: string, userId: string, allowed: boolean) =>
	apiPatch<{ user_id: string; can_speak: boolean }>(
		`/chat/conversations/${id}/members/${userId}/speaking`,
		{ allowed },
	);

export const setMemberSilenced = (id: string, userId: string, input: SetMemberSilencedInput) =>
	apiPatch<ChatMember>(`/chat/conversations/${id}/members/${userId}/silence`, input);

export const setMemberRole = (id: string, userId: string, role: "admin" | "member") =>
	apiPatch<ChatMember>(`/chat/conversations/${id}/members/${userId}/role`, { role });
