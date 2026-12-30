import { emojiOnlyTokens } from "@shared/ui/emoji-text";
import type { ChatConversation, ChatMessage, MemberRole } from "../model/types";
import { isBotReplyActive } from "./bot-process";
import { isGroupKind } from "./conversation";

/** 服务端已经有的、写完了的消息，可以拿来置顶或转存。 */
export function isSettled(message: ChatMessage): boolean {
	return (
		message.type !== "system" &&
		!message.is_deleted &&
		!message.id.startsWith("local:") &&
		!isBotReplyActive(message.bot_reply)
	);
}

/** 能不能发到别的会话：投票、卡片、别的站点的图片和文件，以及还没写完的回复都不行。 */
export function canForward(message: ChatMessage): boolean {
	return (
		isSettled(message) &&
		!message.poll &&
		!message.card &&
		!(message.sender.federation_id && message.media?.length)
	);
}

/**
 * 能不能置顶消息：私聊和收藏里都能，群里归房主和房管，频道还归管理员。
 *
 * @param canManageChannel - 持有 chat:manage。
 */
export function canPinMessages(
	conversation: ChatConversation,
	role: MemberRole | undefined,
	canManageChannel: boolean,
): boolean {
	if (conversation.archived_at || conversation.federation?.read_only || conversation.removed)
		return false;
	if (!isGroupKind(conversation.kind)) return true;
	if (conversation.kind === "channel" && canManageChannel) return true;
	return role === "owner" || role === "admin";
}

/** 现在不能往这个会话发消息的原因，能发时没有。 */
export function forwardBlock(
	conversation: ChatConversation,
	currentUserID: string,
): string | undefined {
	if (conversation.archived_at || conversation.federation?.read_only) return "那里归档了";
	if (conversation.removed) return "你已经不在那里了";
	const me = conversation.members?.find(({ user }) => user.id === currentUserID);
	if (me && !me.can_speak) return "你在那里被禁言了";
	return conversation.only_admins_speak && me?.role === "member"
		? "那里只有房主和房管能说话"
		: undefined;
}

/** 整条消息就是别人的一个自定义表情，而且还没收进自己的表情时，返回它的 id。 */
export function emojiToSave(message: ChatMessage): string | undefined {
	if (message.type !== "text" || !message.custom_emote) return undefined;
	const tokens = emojiOnlyTokens(message.content ?? "", message.custom_emote);
	const ref = tokens?.length === 1 ? tokens[0].ref : undefined;
	return ref?.relation === "none" ? ref.custom_emoji_id : undefined;
}
