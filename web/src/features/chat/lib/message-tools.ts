import { emojiOnlyTokens } from "@shared/ui/emoji-text";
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

/** 整条消息就是别人的一个自定义表情，而且还没收进自己的表情时，返回它的 id。 */
export function emojiToSave(message: ChatMessage): string | undefined {
	if (message.type !== "text" || !message.custom_emote) return undefined;
	const tokens = emojiOnlyTokens(message.content ?? "", message.custom_emote);
	const ref = tokens?.length === 1 ? tokens[0].ref : undefined;
	return ref?.relation === "none" ? ref.custom_emoji_id : undefined;
}
