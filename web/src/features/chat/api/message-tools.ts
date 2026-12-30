import { apiPost } from "@shared/api/request";
import type { ChatMessage } from "../model/types";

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
