import { apiDelete, apiGet, apiGetPaged, apiPost, apiPut } from "@shared/api/request";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { toast } from "sonner";
import { compareMessageOrder, updateMessage } from "../model/message-cache";
import type { BotDecision, ChatMessage, MessagePin } from "../model/types";
import { chatKeys, chatQueryMeta } from "./keys";

const messagePath = (message: Pick<ChatMessage, "id" | "conversation_id">) =>
	`/chat/conversations/${message.conversation_id}/messages/${message.id}`;

export interface ForwardInput {
	conversation_ids: string[];
	/** 跟在后面单独发的一句话。 */
	comment?: string;
	/** 写明最初的作者。 */
	with_source: boolean;
}

/** 返回在各个会话里新发出的消息，附带的话也在内。 */
export const forwardChatMessage = (message: ChatMessage, input: ForwardInput, key: string) =>
	apiPost<ChatMessage[]>(`${messagePath(message)}/forward`, input, {
		headers: { "Idempotency-Key": key },
	});

/** 收进只有自己看得到的收藏会话，返回收藏里的那条消息。 */
export const collectChatMessage = (message: ChatMessage) =>
	apiPost<ChatMessage>(`${messagePath(message)}/collect`);

export const useCollectMessage = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: collectChatMessage,
		onSuccess: () => {
			toast.success("放进收藏了");
			void qc.invalidateQueries({ queryKey: chatKeys.conversations() });
		},
		onError: (error) => toast.error("没收藏成功", { description: error.message }),
	});
};

const pinsPath = (conversationID: string) => `/chat/conversations/${conversationID}/pins`;

/** 会话的全部置顶，先发的在前。 */
export const useMessagePins = (conversationID: string) =>
	useQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.pins(conversationID),
		queryFn: () => apiGet<MessagePin[]>(pinsPath(conversationID)),
		staleTime: 60_000,
	});

export interface PinInput {
	conversationID: string;
	messages: readonly ChatMessage[];
	pinned: boolean;
}

/** 置顶或取消，自己这边立刻显示；别人由 `pins.updated` 事件得知。 */
export const useSetMessagesPinned = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: async ({ conversationID, messages, pinned }: PinInput) => {
			const path = pinsPath(conversationID);
			const send = pinned ? apiPut<null> : apiDelete<null>;
			await Promise.all(messages.map(({ id }) => send(`${path}/${id}`)));
		},
		onMutate: async ({ conversationID, messages, pinned }) => {
			const queryKey = chatKeys.pins(conversationID);
			await qc.cancelQueries({ queryKey });
			const changed = new Set(messages.map(({ id }) => id));
			qc.setQueryData<MessagePin[]>(queryKey, (pins = []) => {
				const rest = pins.filter(({ message }) => !changed.has(message.id));
				if (!pinned) return rest;
				const pinned_at = new Date().toISOString();
				return [...rest, ...messages.map((message) => ({ message, pinned_at }))].sort(
					(a, b) => compareMessageOrder(a.message, b.message),
				);
			});
		},
		onError: (error, { pinned }) =>
			toast.error(pinned ? "没置顶成功" : "没取消成功", { description: error.message }),
		onSettled: (_data, _error, { conversationID }) =>
			qc.invalidateQueries({ queryKey: chatKeys.pins(conversationID) }),
	});
};

/** 按正文或文件名里的字找，或者只要图片和视频、文件和带链接的消息。 */
export type MessageSearchFilter = { q: string } | { kind: "media" | "file" };

/** 在会话的全部历史里找消息，新的在前；没写字时不请求。 */
export function useMessageSearch(conversationID: string, filter: MessageSearchFilter) {
	const query = useInfiniteQuery({
		meta: chatQueryMeta,
		queryKey:
			"kind" in filter
				? chatKeys.collections(conversationID, filter.kind)
				: chatKeys.search(conversationID, filter.q),
		queryFn: ({ pageParam, signal }) =>
			apiGetPaged<ChatMessage>(`/chat/conversations/${conversationID}/messages`, {
				params: { ...filter, cursor: pageParam || undefined, limit: 50 },
				signal,
			}),
		initialPageParam: "",
		getNextPageParam: ({ pagination }) => pagination.next_cursor ?? undefined,
		enabled: "kind" in filter || filter.q !== "",
	});
	const messages = useMemo(
		() => query.data?.pages.flatMap(({ data }) => data) ?? [],
		[query.data],
	);
	return { ...query, messages };
}

export type MessageSearchResult = ReturnType<typeof useMessageSearch>;

export interface CreatePollInput {
	question: string;
	options: string[];
	multi_select: boolean;
}

/** 本站的群里返回投票消息；跨站的群由持有站点发出来，晚一点才到。 */
export const createChatPoll = (conversationID: string, input: CreatePollInput, key: string) =>
	apiPost<ChatMessage | null>(`/chat/conversations/${conversationID}/polls`, input, {
		headers: { "Idempotency-Key": key },
	});

/** 票数先按自己的选择改好；跨站的由持有站点计票，查不到自己投过什么，原样返回。 */
export function withMyVote(message: ChatMessage, optionIDs: readonly string[]): ChatMessage {
	const { poll } = message;
	if (!poll?.mine) return message;
	const before = new Set(poll.mine);
	const after = new Set(optionIDs);
	return {
		...message,
		poll: {
			...poll,
			mine: [...optionIDs],
			total_voters: poll.total_voters + Number(after.size > 0) - Number(before.size > 0),
			tally: poll.tally?.map(({ option_id, votes }) => ({
				option_id,
				votes: votes + Number(after.has(option_id)) - Number(before.has(option_id)),
			})),
		},
	};
}

/** 投票，空数组收回自己的票。 */
export const useVotePoll = (message: ChatMessage) => {
	const qc = useQueryClient();
	return useMutation({
		// 连着点几下时按先后送达，最后一次算数
		scope: { id: `chat-poll:${message.id}` },
		mutationFn: (optionIDs: string[]) =>
			apiPut<null>(`${messagePath(message)}/vote`, { option_ids: optionIDs }),
		onMutate: (optionIDs) =>
			updateMessage(qc, message.conversation_id, message.id, (item) =>
				withMyVote(item, optionIDs),
			),
		onError: (error) => {
			toast.error("没投上", { description: error.message });
			void qc.invalidateQueries({ queryKey: chatKeys.messages(message.conversation_id) });
		},
	});
};

export const useClosePoll = (message: ChatMessage) =>
	useMutation({
		mutationFn: () => apiPost<null>(`${messagePath(message)}/close-poll`),
		onError: (error) => toast.error("没结束成", { description: error.message }),
	});

/** 让灵伴停下正在写的回复，结果由回复的更新送达。 */
export const useStopBotReply = (message: ChatMessage) =>
	useMutation({
		mutationFn: () => apiPost<null>(`${messagePath(message)}/stop`),
		onError: (error) => toast.error("没停下来", { description: error.message }),
	});

/** 让灵伴停下正在写的，先回自己排着队的这条。 */
export const useAnswerNext = (message: ChatMessage) =>
	useMutation({
		mutationFn: () => apiPost<null>(`${messagePath(message)}/answer-next`),
		onError: (error) => toast.error("没插到前面", { description: error.message }),
	});

/** 决定灵伴等着同意的一件事。 */
export const useDecideBotApproval = (message: ChatMessage, approvalID: string) =>
	useMutation({
		mutationFn: (decision: BotDecision) =>
			apiPost<null>(`${messagePath(message)}/approvals/${encodeURIComponent(approvalID)}`, {
				decision,
			}),
		onError: (error) => toast.error("没送到", { description: error.message }),
	});

/** 把推荐里的第 `index` 样放进自己的收藏，重复收下只留一条。 */
export const useCollectBotPick = (message: ChatMessage) => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (index: number) =>
			apiPost<null>(`${messagePath(message)}/picks/${index}/collect`),
		onSuccess: () => {
			toast.success("放进收藏了");
			void qc.invalidateQueries({ queryKey: chatKeys.conversations() });
		},
		onError: (error) => toast.error("没收下", { description: error.message }),
	});
};
