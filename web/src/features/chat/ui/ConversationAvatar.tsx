import { Avatar } from "@violet/ui";
import { cn } from "cn";
import { Bookmark, Hash } from "lucide-react";
import { conversationTargetUser } from "../lib/conversation";
import type { ChatConversation, ChatMember } from "../model/types";
import { ChatAvatar } from "./ChatAvatar";
import { RoomAvatar } from "./RoomAvatar";

const SIZES = {
	30: "size-7.5",
	42: "size-10.5",
	44: "size-11",
	50: "size-12.5 text-lg",
	72: "size-18 text-2xl",
	84: "size-21 text-3xl",
} as const;

export interface ConversationAvatarProps {
	conversation: ChatConversation;
	currentUserID: string;
	/** 边长，像素。 */
	size: keyof typeof SIZES;
	/** 已经取到的成员，省略时用会话摘要里带的。 */
	members?: readonly ChatMember[];
}

/** 会话的头像：私聊是对方，群聊叠两个人，频道和收藏是图标。名字写在旁边，不重复朗读。 */
export function ConversationAvatar({
	conversation,
	currentUserID,
	size,
	members,
}: ConversationAvatarProps) {
	switch (conversation.kind) {
		case "room":
			return (
				<RoomAvatar
					members={members?.length ? members : conversation.members}
					size={size}
				/>
			);
		case "direct":
			return (
				<ChatAvatar
					user={conversationTargetUser(conversation, currentUserID)}
					className={cn("shrink-0", SIZES[size])}
					linked={false}
				/>
			);
		default: {
			const Icon = conversation.kind === "saved" ? Bookmark : Hash;
			return (
				<Avatar
					size={48}
					className={SIZES[size]}
					icon={<Icon className="size-1/2" />}
					alt=""
				/>
			);
		}
	}
}
