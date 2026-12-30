import { humanizeMentionTokens } from "@shared/lib/mention-token";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { enqueueChatMessage } from "../model/chat-outbox";
import type { ChatMessage, ChatUser } from "../model/types";

/** 点现成的按钮回话：以自己的身份引用那条消息，发一条普通消息，不碰输入框里的草稿。 */
export function useSendAnswer(conversationID: string, sender: ChatUser | undefined) {
	const qc = useQueryClient();
	return useCallback(
		(target: ChatMessage, text: string) => {
			if (!sender || target.type === "system") return;
			void enqueueChatMessage(qc, {
				id: conversationID,
				input: { type: "text", content: text, reply_to_id: target.id },
				idempotencyKey: crypto.randomUUID(),
				images: [],
				draft: {
					sender,
					reply_to: {
						id: target.id,
						sender: target.sender,
						type: target.type,
						content:
							target.content &&
							humanizeMentionTokens(target.content, target.mentions),
						is_deleted: target.is_deleted,
					},
				},
			}).catch(() => undefined);
		},
		[qc, conversationID, sender],
	);
}
