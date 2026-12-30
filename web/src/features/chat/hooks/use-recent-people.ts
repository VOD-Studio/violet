import { useMemo } from "react";
import { conversationTargetUser } from "../lib/conversation";
import { resolveOnline, useChatPresenceStore } from "../model/chat-presence-store";
import type { ChatConversation, ChatUser } from "../model/types";

/** 最近聊过的人，带在线状态。 */
export interface RecentPerson {
	user: ChatUser;
	online: boolean;
}

const LIMIT = 6;

/** 从私聊里取最近聊过的人，不含自己和要用跨站地址找的人。 */
export function useRecentPeople(
	conversations: readonly ChatConversation[],
	currentUserID: string,
): RecentPerson[] {
	const overrides = useChatPresenceStore((state) => state.overrides);
	return useMemo(
		() =>
			conversations
				.filter(({ kind }) => kind === "direct")
				.map((conversation) => {
					const user = conversationTargetUser(conversation, currentUserID);
					const member = conversation.members?.find((item) => item.user.id === user.id);
					const online =
						!user.is_bot && resolveOnline(overrides, user.id, member?.online ?? false);
					return { user, online };
				})
				.filter(({ user }) => !user.federation_id && user.id !== currentUserID)
				.slice(0, LIMIT),
		[conversations, currentUserID, overrides],
	);
}
