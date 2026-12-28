import type { LiveReply } from "../model/chat-live-replies";
import type { ChatMember, ChatMessage } from "../model/types";

/**
 * 把其他站点正在写的回复接到消息列表后面。
 *
 * @returns 正式消息已在列表里的，由它沿用草稿的 key；其余作为正在生成的消息
 */
export function mergeLiveReplies(
	conversationID: string,
	messages: ChatMessage[],
	replies: Record<string, LiveReply> | undefined,
	members: readonly ChatMember[],
): { settled: ChatMessage[]; live: ChatMessage[] } {
	const entries = Object.values(replies ?? {});
	if (entries.length === 0) return { settled: messages, live: [] };
	const keys = new Map(
		entries.flatMap((reply) =>
			reply.messageID && reply.startedAt ? [[reply.messageID, reply.id] as const] : [],
		),
	);
	const shown = new Set<string>();
	const settled = messages.map((message) => {
		const key = keys.get(message.id);
		if (key === undefined) return message;
		shown.add(key);
		return { ...message, client_message_id: key };
	});
	const live = entries.flatMap((reply): ChatMessage[] => {
		const sender = members.find((member) => member.user.id === reply.senderID)?.user;
		if (!reply.content || !sender || shown.has(reply.id)) return [];
		return [
			{
				id: reply.id,
				conversation_id: conversationID,
				sender,
				type: "text",
				content: reply.content,
				bot_reply: {
					status: "streaming",
					revision: reply.rev,
					updated_at: reply.updatedAt,
				},
				reactions: [],
				is_deleted: false,
				created_at: reply.startedAt,
			},
		];
	});
	return { settled, live };
}
