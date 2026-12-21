import { useSessionStore } from "@shared/api/session";
import type { PagedResponse } from "@shared/api/types";
import { type InfiniteData, type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { chatEventStreamURL } from "../api/client";
import { chatKeys } from "../api/keys";
import { useChatAlertStore } from "../model/chat-alert-store";
import { useChatPresenceStore } from "../model/chat-presence-store";
import { useChatTypingStore } from "../model/chat-typing-store";
import type {
	BotReply,
	BotToolCall,
	ChatConversation,
	ChatEvent,
	ChatMessage,
	ChatPresenceEventData,
	ChatTypingEventData,
} from "../model/types";

type ChatMessagesCache = InfiniteData<PagedResponse<ChatMessage>, unknown>;

/** 事件发生超过这么久就不再当作「新消息」弹提示（重连补发的是旧消息）。 */
const FRESH_MESSAGE_MS = 60_000;

function mergeCustomEmote(
	queryClient: QueryClient,
	conversationID: string,
	messageID: string,
	customEmote: NonNullable<ChatEvent["custom_emote"]>,
) {
	queryClient.setQueryData<ChatMessagesCache>(chatKeys.messages(conversationID), (current) => {
		if (!current) return current;
		let changed = false;
		const pages = current.pages.map((page) => {
			const data = page.data.map((message) => {
				if (message.id !== messageID) return message;
				changed = true;
				return { ...message, custom_emote: customEmote };
			});
			return changed ? { ...page, data } : page;
		});
		return changed ? { ...current, pages } : current;
	});
}

/**
 * 建立聊天 SSE 事件流，断线由浏览器自动重连并携带 Last-Event-ID。
 *
 * 挂载在站点 Header（登录即建连），聊天图标未读角标全站实时；
 * 房间邀请的 toast 由通知铃铛的 SSE 通道统一弹出，这里不再重复。
 */
export const useChatStream = () => {
	const queryClient = useQueryClient();
	const sessionActive = useSessionStore((state) => state.sessionActive);

	useEffect(() => {
		if (!sessionActive || typeof window === "undefined") return;
		const latestUpdate = new Map<string, number>();
		const stream = new EventSource(chatEventStreamURL);
		stream.onopen = () => {
			useChatPresenceStore.getState().reset();
			// 重连仅刷新会话、未读与消息等实时数据，避免把外观、设置、推送配置等长缓存一并清掉。
			queryClient.invalidateQueries({ queryKey: chatKeys.conversations() });
			queryClient.invalidateQueries({ queryKey: chatKeys.unreadCount() });
			queryClient.invalidateQueries({
				predicate: (query) => {
					const key = query.queryKey;
					return (
						Array.isArray(key) &&
						key[0] === "chat" &&
						(key[1] === "conversation" || key[1] === "messages" || key[1] === "members")
					);
				},
			});
		};
		stream.addEventListener("chat", (event) => {
			try {
				const payload = JSON.parse((event as MessageEvent).data) as ChatEvent;
				if (payload.type === "typing.updated") {
					// 瞬态事件：不进事件表持久化，不参与断线补发（见 CONTEXT.md「输入状态」词条），
					// 只驱动展示状态，不触发任何查询失效。
					const data = payload.data as unknown as ChatTypingEventData;
					if (data.is_typing) {
						useChatTypingStore
							.getState()
							.setTyping(data.conversation_id, data.user_id, data.ttl_ms);
					} else {
						useChatTypingStore
							.getState()
							.clearTyping(data.conversation_id, data.user_id);
					}
					return;
				}
				if (payload.type === "presence.updated") {
					// 与输入状态相同的瞬态事件：只写覆盖层，不触发查询失效。
					const data = payload.data as unknown as ChatPresenceEventData;
					useChatPresenceStore
						.getState()
						.setOnline(data.user_id, data.online, data.ttl_ms);
					return;
				}
				if (payload.type === "read.advanced") {
					// 已读回执同时刷新消息计数与按需加载的名单；
					// 别人的阅读进度不改变我的会话列表与未读角标，不做全量失效。
					const conversationID = payload.data.conversation_id;
					if (typeof conversationID === "string") {
						queryClient.invalidateQueries({
							queryKey: chatKeys.messages(conversationID),
						});
						queryClient.invalidateQueries({
							queryKey: chatKeys.readers(conversationID),
						});
					}
					return;
				}
				if (payload.type === "message.reaction.updated") {
					// 表情回应仅影响对应会话内的消息，不改变会话排序或未读角标。
					const conversationID = payload.data.conversation_id;
					if (typeof conversationID === "string") {
						queryClient.invalidateQueries({
							queryKey: chatKeys.messages(conversationID),
						});
					}
					return;
				}
				const conversationID = payload.data.conversation_id;
				const messageID = payload.data.message_id;
				const botReply = parseBotReply(payload.data.bot_reply);
				// 自定义表情的映射按查看者计算；仅有正文快照时须回查完整消息。
				if (
					payload.type === "message.updated" &&
					typeof conversationID === "string" &&
					typeof messageID === "string" &&
					typeof payload.data.content === "string" &&
					(typeof payload.data.edited_at === "string" || botReply !== undefined) &&
					!hasCustomEmojiToken(payload.data.content)
				) {
					const sequence = Number(payload.id);
					if (Number.isSafeInteger(sequence) && sequence > 0) {
						const updateKey = `${conversationID}:${messageID}`;
						if (sequence <= (latestUpdate.get(updateKey) ?? 0)) return;
						latestUpdate.set(updateKey, sequence);
						const queryKey = chatKeys.messages(conversationID);
						const content = payload.data.content;
						const editedAt = payload.data.edited_at;
						const cached = queryClient.getQueryData<ChatMessagesCache>(queryKey);
						const hasMessage = cached?.pages.some((page) =>
							page.data.some(
								(message) => message.id === messageID && message.type === "text",
							),
						);
						const ready = hasMessage
							? queryClient.cancelQueries({ queryKey })
							: queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false });
						void ready
							.then(() => {
								if (latestUpdate.get(updateKey) !== sequence) return;
								let found = false;
								queryClient.setQueryData<ChatMessagesCache>(queryKey, (current) => {
									if (!current) return current;
									const pages = current.pages.map((page) => {
										let pageChanged = false;
										const data = page.data.map((message) => {
											if (message.id !== messageID || message.type !== "text")
												return message;
											found = true;
											pageChanged = true;
											return {
												...message,
												content,
												...(typeof editedAt === "string"
													? { edited_at: editedAt }
													: {}),
												...(botReply ? { bot_reply: botReply } : {}),
											};
										});
										return pageChanged ? { ...page, data } : page;
									});
									return found ? { ...current, pages } : current;
								});
								if (!found) {
									if (hasMessage)
										void queryClient.invalidateQueries({ queryKey });
									return;
								}
								const updateLastMessage = (
									conversation: ChatConversation,
								): ChatConversation =>
									conversation.last_message?.id === messageID
										? {
												...conversation,
												last_message: {
													...conversation.last_message,
													content,
													...(typeof editedAt === "string"
														? { edited_at: editedAt }
														: {}),
													...(botReply ? { bot_reply: botReply } : {}),
												},
											}
										: conversation;
								queryClient.setQueryData<ChatConversation>(
									chatKeys.conversation(conversationID),
									(current) => (current ? updateLastMessage(current) : current),
								);
								queryClient.setQueryData<PagedResponse<ChatConversation>>(
									chatKeys.conversations(),
									(current) => {
										if (!current) return current;
										const data = current.data.map(updateLastMessage);
										return data.some(
											(item, index) => item !== current.data[index],
										)
											? { ...current, data }
											: current;
									},
								);
							})
							.catch(() => queryClient.invalidateQueries({ queryKey }));
						return;
					}
				}
				if (
					payload.type === "message.created" &&
					typeof conversationID === "string" &&
					typeof messageID === "string" &&
					payload.custom_emote
				) {
					mergeCustomEmote(queryClient, conversationID, messageID, payload.custom_emote);
				}
				// 断线重连补发的旧消息不弹轻提示，只有刚发生的才算「新消息」
				if (
					payload.type === "message.created" &&
					typeof conversationID === "string" &&
					typeof messageID === "string" &&
					typeof payload.data.sender_id === "string" &&
					Date.now() - new Date(payload.occurred_at).getTime() < FRESH_MESSAGE_MS
				) {
					useChatAlertStore.getState().raise({
						conversationID,
						messageID,
						senderID: payload.data.sender_id,
					});
				}
				queryClient.invalidateQueries({ queryKey: chatKeys.conversations() });
				queryClient.invalidateQueries({ queryKey: chatKeys.unreadCount() });
				if (typeof conversationID === "string") {
					queryClient.invalidateQueries({
						queryKey: chatKeys.conversation(conversationID),
					});
					queryClient.invalidateQueries({ queryKey: chatKeys.messages(conversationID) });
					if (payload.type === "member.changed") {
						// 成员变动后，旧的实时覆盖可能对应已不再共处的用户，以重新拉取的成员列表为准。
						useChatPresenceStore.getState().reset();
						queryClient.invalidateQueries({
							queryKey: chatKeys.members(conversationID),
						});
						queryClient.invalidateQueries({
							queryKey: chatKeys.botCommands(conversationID),
						});
					}
				}
			} catch {
				// 畸形事件交给下一次对账请求恢复。
			}
		});
		return () => stream.close();
	}, [queryClient, sessionActive]);
};

function hasCustomEmojiToken(content: string): boolean {
	return /\[[^\]]+:[0-9a-fA-F-]{36}\]/.test(content);
}

const BOT_REPLY_STATUSES = ["pending", "thinking", "streaming", "completed", "failed"];
const TOOL_CALL_STATUSES = ["running", "completed", "failed"];
const MAX_TOOL_CALLS = 32;

function parseBotToolCalls(value: unknown): BotToolCall[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const calls: BotToolCall[] = [];
	for (const item of value) {
		if (calls.length >= MAX_TOOL_CALLS) break;
		if (!item || typeof item !== "object") continue;
		const call = item as Record<string, unknown>;
		if (typeof call.name !== "string" || call.name === "") continue;
		// 缺省状态按 completed 收口；显式出现未知状态则丢弃该条，避免把未知语义画成成功。
		const status = call.status ?? "completed";
		if (typeof status !== "string" || !TOOL_CALL_STATUSES.includes(status)) continue;
		const parsed: BotToolCall = {
			name: call.name,
			status: status as BotToolCall["status"],
		};
		if (typeof call.id === "string" && call.id !== "") parsed.id = call.id;
		if (typeof call.arguments === "string") parsed.arguments = call.arguments;
		if (typeof call.result === "string") parsed.result = call.result;
		if (typeof call.error === "string") parsed.error = call.error;
		if (
			typeof call.duration_ms === "number" &&
			Number.isFinite(call.duration_ms) &&
			call.duration_ms >= 0
		)
			parsed.duration_ms = call.duration_ms;
		calls.push(parsed);
	}
	return calls.length > 0 ? calls : undefined;
}

function parseBotReply(value: unknown): BotReply | undefined {
	if (!value || typeof value !== "object") return undefined;
	const reply = value as Record<string, unknown>;
	if (
		typeof reply.status !== "string" ||
		!BOT_REPLY_STATUSES.includes(reply.status) ||
		typeof reply.revision !== "number" ||
		typeof reply.updated_at !== "string"
	)
		return undefined;
	const parsed: BotReply = {
		status: reply.status as BotReply["status"],
		revision: reply.revision,
		updated_at: reply.updated_at,
	};
	if (typeof reply.thinking === "string") parsed.thinking = reply.thinking;
	if (typeof reply.thinking_default_expanded === "boolean")
		parsed.thinking_default_expanded = reply.thinking_default_expanded;
	const toolCalls = parseBotToolCalls(reply.tool_calls);
	if (toolCalls) parsed.tool_calls = toolCalls;
	return parsed;
}
