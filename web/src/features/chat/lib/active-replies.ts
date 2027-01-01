import type { PagedResponse } from "@shared/api/types";
import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { chatKeys } from "../api/keys";
import type { BotReply, ChatConversation, ChatMessage } from "../model/types";
import { isBotReplyActive } from "./bot-process";

/** 会话里多了一条消息：还在写的灵伴回复记进会话列表。 */
export function withActiveReply(
	conversation: ChatConversation,
	message: ChatMessage,
): ChatConversation {
	if (!isBotReplyActive(message.bot_reply)) return conversation;
	const others = conversation.active_replies?.filter(({ id }) => id !== message.id) ?? [];
	return { ...conversation, active_replies: [...others, message] };
}

/** 回复有了进展；写完或停下的从会话上拿掉。没有变化时返回原对象。 */
export function advanceActiveReply(
	conversation: ChatConversation,
	messageID: string,
	content: string,
	reply: BotReply,
): ChatConversation {
	const before = conversation.active_replies;
	const known = before?.find(({ id }) => id === messageID);
	if (!before || !known || (known.bot_reply?.revision ?? 0) > reply.revision) return conversation;
	return {
		...conversation,
		active_replies: isBotReplyActive(reply)
			? before.map((item) => (item === known ? { ...item, content, bot_reply: reply } : item))
			: before.filter((item) => item !== known),
	};
}

/** 把回复的进展写进会话列表，让没打开的会话也看得到它在做什么。 */
export function advanceListedReply(
	qc: QueryClient,
	conversationID: string,
	messageID: string,
	content: string,
	reply: BotReply,
) {
	const advance = (page: PagedResponse<ChatConversation>) => {
		const data = page.data.map((item) =>
			item.id === conversationID ? advanceActiveReply(item, messageID, content, reply) : item,
		);
		return data.some((item, index) => item !== page.data[index]) ? { ...page, data } : page;
	};
	qc.setQueryData<PagedResponse<ChatConversation>>(
		chatKeys.conversations(),
		(current) => current && advance(current),
	);
	qc.setQueryData<InfiniteData<PagedResponse<ChatConversation>>>(
		chatKeys.allConversations(),
		(current) => {
			if (!current) return current;
			const pages = current.pages.map(advance);
			return pages.some((page, index) => page !== current.pages[index])
				? { ...current, pages }
				: current;
		},
	);
}
