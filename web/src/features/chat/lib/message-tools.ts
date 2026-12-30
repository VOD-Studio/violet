import type { ChatConversation, ChatMessage } from "../model/types";
import { isBotReplyActive } from "./bot-process";

/** 能不能发到别的会话：投票、卡片、别的站点的图片和文件，以及还没写完的回复都不行。 */
export function canForward(message: ChatMessage): boolean {
	return (
		message.type !== "system" &&
		!message.is_deleted &&
		!message.poll &&
		!message.card &&
		!isBotReplyActive(message.bot_reply) &&
		!(message.sender.federation_id && message.media?.length)
	);
}

/** 现在不能往这个会话发消息的原因，能发时没有。 */
export function forwardBlock(
	conversation: ChatConversation,
	currentUserID: string,
): string | undefined {
	if (conversation.archived_at || conversation.federation?.read_only) return "那里归档了";
	const me = conversation.members?.find(({ user }) => user.id === currentUserID);
	return me && !me.can_speak ? "你在那里被禁言了" : undefined;
}
