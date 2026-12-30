import {
	addSelfReaction,
	captureReaction,
	removeSelfReaction,
	restoreReaction,
} from "@entities/reaction/lib/optimistic";
import type { AggregatedReaction } from "@entities/reaction/model/types";
import { useMe } from "@features/auth/api/queries";
import { findCachedEmoji } from "@features/emojis/api/cache";
import type { PagedResponse } from "@shared/api/types";
import {
	type InfiniteData,
	type QueryClient,
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { toast } from "sonner";
import { useChatAlertStore } from "../model/chat-alert-store";
import {
	type ChatSendRequest,
	enqueueChatMessage,
	reconcileChatOutbox,
} from "../model/chat-outbox";
import type {
	ChatConversation,
	ChatMessage,
	CreateConversationInput,
	EditChatMessageInput,
	PushSubscriptionInput,
} from "../model/types";
import {
	addChatMessageReaction,
	createChatConversation,
	deleteChatMessage,
	deleteChatPushSubscription,
	editChatMessage,
	fetchChatBotCommands,
	fetchChatContacts,
	fetchChatConversation,
	fetchChatConversations,
	fetchChatMembers,
	fetchChatMessageReactions,
	fetchChatMessageReaders,
	fetchChatMessages,
	fetchChatPushConfig,
	fetchChatSettings,
	fetchChatUnreadCount,
	fetchChatUser,
	inviteChatMember,
	leaveChatConversation,
	markChatRead,
	removeChatMember,
	removeChatMessageReaction,
	renameChatConversation,
	saveChatPushSubscription,
	setBotSpeaking,
	setChatMuted,
	setMemberRole,
	setMemberSilenced,
	updateChatSettings,
} from "./client";
import { chatKeys, chatQueryMeta } from "./keys";

/** 实时 SSE 直接把新消息写入缓存，30 秒内切换会话无需重复回查全页。 */
const CHAT_LIVE_STALE_TIME = 30_000;

/** 最近的会话。页头也用它，所以只取第一页；实时事件直接写进这份缓存。 */
export const useChatConversations = (enabled = true) =>
	useQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.conversations(),
		queryFn: ({ signal }) => fetchChatConversations(undefined, 20, signal),
		staleTime: CHAT_LIVE_STALE_TIME,
		enabled,
	});

/**
 * 全部会话，给要按未读和类型筛选的列表用。
 *
 * @remarks 状态与重取都是第一页的：第一页先显示，其余在后台逐页取齐，某一页取不到时留下已取到的。
 */
export const useAllChatConversations = () => {
	const recent = useChatConversations();
	const all = useInfiniteQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.allConversations(),
		queryFn: ({ pageParam, signal }) =>
			fetchChatConversations(pageParam || undefined, 50, signal),
		initialPageParam: "",
		getNextPageParam: ({ pagination }) =>
			pagination.has_more ? (pagination.next_cursor ?? undefined) : undefined,
		staleTime: CHAT_LIVE_STALE_TIME,
		enabled: recent.data?.pagination.has_more === true,
	});
	const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = all;
	useEffect(() => {
		if (hasNextPage && !isFetching && !isFetchNextPageError) void fetchNextPage();
	}, [hasNextPage, isFetching, isFetchNextPageError, fetchNextPage]);
	const conversations = useMemo(() => {
		if (!recent.data) return undefined;
		// 第一页有实时更新，同一个会话以它为准；翻页途中挪动过的会话也可能取到两次
		const merged = new Map(recent.data.data.map((item) => [item.id, item]));
		if (recent.data.pagination.has_more) {
			for (const item of all.data?.pages.flatMap((page) => page.data) ?? []) {
				if (!merged.has(item.id)) merged.set(item.id, item);
			}
		}
		return [...merged.values()];
	}, [recent.data, all.data]);
	return { ...recent, data: conversations };
};

export const useChatContacts = (query: string, enabled = true) =>
	useInfiniteQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.contacts(query),
		queryFn: ({ pageParam }) => fetchChatContacts(query, pageParam),
		initialPageParam: "",
		getNextPageParam: (lastPage) => lastPage.pagination.next_cursor ?? undefined,
		enabled,
		staleTime: CHAT_LIVE_STALE_TIME,
	});

export const useChatConversation = (id: string | null) =>
	useQuery({
		meta: chatQueryMeta,
		queryKey: id ? chatKeys.conversation(id) : chatKeys.root,
		queryFn: ({ signal }) => fetchChatConversation(id as string, signal),
		staleTime: CHAT_LIVE_STALE_TIME,
		enabled: Boolean(id),
	});

export const useChatMembers = (id: string | null) =>
	useQuery({
		meta: chatQueryMeta,
		queryKey: id ? chatKeys.members(id) : chatKeys.root,
		queryFn: () => fetchChatMembers(id as string),
		staleTime: CHAT_LIVE_STALE_TIME,
		enabled: Boolean(id),
	});

/** 会话里机器人接受的命令。插件启停不推送事件，隔一分钟重新读取。 */
export const useChatBotCommands = (id: string, enabled: boolean) =>
	useQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.commands(id),
		queryFn: () => fetchChatBotCommands(id),
		staleTime: 60_000,
		enabled,
	});

/** 避免刷新或回查期间旧 HTTP 响应把 SSE 已推进的 bot_reply 进度倒退回去。 */
function preserveNewerBotReplies(
	qc: QueryClient,
	conversationID: string,
	page: PagedResponse<ChatMessage>,
): PagedResponse<ChatMessage> {
	const cached = qc.getQueryData<InfiniteData<PagedResponse<ChatMessage>>>(
		chatKeys.messages(conversationID),
	);
	if (!cached) return page;
	const byID = new Map<string, ChatMessage>();
	for (const existingPage of cached.pages) {
		for (const msg of existingPage.data) {
			if (msg.bot_reply) byID.set(msg.id, msg);
		}
	}
	if (byID.size === 0) return page;
	let changed = false;
	const data = page.data.map((msg) => {
		if (msg.is_deleted) return msg;
		const existing = byID.get(msg.id);
		if (!existing?.bot_reply) return msg;
		const incomingRev = msg.bot_reply?.revision ?? 0;
		if (existing.bot_reply.revision <= incomingRev) return msg;
		changed = true;
		return {
			...msg,
			content: existing.content,
			bot_reply: existing.bot_reply,
			...(existing.mentions ? { mentions: existing.mentions } : {}),
			...(existing.custom_emote ? { custom_emote: existing.custom_emote } : {}),
		};
	});
	return changed ? { ...page, data } : page;
}

export const useChatMessages = (id: string | null) => {
	const qc = useQueryClient();
	const query = useInfiniteQuery({
		meta: chatQueryMeta,
		queryKey: id ? chatKeys.messages(id) : chatKeys.root,
		queryFn: async ({ pageParam, signal }) => {
			const page = await fetchChatMessages(id as string, pageParam || undefined, 50, signal);
			return preserveNewerBotReplies(qc, id as string, page);
		},
		initialPageParam: "",
		getNextPageParam: (lastPage) => lastPage.pagination.next_cursor ?? undefined,
		staleTime: CHAT_LIVE_STALE_TIME,
		enabled: Boolean(id),
	});
	useEffect(() => {
		if (query.data) reconcileChatOutbox(query.data.pages.flatMap((page) => page.data));
	}, [query.data]);
	return query;
};

/** 悬停、聚焦或按下会话项时预取消息与成员，切换会话时零等待渲染。 */
export function prefetchChatConversation(qc: QueryClient, id: string) {
	void qc.prefetchInfiniteQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.messages(id),
		queryFn: async ({ pageParam, signal }) => {
			const page = await fetchChatMessages(id, pageParam || undefined, 50, signal);
			return preserveNewerBotReplies(qc, id, page);
		},
		initialPageParam: "",
		staleTime: CHAT_LIVE_STALE_TIME,
	});
	void qc.prefetchQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.members(id),
		queryFn: () => fetchChatMembers(id),
		staleTime: CHAT_LIVE_STALE_TIME,
	});
}
/**
 * 消息已读成员名单（仅发送者可用）。
 *
 * @default 房间回执弹层打开时加载
 */
export const useChatMessageReaders = (conversationID: string, messageID: string, enabled = false) =>
	useQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.messageReaders(conversationID, messageID),
		queryFn: () => fetchChatMessageReaders(conversationID, messageID),
		enabled,
	});

export const useChatUnreadCount = (enabled = true) => {
	const query = useQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.unreadCount(),
		queryFn: ({ signal }) => fetchChatUnreadCount(signal),
		refetchInterval: 60_000,
		enabled,
	});
	useEffect(() => {
		if (!query.data || typeof query.data.unread_mention_count !== "number") return;
		useChatAlertStore.getState().setHasUnreadMention(query.data.unread_mention_count > 0);
	}, [query.data]);
	return query;
};

export const useChatUser = (username: string) =>
	useQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.user(username),
		queryFn: () => fetchChatUser(username),
		enabled: username.trim().length >= 3,
		retry: false,
	});

export const useCreateChatConversation = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (input: CreateConversationInput) => createChatConversation(input),
		onSuccess: () => qc.invalidateQueries({ queryKey: chatKeys.conversations() }),
	});
};

export const useRenameChatConversation = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, title }: { id: string; title: string }) =>
			renameChatConversation(id, title),
		onSuccess: (conversation) => {
			qc.setQueryData(chatKeys.conversation(conversation.id), conversation);
			qc.invalidateQueries({ queryKey: chatKeys.conversations() });
		},
	});
};

export const useInviteChatMember = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, userId }: { id: string; userId: string }) =>
			inviteChatMember(id, userId),
		onSuccess: (_, variables) => {
			qc.invalidateQueries({ queryKey: chatKeys.conversation(variables.id) });
			qc.invalidateQueries({ queryKey: chatKeys.members(variables.id) });
			qc.invalidateQueries({ queryKey: chatKeys.conversations() });
		},
	});
};

export const useLeaveChatConversation = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => leaveChatConversation(id),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: chatKeys.channels() });
			return qc.invalidateQueries({ queryKey: chatKeys.conversations() });
		},
	});
};

export const useRemoveChatMember = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, userId }: { id: string; userId: string }) =>
			removeChatMember(id, userId),
		onSuccess: (_, variables) => {
			qc.invalidateQueries({ queryKey: chatKeys.conversation(variables.id) });
			qc.invalidateQueries({ queryKey: chatKeys.members(variables.id) });
			qc.invalidateQueries({ queryKey: chatKeys.conversations() });
		},
	});
};

export const useSetChatMuted = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, muted }: { id: string; muted: boolean }) => setChatMuted(id, muted),
		onSuccess: (_, variables) => {
			qc.invalidateQueries({ queryKey: chatKeys.conversation(variables.id) });
			qc.invalidateQueries({ queryKey: chatKeys.conversations() });
		},
	});
};

export const useDeleteChatMessage = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({
			conversationID,
			messageID,
		}: {
			conversationID: string;
			messageID: string;
		}) => deleteChatMessage(conversationID, messageID),
		onSuccess: (_, variables) => {
			qc.invalidateQueries({ queryKey: chatKeys.messages(variables.conversationID) });
			qc.invalidateQueries({ queryKey: chatKeys.conversations() });
		},
	});
};

export const useEditChatMessage = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({
			conversationID,
			messageID,
			input,
		}: {
			conversationID: string;
			messageID: string;
			input: EditChatMessageInput;
		}) => editChatMessage(conversationID, messageID, input),
		onSuccess: (_, variables) => {
			qc.invalidateQueries({ queryKey: chatKeys.messages(variables.conversationID) });
			qc.invalidateQueries({ queryKey: chatKeys.conversations() });
		},
	});
};

export const useSendChatMessage = () => {
	const qc = useQueryClient();
	return { mutateAsync: (request: ChatSendRequest) => enqueueChatMessage(qc, request) };
};

/** 本客户端刚发出的反应变动在 800ms 内忽略同一条消息的 SSE 回声重查。 */
const LOCAL_REACTION_ECHO_WINDOW_MS = 800;

interface ChatSyncState {
	pendingReactionMutations: Map<string, number>;
	recentLocalReactionSyncAt: Map<string, number>;
	deferredReactionSyncTimers: Map<string, ReturnType<typeof setTimeout>>;
	latestReactionSyncSeq: Map<string, number>;
	latestReadStateSyncSeq: Map<string, number>;
}

const syncStateByClient = new WeakMap<QueryClient, ChatSyncState>();

function getChatSyncState(qc: QueryClient): ChatSyncState {
	let state = syncStateByClient.get(qc);
	if (!state) {
		state = {
			pendingReactionMutations: new Map(),
			recentLocalReactionSyncAt: new Map(),
			deferredReactionSyncTimers: new Map(),
			latestReactionSyncSeq: new Map(),
			latestReadStateSyncSeq: new Map(),
		};
		syncStateByClient.set(qc, state);
	}
	return state;
}

function clearDeferredReactionSync(state: ChatSyncState, key: string) {
	const timer = state.deferredReactionSyncTimers.get(key);
	if (timer !== undefined) {
		clearTimeout(timer);
		state.deferredReactionSyncTimers.delete(key);
	}
}

function reactionSyncKey(conversationID: string, messageID: string) {
	return `${conversationID}:${messageID}`;
}

function hasCachedChatMessage(qc: QueryClient, conversationID: string, messageID: string): boolean {
	const data = qc.getQueryData<InfiniteData<PagedResponse<ChatMessage>>>(
		chatKeys.messages(conversationID),
	);
	if (!Array.isArray(data?.pages)) return false;
	return data.pages.some((page) => page.data.some((entry) => entry.id === messageID));
}

/**
 * 仅拉取单条消息的回应列表并定点写回无限分页缓存，避免 invalidateQueries 触发全部历史页串行重拉。
 */
export async function syncChatMessageReactions(
	qc: QueryClient,
	conversationID: string,
	messageID: string,
	options?: { fromStream?: boolean },
): Promise<void> {
	const key = reactionSyncKey(conversationID, messageID);
	if (!hasCachedChatMessage(qc, conversationID, messageID)) {
		return;
	}
	const state = getChatSyncState(qc);
	if (options?.fromStream) {
		if ((state.pendingReactionMutations.get(key) ?? 0) > 0) {
			return;
		}
		const lastLocal = state.recentLocalReactionSyncAt.get(key) ?? 0;
		const remaining = LOCAL_REACTION_ECHO_WINDOW_MS - (Date.now() - lastLocal);
		if (remaining > 0) {
			// 回声窗口内不立刻发重复请求，但合并安排一次尾随同步，避免漏掉其他成员紧随其后的回应。
			if (!state.deferredReactionSyncTimers.has(key)) {
				const timer = setTimeout(() => {
					state.deferredReactionSyncTimers.delete(key);
					void syncChatMessageReactions(qc, conversationID, messageID, {
						fromStream: true,
					});
				}, remaining + 20);
				state.deferredReactionSyncTimers.set(key, timer);
			}
			return;
		}
	} else {
		clearDeferredReactionSync(state, key);
	}
	const seq = (state.latestReactionSyncSeq.get(key) ?? 0) + 1;
	state.latestReactionSyncSeq.set(key, seq);
	try {
		const reactions = await fetchChatMessageReactions(conversationID, messageID);
		if (
			!Array.isArray(reactions) ||
			state.latestReactionSyncSeq.get(key) !== seq ||
			(state.pendingReactionMutations.get(key) ?? 0) > 0
		) {
			return;
		}
		qc.setQueryData<InfiniteData<PagedResponse<ChatMessage>>>(
			chatKeys.messages(conversationID),
			(old) => updateChatMessageReactions(old, messageID, () => reactions),
		);
		if (!options?.fromStream) {
			state.recentLocalReactionSyncAt.set(key, Date.now());
		}
	} catch {
		// 单条回应同步失败时保留乐观或现有视图，不打断用户交互
	}
}

/**
 * 收到 `read.advanced` 时刷新最新一页及缓存中仍有未读回执的历史页，避免全量失效重拉所有已全读历史页。
 */
export async function refreshLatestChatReadStates(
	qc: QueryClient,
	conversationID: string,
): Promise<void> {
	const queryKey = chatKeys.messages(conversationID);
	const cached = qc.getQueryData<InfiniteData<PagedResponse<ChatMessage>>>(queryKey);
	if (!Array.isArray(cached?.pages) || cached.pages.length === 0) {
		return;
	}
	const state = getChatSyncState(qc);
	const seq = (state.latestReadStateSyncSeq.get(conversationID) ?? 0) + 1;
	state.latestReadStateSyncSeq.set(conversationID, seq);

	// 始终刷新最新一页；历史页仅在缓存中存在尚未全员已读的自发消息时按原游标定点刷新。
	const pageParams = Array.isArray(cached.pageParams) ? cached.pageParams : [];
	const cursorsToFetch: Array<string | undefined> = [undefined];
	for (let i = 1; i < cached.pages.length; i += 1) {
		const page = cached.pages[i];
		const rawParam = pageParams[i];
		const cursor =
			typeof rawParam === "string" && rawParam.length > 0
				? rawParam
				: cached.pages[i - 1]?.pagination?.next_cursor;
		if (!page || typeof cursor !== "string" || cursor.length === 0) continue;
		const hasPendingReceipt = page.data.some(
			(msg) =>
				msg.read_state !== undefined &&
				msg.read_state.read_count < msg.read_state.member_count,
		);
		if (hasPendingReceipt) {
			cursorsToFetch.push(cursor);
		}
	}

	try {
		const settled = await Promise.allSettled(
			cursorsToFetch.map((cursor) => fetchChatMessages(conversationID, cursor, 50)),
		);
		if (state.latestReadStateSyncSeq.get(conversationID) !== seq) {
			return;
		}
		const readStates = new Map<string, ChatMessage["read_state"]>();
		for (const result of settled) {
			if (result.status !== "fulfilled") continue;
			for (const msg of result.value.data) {
				if (msg.read_state !== undefined) {
					readStates.set(msg.id, msg.read_state);
				}
			}
		}
		if (readStates.size === 0) return;
		qc.setQueryData<InfiniteData<PagedResponse<ChatMessage>>>(queryKey, (old) => {
			if (!Array.isArray(old?.pages)) return old;
			let changed = false;
			const pages = old.pages.map((page) => {
				let pageChanged = false;
				const data = page.data.map((msg) => {
					const nextState = readStates.get(msg.id);
					if (!nextState) return msg;
					if (
						msg.read_state?.read_count === nextState.read_count &&
						msg.read_state?.member_count === nextState.member_count
					) {
						return msg;
					}
					changed = true;
					pageChanged = true;
					return { ...msg, read_state: nextState };
				});
				return pageChanged ? { ...page, data } : page;
			});
			return changed ? { ...old, pages } : old;
		});
	} catch {
		// 忽略瞬时刷新错误，下次进入会话或重连时自动对账
	}
}

export const useAddChatMessageReaction = (conversationID: string, messageID: string) => {
	const qc = useQueryClient();
	const me = useMe();
	const queryKey = chatKeys.messages(conversationID);
	const key = reactionSyncKey(conversationID, messageID);
	return useMutation({
		mutationFn: (emojiID: number) => addChatMessageReaction(conversationID, messageID, emojiID),
		onMutate: (emojiID) => {
			// 非阻塞中止在途的旧消息列表拉取，防止旧响应晚于本地回应写回并覆盖缓存。
			void qc.cancelQueries({ queryKey });
			const state = getChatSyncState(qc);
			clearDeferredReactionSync(state, key);
			state.pendingReactionMutations.set(
				key,
				(state.pendingReactionMutations.get(key) ?? 0) + 1,
			);
			state.recentLocalReactionSyncAt.set(key, Date.now());
			const previous = captureMessageReaction(qc, queryKey, messageID, emojiID);
			const emoji = findCachedEmoji(qc, emojiID);
			const user = me.data;
			let optimistic = false;
			if (user) {
				qc.setQueryData<InfiniteData<PagedResponse<ChatMessage>>>(queryKey, (old) =>
					updateChatMessageReactions(old, messageID, (reactions) => {
						// 聚合结果没有本人选择顺序；满额替换等待服务端权威结果。
						if (reactions.filter((reaction) => reaction.self).length >= 3) {
							return reactions;
						}
						optimistic = true;
						return addSelfReaction(
							reactions,
							emojiID,
							{ id: user.id, name: user.display_name || user.username },
							emoji,
						);
					}),
				);
			}
			return { previous, optimistic };
		},
		onError: (error, emojiID, context) => {
			const previous = context?.previous;
			if (previous && context?.optimistic) {
				qc.setQueryData<InfiniteData<PagedResponse<ChatMessage>>>(queryKey, (old) =>
					updateChatMessageReactions(old, messageID, (reactions) =>
						restoreReaction(reactions, emojiID, previous),
					),
				);
			}
			toast.error(error instanceof Error ? error.message : "回应没有成功");
		},
		onSettled: () => {
			const state = getChatSyncState(qc);
			const remaining = Math.max(0, (state.pendingReactionMutations.get(key) ?? 1) - 1);
			if (remaining === 0) {
				state.pendingReactionMutations.delete(key);
				state.recentLocalReactionSyncAt.set(key, Date.now());
				void syncChatMessageReactions(qc, conversationID, messageID);
			} else {
				state.pendingReactionMutations.set(key, remaining);
			}
		},
	});
};

export const useRemoveChatMessageReaction = (conversationID: string, messageID: string) => {
	const qc = useQueryClient();
	const me = useMe();
	const queryKey = chatKeys.messages(conversationID);
	const key = reactionSyncKey(conversationID, messageID);
	return useMutation({
		mutationFn: (emojiID: number) =>
			removeChatMessageReaction(conversationID, messageID, emojiID),
		onMutate: (emojiID) => {
			void qc.cancelQueries({ queryKey });
			const state = getChatSyncState(qc);
			clearDeferredReactionSync(state, key);
			state.pendingReactionMutations.set(
				key,
				(state.pendingReactionMutations.get(key) ?? 0) + 1,
			);
			state.recentLocalReactionSyncAt.set(key, Date.now());
			const previous = captureMessageReaction(qc, queryKey, messageID, emojiID);
			const user = me.data;
			if (user) {
				qc.setQueryData<InfiniteData<PagedResponse<ChatMessage>>>(queryKey, (old) =>
					updateChatMessageReactions(old, messageID, (reactions) =>
						removeSelfReaction(reactions, emojiID, user.id),
					),
				);
			}
			return { previous };
		},
		onError: (_error, emojiID, context) => {
			const previous = context?.previous;
			if (previous) {
				qc.setQueryData<InfiniteData<PagedResponse<ChatMessage>>>(queryKey, (old) =>
					updateChatMessageReactions(old, messageID, (reactions) =>
						restoreReaction(reactions, emojiID, previous),
					),
				);
			}
			toast.error("回应没有成功");
		},
		onSettled: () => {
			const state = getChatSyncState(qc);
			const remaining = Math.max(0, (state.pendingReactionMutations.get(key) ?? 1) - 1);
			if (remaining === 0) {
				state.pendingReactionMutations.delete(key);
				state.recentLocalReactionSyncAt.set(key, Date.now());
				void syncChatMessageReactions(qc, conversationID, messageID);
			} else {
				state.pendingReactionMutations.set(key, remaining);
			}
		},
	});
};

const latestMarkReadSeq = new Map<string, number>();

export const useMarkChatRead = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: async ({ id, messageId }: { id: string; messageId?: string }) => {
			const seq = (latestMarkReadSeq.get(id) ?? 0) + 1;
			latestMarkReadSeq.set(id, seq);
			const result = await markChatRead(id, messageId);
			return { result, seq };
		},
		onSuccess: async ({ result: data, seq }, variables) => {
			// 忽略晚到的旧已读响应，防止把更晚提交的 unread_count=0 覆盖回大于 0。
			if (latestMarkReadSeq.get(variables.id) !== seq) {
				return;
			}
			// 先取消已读提交前在途的旧列表/未读查询，避免 SSE 触发的旧响应晚于 POST /read 回写未读数。
			await Promise.all([
				qc.cancelQueries({ queryKey: chatKeys.conversation(variables.id) }),
				qc.cancelQueries({ queryKey: chatKeys.conversations() }),
				qc.cancelQueries({ queryKey: chatKeys.unreadCount() }),
			]);
			if (latestMarkReadSeq.get(variables.id) !== seq) {
				return;
			}
			if (typeof data?.unread_count === "number") {
				const nextUnread = data.unread_count;
				let previousUnread: number | undefined;
				qc.setQueryData<ChatConversation>(
					chatKeys.conversation(variables.id),
					(current) => {
						if (!current) return current;
						previousUnread = current.unread_count;
						const nextMention = nextUnread === 0 ? 0 : current.unread_mention_count;
						return current.unread_count === nextUnread &&
							current.unread_mention_count === nextMention
							? current
							: {
									...current,
									unread_count: nextUnread,
									...(nextUnread === 0 ? { unread_mention_count: 0 } : {}),
								};
					},
				);
				qc.setQueryData<PagedResponse<ChatConversation>>(
					chatKeys.conversations(),
					(current) => {
						if (!current) return current;
						let changed = false;
						const nextData = current.data.map((item) => {
							if (item.id !== variables.id) return item;
							if (previousUnread === undefined) previousUnread = item.unread_count;
							const nextMention = nextUnread === 0 ? 0 : item.unread_mention_count;
							if (
								item.unread_count === nextUnread &&
								item.unread_mention_count === nextMention
							) {
								return item;
							}
							changed = true;
							return {
								...item,
								unread_count: nextUnread,
								...(nextUnread === 0 ? { unread_mention_count: 0 } : {}),
							};
						});
						return changed ? { ...current, data: nextData } : current;
					},
				);
				if (previousUnread !== undefined && previousUnread !== nextUnread) {
					const delta = nextUnread - previousUnread;
					qc.setQueryData<{ unread_count: number }>(chatKeys.unreadCount(), (current) =>
						current
							? { unread_count: Math.max(0, current.unread_count + delta) }
							: current,
					);
				}
			}
			void qc.invalidateQueries({ queryKey: chatKeys.conversation(variables.id) });
			void qc.invalidateQueries({ queryKey: chatKeys.conversations() });
			void qc.invalidateQueries({ queryKey: chatKeys.unreadCount() });
		},
	});
};

export const useChatPushConfig = () =>
	useQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.pushConfig(),
		queryFn: () => fetchChatPushConfig(),
	});

export const useSaveChatPushSubscription = () =>
	useMutation({ mutationFn: (input: PushSubscriptionInput) => saveChatPushSubscription(input) });

export const useDeleteChatPushSubscription = () =>
	useMutation({ mutationFn: (endpoint: string) => deleteChatPushSubscription(endpoint) });

function updateChatMessageReactions(
	data: InfiniteData<PagedResponse<ChatMessage>> | undefined,
	messageID: string,
	update: (reactions: AggregatedReaction[]) => AggregatedReaction[],
) {
	if (!data) {
		return data;
	}
	return {
		...data,
		pages: data.pages.map((page) => ({
			...page,
			data: page.data.map((message) =>
				message.id === messageID
					? { ...message, reactions: update(message.reactions ?? []) }
					: message,
			),
		})),
	};
}

function captureMessageReaction(
	qc: QueryClient,
	queryKey: readonly unknown[],
	messageId: string,
	emojiId: number,
) {
	const data = qc.getQueryData<InfiniteData<PagedResponse<ChatMessage>>>(queryKey);
	for (const page of data?.pages ?? []) {
		const message = page.data.find((entry) => entry.id === messageId);
		if (message) {
			return captureReaction(message.reactions, emojiId);
		}
	}
	return undefined;
}

export const useChatSettings = () =>
	useQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.settings(),
		queryFn: fetchChatSettings,
		staleTime: 5 * 60_000,
	});

/** 隐身开关：成功后写回缓存，成员列表由对端的实时事件与下次拉取对账。 */
export const useUpdateChatSettings = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: updateChatSettings,
		onSuccess: (settings) => {
			qc.setQueryData(chatKeys.settings(), settings);
			qc.invalidateQueries({ queryKey: chatKeys.conversations() });
		},
		onError: () => toast.error("在线状态设置失败，请重试"),
	});
};

export const useSetBotSpeaking = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, userId, allowed }: { id: string; userId: string; allowed: boolean }) =>
			setBotSpeaking(id, userId, allowed),
		onSuccess: (_, variables) => {
			qc.invalidateQueries({ queryKey: chatKeys.members(variables.id) });
			qc.invalidateQueries({ queryKey: chatKeys.conversation(variables.id) });
		},
		onError: () => toast.error("灵伴发言权限设置失败，请重试"),
	});
};

export const useSetMemberSilenced = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({
			id,
			userId,
			silenced,
			duration_seconds,
			reason,
		}: {
			id: string;
			userId: string;
			silenced: boolean;
			duration_seconds?: number | null;
			reason?: string;
		}) => setMemberSilenced(id, userId, { silenced, duration_seconds, reason }),
		onSuccess: (_, variables) => {
			qc.invalidateQueries({ queryKey: chatKeys.members(variables.id) });
			qc.invalidateQueries({ queryKey: chatKeys.conversation(variables.id) });
			qc.invalidateQueries({ queryKey: chatKeys.conversations() });
		},
		onError: (error) =>
			toast.error(error instanceof Error && error.message ? error.message : "禁言设置失败"),
	});
};

export const useSetMemberRole = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({
			id,
			userId,
			role,
		}: {
			id: string;
			userId: string;
			role: "admin" | "member";
		}) => setMemberRole(id, userId, role),
		onSuccess: (_, variables) => {
			qc.invalidateQueries({ queryKey: chatKeys.members(variables.id) });
			qc.invalidateQueries({ queryKey: chatKeys.conversation(variables.id) });
			qc.invalidateQueries({ queryKey: chatKeys.conversations() });
		},
		onError: (error) =>
			toast.error(
				error instanceof Error && error.message ? error.message : "房间角色设置失败",
			),
	});
};
