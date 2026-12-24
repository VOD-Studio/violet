import { authKeys } from "@features/auth/api/keys";
import { useSessionStore } from "@shared/api/session";
import type { PagedResponse } from "@shared/api/types";
import { type InfiniteData, type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { chatEventStreamURL } from "../api/client";
import { chatKeys } from "../api/keys";
import { playChatNotificationSound, unlockChatSound } from "../lib/chat-sound";
import { contentMentionsUser } from "../lib/conversation";
import { useChatAlertStore } from "../model/chat-alert-store";
import { reconcileChatOutbox } from "../model/chat-outbox";
import { useChatPresenceStore } from "../model/chat-presence-store";
import { useChatStreamStore } from "../model/chat-stream-store";
import { useChatTypingStore } from "../model/chat-typing-store";
import type {
	BotReply,
	BotSource,
	BotToolCall,
	ChatConversation,
	ChatEvent,
	ChatMessage,
	ChatPresenceEventData,
	ChatTypingEventData,
} from "../model/types";

type ChatMessagesCache = InfiniteData<PagedResponse<ChatMessage>, unknown>;

/** 事件发生超过这么久就不再当作「新消息」弹提示或发声（重连补发的是旧消息）。 */
const FRESH_MESSAGE_MS = 60_000;
/** 列表更新到显示出来的余量；会话没打开时靠它清理已送达的本地气泡。 */
const OUTBOX_SETTLE_MS = 1000;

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

const SUB_MS_RE = /\.(\d+)/;

/**
 * 与后端仓储排序 `created_at DESC, id DESC` 保持一致的消息先后比较：
 * 先比较毫秒时间戳，再比较纳秒小数位，最后以消息 ID 字典序决胜。
 */
function compareMessageOrder(
	a: Pick<ChatMessage, "created_at" | "id">,
	b: Pick<ChatMessage, "created_at" | "id">,
): number {
	const msA = Date.parse(a.created_at);
	const msB = Date.parse(b.created_at);
	if (Number.isFinite(msA) && Number.isFinite(msB) && msA !== msB) {
		return msA < msB ? -1 : 1;
	}
	const fracA = (SUB_MS_RE.exec(a.created_at)?.[1] ?? "").padEnd(9, "0").slice(0, 9);
	const fracB = (SUB_MS_RE.exec(b.created_at)?.[1] ?? "").padEnd(9, "0").slice(0, 9);
	if (fracA !== fracB) {
		return fracA < fracB ? -1 : 1;
	}
	if (a.id === b.id) return 0;
	return a.id < b.id ? -1 : 1;
}

/**
 * 将实时消息按时间倒序合入第一页缓存；若本地尚无首页缓存（如首屏请求在途）
 * 或重放消息早于当前首页全部消息，返回 false 由调用方失效消息查询，避免丢失或乱序。
 */
function upsertIncomingMessage(
	queryClient: QueryClient,
	conversationID: string,
	incoming: ChatMessage,
): boolean {
	let needsInvalidate = false;
	queryClient.setQueryData<ChatMessagesCache>(chatKeys.messages(conversationID), (current) => {
		if (!current || current.pages.length === 0) {
			needsInvalidate = true;
			return current;
		}
		let replaced = false;
		const pages = current.pages.map((page) => {
			let pageChanged = false;
			const data = page.data.map((item) => {
				if (
					item.id === incoming.id ||
					(incoming.client_message_id &&
						item.client_message_id === incoming.client_message_id)
				) {
					replaced = true;
					pageChanged = true;
					return {
						...item,
						...incoming,
						// 保留本地已合入的自定义表情或回执字段，避免事件快照缺省覆盖。
						custom_emote: incoming.custom_emote ?? item.custom_emote,
						read_state: incoming.read_state ?? item.read_state,
					};
				}
				return item;
			});
			return pageChanged ? { ...page, data } : page;
		});
		if (replaced) return { ...current, pages };
		const [first, ...rest] = current.pages;
		if (first.data.length > 0) {
			const oldestFirstPage = first.data[first.data.length - 1];
			if (compareMessageOrder(incoming, oldestFirstPage) < 0) {
				needsInvalidate = true;
				return current;
			}
			const insertAt = first.data.findIndex(
				(item) => compareMessageOrder(incoming, item) >= 0,
			);
			const nextData = [...first.data];
			if (insertAt === -1) {
				nextData.push(incoming);
			} else {
				nextData.splice(insertAt, 0, incoming);
			}
			return {
				...current,
				pages: [{ ...first, data: nextData }, ...rest],
			};
		}
		return {
			...current,
			pages: [{ ...first, data: [incoming, ...first.data] }, ...rest],
		};
	});
	// 等列表显示出这条消息再撤本地气泡，同时撤会空一拍并重建气泡
	window.setTimeout(() => reconcileChatOutbox([incoming]), OUTBOX_SETTLE_MS);
	return !needsInvalidate;
}

function applyDeletedMessageInCache(
	queryClient: QueryClient,
	conversationID: string,
	messageID: string,
) {
	queryClient.setQueryData<ChatMessagesCache>(chatKeys.messages(conversationID), (current) => {
		if (!current) return current;
		let changed = false;
		const pages = current.pages.map((page) => {
			let pageChanged = false;
			const data = page.data.map((message) => {
				if (message.id !== messageID) return message;
				changed = true;
				pageChanged = true;
				return {
					...message,
					is_deleted: true,
					content: "",
					reactions: [],
					media: undefined,
					shared_tweet: undefined,
					music_share: undefined,
				};
			});
			return pageChanged ? { ...page, data } : page;
		});
		return changed ? { ...current, pages } : current;
	});
	const patchLast = (conversation: ChatConversation): ChatConversation =>
		conversation.last_message?.id === messageID
			? {
					...conversation,
					last_message: {
						...conversation.last_message,
						is_deleted: true,
						content: "",
						reactions: [],
						media: undefined,
						shared_tweet: undefined,
						music_share: undefined,
					},
				}
			: conversation;
	queryClient.setQueryData<ChatConversation>(chatKeys.conversation(conversationID), (current) =>
		current ? patchLast(current) : current,
	);
	queryClient.setQueryData<PagedResponse<ChatConversation>>(
		chatKeys.conversations(),
		(current) => {
			if (!current) return current;
			const data = current.data.map(patchLast);
			return data.some((item, index) => item !== current.data[index])
				? { ...current, data }
				: current;
		},
	);
}

function eventMentionsUser(
	payload: ChatEvent,
	viewerID: string | undefined,
	message?: ChatMessage,
): boolean {
	if (!viewerID) return false;
	const rawMentions = payload.data.mentions;
	if (Array.isArray(rawMentions) && rawMentions.some((id) => id === viewerID)) {
		return true;
	}
	return contentMentionsUser(message?.content, viewerID);
}

/**
 * 写入生成中的回复。
 *
 * @remarks 每秒可能来一次，所以不取消正在进行的查询，否则翻历史会被一直打断；
 * 消息还没有加载时也不回查，写完的事件会补上。
 */
function applyBotProgressInCache(
	queryClient: QueryClient,
	conversationID: string,
	messageID: string,
	content: string,
	reply: BotReply,
) {
	queryClient.setQueryData<ChatMessagesCache>(chatKeys.messages(conversationID), (current) => {
		let changed = false;
		const pages = current?.pages.map((page) => ({
			...page,
			data: page.data.map((message) => {
				if (
					message.id !== messageID ||
					message.is_deleted ||
					(message.bot_reply?.revision ?? 0) >= reply.revision
				)
					return message;
				changed = true;
				return { ...message, content, bot_reply: reply };
			}),
		}));
		return current && pages && changed ? { ...current, pages } : current;
	});
}

function invalidateLiveChatQueries(queryClient: QueryClient) {
	return Promise.all([
		queryClient.invalidateQueries({ queryKey: chatKeys.conversations() }),
		queryClient.invalidateQueries({ queryKey: chatKeys.unreadCount() }),
		queryClient.invalidateQueries({
			predicate: (query) => {
				const key = query.queryKey;
				return (
					Array.isArray(key) &&
					key[0] === "chat" &&
					(key[1] === "conversation" || key[1] === "messages" || key[1] === "members")
				);
			},
		}),
	]);
}

/**
 * 建立聊天 SSE 事件流，断线自动重连并携带 Last-Event-ID；
 * 收到带完整消息快照的 `message.created` 时直接合入缓存，实现零延迟展示，并在切回标签页时主动对账。
 */
export const useChatStream = () => {
	const queryClient = useQueryClient();
	const sessionActive = useSessionStore((state) => state.sessionActive);

	useEffect(() => {
		if (!sessionActive || typeof window === "undefined") {
			useChatStreamStore.getState().setStatus("idle");
			return;
		}

		let disposed = false;
		let stream: EventSource | null = null;
		let syncSeq = 0;
		const latestUpdate = new Map<string, number>();

		const triggerSync = () => {
			const seq = ++syncSeq;
			useChatStreamStore.getState().setStatus("syncing");
			void invalidateLiveChatQueries(queryClient).finally(() => {
				if (disposed || seq !== syncSeq) return;
				const readyState = stream?.readyState;
				if (readyState === undefined || readyState === 1) {
					useChatStreamStore.getState().setStatus("open");
				} else {
					useChatStreamStore.getState().setStatus("reconnecting");
				}
			});
		};

		const handleChatEvent = (event: Event) => {
			try {
				const payload = JSON.parse((event as MessageEvent).data) as ChatEvent;
				if (payload.type === "typing.updated") {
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
					const data = payload.data as unknown as ChatPresenceEventData;
					useChatPresenceStore
						.getState()
						.setOnline(data.user_id, data.online, data.ttl_ms);
					return;
				}
				if (payload.type === "read.advanced") {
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
				if (
					payload.type === "message.updated" &&
					!payload.id &&
					typeof conversationID === "string" &&
					typeof messageID === "string"
				) {
					if (botReply && typeof payload.data.content === "string") {
						applyBotProgressInCache(
							queryClient,
							conversationID,
							messageID,
							payload.data.content,
							botReply,
						);
					}
					return;
				}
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
								let previousContent = "";
								let editedSenderID = "";
								queryClient.setQueryData<ChatMessagesCache>(queryKey, (current) => {
									if (!current) return current;
									const pages = current.pages.map((page) => {
										let pageChanged = false;
										const data = page.data.map((message) => {
											if (message.id !== messageID || message.type !== "text")
												return message;
											found = true;
											pageChanged = true;
											previousContent = message.content ?? "";
											editedSenderID = message.sender.id;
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
									// 已编辑消息不在当前已加载分页时无法在本地比对提及增删，回查会话摘要与全站未读同步未读提及数。
									if (typeof editedAt === "string") {
										void queryClient.invalidateQueries({
											queryKey: chatKeys.conversations(),
										});
										void queryClient.invalidateQueries({
											queryKey: chatKeys.conversation(conversationID),
										});
										void queryClient.invalidateQueries({
											queryKey: chatKeys.unreadCount(),
										});
									}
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
								// 编辑消息新增或移除 @ 提及时，回查会话摘要以同步权威未读提及数与全局提示状态。
								const meID = queryClient.getQueryData<{ id: string }>(
									authKeys.me(),
								)?.id;
								if (
									meID &&
									editedSenderID !== meID &&
									contentMentionsUser(previousContent, meID) !==
										contentMentionsUser(content, meID)
								) {
									void queryClient.invalidateQueries({
										queryKey: chatKeys.conversations(),
									});
									void queryClient.invalidateQueries({
										queryKey: chatKeys.conversation(conversationID),
									});
									void queryClient.invalidateQueries({
										queryKey: chatKeys.unreadCount(),
									});
								}
							})
							.catch(() => queryClient.invalidateQueries({ queryKey }));
						return;
					}
				}

				if (
					payload.type === "message.deleted" &&
					typeof conversationID === "string" &&
					typeof messageID === "string"
				) {
					applyDeletedMessageInCache(queryClient, conversationID, messageID);
					queryClient.invalidateQueries({ queryKey: chatKeys.conversations() });
					queryClient.invalidateQueries({
						queryKey: chatKeys.conversation(conversationID),
					});
					queryClient.invalidateQueries({ queryKey: chatKeys.unreadCount() });
					return;
				}

				if (
					payload.type === "message.created" &&
					typeof conversationID === "string" &&
					typeof messageID === "string"
				) {
					const meID = queryClient.getQueryData<{ id: string }>(authKeys.me())?.id;
					const senderID =
						typeof payload.data.sender_id === "string"
							? payload.data.sender_id
							: payload.message?.sender.id;
					const fromOther = Boolean(senderID && (!meID || senderID !== meID));
					const mentioned =
						fromOther && eventMentionsUser(payload, meID, payload.message);
					const fresh =
						Date.now() - new Date(payload.occurred_at).getTime() < FRESH_MESSAGE_MS;

					// 对方发送消息时立刻清掉其输入中状态，避免顶栏滞留几秒「正在输入…」。
					if (senderID) {
						useChatTypingStore.getState().clearTyping(conversationID, senderID);
					}

					if (payload.custom_emote) {
						mergeCustomEmote(
							queryClient,
							conversationID,
							messageID,
							payload.custom_emote,
						);
					}

					if (fresh && senderID) {
						useChatAlertStore.getState().raise({
							conversationID,
							messageID,
							senderID,
							...(mentioned ? { mentioned: true } : {}),
						});
						if (fromOther) {
							const cachedList = queryClient.getQueryData<
								PagedResponse<ChatConversation>
							>(chatKeys.conversations());
							const conv = cachedList?.data.find((c) => c.id === conversationID);
							const muted =
								conv?.members?.find((m) => m.user.id === meID)?.is_muted === true;
							const currentConvID =
								window.location.pathname === "/chat"
									? new URLSearchParams(window.location.search).get("c")
									: null;
							const shouldChime =
								(!muted || mentioned) &&
								(document.hidden || currentConvID !== conversationID);
							if (shouldChime) {
								playChatNotificationSound({ mentioned });
							}
						}
					}

					if (payload.message) {
						const incoming: ChatMessage = payload.custom_emote
							? { ...payload.message, custom_emote: payload.custom_emote }
							: payload.message;
						const reconcileInFlight = (
							queryKey: readonly unknown[],
							forceInvalidate = false,
						) => {
							const fetching =
								queryClient.getQueryState(queryKey)?.fetchStatus === "fetching";
							if (fetching && queryClient.getQueryData(queryKey) !== undefined) {
								void queryClient.cancelQueries({ queryKey });
							}
							if (fetching || forceInvalidate) {
								void queryClient.invalidateQueries({ queryKey });
							}
						};

						const messagesKey = chatKeys.messages(conversationID);
						const convKey = chatKeys.conversation(conversationID);
						const listKey = chatKeys.conversations();
						const unreadKey = chatKeys.unreadCount();
						const messagesFetching =
							queryClient.getQueryState(messagesKey)?.fetchStatus === "fetching";
						if (
							messagesFetching &&
							queryClient.getQueryData(messagesKey) !== undefined
						) {
							void queryClient.cancelQueries({ queryKey: messagesKey });
						}

						const placedInCache = upsertIncomingMessage(
							queryClient,
							conversationID,
							incoming,
						);
						if (!placedInCache || messagesFetching) {
							void queryClient.invalidateQueries({ queryKey: messagesKey });
						}

						let foundInList = false;
						let isNewForUnread = true;
						const bumpConversation = (item: ChatConversation): ChatConversation => {
							const alreadyLatest = item.last_message?.id === incoming.id;
							const isOlderReplay =
								!alreadyLatest &&
								item.last_message != null &&
								compareMessageOrder(incoming, item.last_message) < 0;
							if (alreadyLatest || isOlderReplay) {
								isNewForUnread = false;
							}
							// 按会话摘要（last_message）而非消息页缓存去重，避免预取提前写入消息页时漏算未读与 @ 徽标。
							const shouldCount = fromOther && !alreadyLatest && !isOlderReplay;
							const delta = shouldCount ? 1 : 0;
							const mentionDelta = shouldCount && mentioned ? 1 : 0;
							return {
								...item,
								last_message: isOlderReplay ? item.last_message : incoming,
								updated_at: isOlderReplay ? item.updated_at : incoming.created_at,
								unread_count: item.unread_count + delta,
								unread_mention_count:
									(item.unread_mention_count ?? 0) + mentionDelta,
							};
						};
						reconcileInFlight(convKey);
						queryClient.setQueryData<ChatConversation>(convKey, (current) =>
							current ? bumpConversation(current) : current,
						);
						const listFetching =
							queryClient.getQueryState(listKey)?.fetchStatus === "fetching";
						if (listFetching && queryClient.getQueryData(listKey) !== undefined) {
							void queryClient.cancelQueries({ queryKey: listKey });
						}
						queryClient.setQueryData<PagedResponse<ChatConversation>>(
							listKey,
							(current) => {
								if (!current) return current;
								const index = current.data.findIndex(
									(item) => item.id === conversationID,
								);
								if (index === -1) return current;
								foundInList = true;
								const updated = bumpConversation(current.data[index]);
								const next = [
									updated,
									...current.data.slice(0, index),
									...current.data.slice(index + 1),
								];
								return { ...current, data: next };
							},
						);
						const unreadFetching =
							queryClient.getQueryState(unreadKey)?.fetchStatus === "fetching";
						if (unreadFetching && queryClient.getQueryData(unreadKey) !== undefined) {
							void queryClient.cancelQueries({ queryKey: unreadKey });
						}
						if (fromOther && isNewForUnread) {
							queryClient.setQueryData<{
								unread_count: number;
								unread_mention_count?: number;
							}>(unreadKey, (current) =>
								current
									? {
											...current,
											unread_count: current.unread_count + 1,
											...(mentioned
												? {
														unread_mention_count:
															(current.unread_mention_count ?? 0) + 1,
													}
												: {}),
										}
									: current,
							);
						}
						// 会话已在本地且无在途回查时直接零请求落地；若有在途回查或未知新会话则失效重拉防止旧快照覆写。
						if (!foundInList || listFetching) {
							void queryClient.invalidateQueries({ queryKey: listKey });
						}
						if (!foundInList || unreadFetching) {
							void queryClient.invalidateQueries({ queryKey: unreadKey });
						}
						return;
					}
				}

				queryClient.invalidateQueries({ queryKey: chatKeys.conversations() });
				queryClient.invalidateQueries({ queryKey: chatKeys.unreadCount() });
				if (typeof conversationID === "string") {
					queryClient.invalidateQueries({
						queryKey: chatKeys.conversation(conversationID),
					});
					queryClient.invalidateQueries({ queryKey: chatKeys.messages(conversationID) });
					if (payload.type === "member.changed") {
						useChatPresenceStore.getState().reset();
						queryClient.invalidateQueries({
							queryKey: chatKeys.members(conversationID),
						});
					}
				}
			} catch {
				// 畸形事件交给下一次对账请求恢复。
			}
		};

		const connect = () => {
			if (disposed) return;
			stream?.close();
			useChatStreamStore.getState().setStatus("connecting");
			const next = new EventSource(chatEventStreamURL);
			stream = next;
			next.onopen = () => {
				if (disposed || stream !== next) return;
				useChatPresenceStore.getState().reset();
				triggerSync();
			};
			next.onerror = () => {
				if (disposed || stream !== next) return;
				useChatStreamStore.getState().setStatus("reconnecting");
			};
			next.addEventListener("chat", handleChatEvent);
		};

		const onVisibilityOrOnline = () => {
			if (disposed || document.visibilityState !== "visible") return;
			// EventSource.OPEN === 1；后台挂起导致断连或卡在 CONNECTING 退避时，切回前台立刻重建连接。
			if (stream?.readyState !== 1) {
				connect();
				return;
			}
			triggerSync();
		};

		const onUserGesture = () => unlockChatSound();

		connect();
		document.addEventListener("visibilitychange", onVisibilityOrOnline);
		window.addEventListener("online", onVisibilityOrOnline);
		window.addEventListener("pointerdown", onUserGesture, { passive: true, once: true });
		window.addEventListener("keydown", onUserGesture, { passive: true, once: true });

		return () => {
			disposed = true;
			stream?.close();
			document.removeEventListener("visibilitychange", onVisibilityOrOnline);
			window.removeEventListener("online", onVisibilityOrOnline);
			window.removeEventListener("pointerdown", onUserGesture);
			window.removeEventListener("keydown", onUserGesture);
			useChatStreamStore.getState().setStatus("idle");
		};
	}, [queryClient, sessionActive]);
};

function hasCustomEmojiToken(content: string): boolean {
	return /\[[^\]]+:[0-9a-fA-F-]{36}\]/.test(content);
}

const BOT_REPLY_STATUSES = ["pending", "thinking", "streaming", "completed", "failed"];
const TOOL_CALL_STATUSES = ["running", "completed", "failed"];
const MAX_TOOL_CALLS = 40;
const MAX_SOURCES = 10;

function parseBotSources(value: unknown): BotSource[] {
	if (!Array.isArray(value)) return [];
	return value
		.filter(
			(item): item is BotSource =>
				typeof item?.title === "string" &&
				typeof item?.url === "string" &&
				/^https?:\/\//i.test(item.url),
		)
		.slice(0, MAX_SOURCES)
		.map(({ title, url }) => ({ title, url }));
}

function parseBotToolCalls(value: unknown): BotToolCall[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const calls: BotToolCall[] = [];
	for (const item of value) {
		if (calls.length >= MAX_TOOL_CALLS) break;
		if (!item || typeof item !== "object") continue;
		const call = item as Record<string, unknown>;
		if (typeof call.name !== "string" || call.name === "") continue;
		const status = call.status ?? "completed";
		if (typeof status !== "string" || !TOOL_CALL_STATUSES.includes(status)) continue;
		const parsed: BotToolCall = {
			name: call.name,
			status: status as BotToolCall["status"],
		};
		if (typeof call.id === "string" && call.id !== "") parsed.id = call.id;
		if (call.kind === "think") parsed.kind = "think";
		if (typeof call.detail === "string") parsed.detail = call.detail;
		if (typeof call.text === "string") parsed.text = call.text;
		const sources = parseBotSources(call.sources);
		if (sources.length > 0) parsed.sources = sources;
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
	const toolCalls = parseBotToolCalls(reply.tool_calls);
	if (toolCalls) parsed.tool_calls = toolCalls;
	return parsed;
}
