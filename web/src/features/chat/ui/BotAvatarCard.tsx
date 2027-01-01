import { Popover, PopoverTrigger } from "@violet/ui";
import { cn } from "cn";
import { useState } from "react";
import { memberRights } from "../lib/member-rights";
import type { ChatConversation, ChatMember, ChatUser } from "../model/types";
import { ChatAvatar } from "./ChatAvatar";
import { MemberCard } from "./details/MemberCard";
import { LakePopover } from "./lake/LakePopover";

export interface BotAvatarCardProps {
	member: ChatMember;
	conversation: ChatConversation;
	me: ChatMember | undefined;
	/** 持有 chat:manage，可以在频道里禁言。 */
	canManageChannel: boolean;
	className?: string;
	onOpenConversation?: (id: string) => void;
	onMention?: (user: ChatUser) => void;
}

/** 消息旁边灵伴的头像，点开是它的资料卡。 */
export function BotAvatarCard({
	member,
	conversation,
	me,
	canManageChannel,
	className,
	...card
}: BotAvatarCardProps) {
	const [open, setOpen] = useState(false);
	const name = member.user.display_name || member.user.username;
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label={`${name} 的资料`}
					className={cn(
						"block rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
						className,
					)}
				>
					<ChatAvatar user={member.user} linked={false} className={className} />
				</button>
			</PopoverTrigger>
			<LakePopover align="start" aria-label={name} className="w-72.5 overflow-hidden">
				<MemberCard
					{...card}
					conversation={conversation}
					member={member}
					online
					rights={memberRights({ conversation, me, canManageChannel }, member)}
					onClose={() => setOpen(false)}
				/>
			</LakePopover>
		</Popover>
	);
}
