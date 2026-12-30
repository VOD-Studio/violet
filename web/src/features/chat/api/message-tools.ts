import { apiDelete, apiGet, apiPost, apiPut } from "@shared/api/request";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { compareMessageOrder } from "../model/message-cache";
import type { ChatMessage, MessagePin } from "../model/types";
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
