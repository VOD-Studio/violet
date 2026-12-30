import { apiPost } from "@shared/api/request";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { ChatMessage } from "../model/types";
import { chatKeys } from "./keys";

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
