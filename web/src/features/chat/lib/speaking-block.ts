import type { ChatConversation, ChatMember } from "../model/types";

/** 现在不能在会话里说话的原因：归档、自己被移出、被禁言，或者只让房主和房管说话。 */
export type SpeakingBlock = "archived" | "removed" | "silenced" | "admins";

/**
 * 自己现在能不能在会话里说话。
 *
 * @remarks 只决定界面怎么显示，服务端会再查一遍。
 */
export function speakingBlock(
	conversation: ChatConversation,
	me: ChatMember | undefined,
	silenced: boolean,
): SpeakingBlock | undefined {
	if (conversation.archived_at || conversation.federation?.read_only) return "archived";
	if (conversation.removed) return "removed";
	if (silenced) return "silenced";
	return conversation.only_admins_speak && me?.role === "member" ? "admins" : undefined;
}
