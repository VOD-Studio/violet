import { Avatar } from "@violet/ui";
import { cn } from "cn";
import { UsersRound } from "lucide-react";
import { memo, useState } from "react";
import type { ChatMember, ChatUser } from "../model/types";
import { avatarFallbackColorClass } from "./ChatAvatar";

export interface RoomAvatarProps {
	/** 群成员列表，取前两位叠成一对圆形头像。 */
	members?: readonly ChatMember[];
	/** 头像容器边长（px），默认 48。 */
	size?: number;
	className?: string;
}

function userInitial(user: ChatUser): string {
	const text = (user.display_name || user.username || "?").trim();
	return Array.from(text)[0]?.toUpperCase() || "?";
}

function MemberTile({ user, size }: { user: ChatUser; size: number }) {
	const [broken, setBroken] = useState(false);
	if (user.avatar_url && !broken) {
		return (
			<img
				alt=""
				src={user.avatar_url}
				loading="eager"
				decoding="async"
				draggable={false}
				onError={() => setBroken(true)}
				className="block size-full object-cover"
			/>
		);
	}
	return (
		<span
			aria-hidden="true"
			className={cn(
				"flex size-full items-center justify-center leading-none font-semibold text-primary-foreground select-none",
				avatarFallbackColorClass(user.username || user.id),
			)}
			style={{ fontSize: Math.round(size * 0.42) }}
		>
			{userInitial(user)}
		</span>
	);
}

/** 群聊头像：两位成员的圆头像错开叠在一起；只有一位时就是一个圆，没有成员时回退群组图标。 */
export const RoomAvatar = memo(function RoomAvatar({
	members = [],
	size = 48,
	className,
}: RoomAvatarProps) {
	if (members.length === 0) {
		return (
			<Avatar
				size={48}
				style={{ width: size, height: size }}
				icon={<UsersRound className="size-5" />}
				alt=""
			/>
		);
	}
	const pair = members.slice(0, 2);
	const diameter = pair.length === 1 ? size : Math.round(size * 0.66);
	return (
		<span
			aria-hidden="true"
			data-room-avatar=""
			style={{ width: size, height: size }}
			className={cn("relative block shrink-0", className)}
		>
			{pair.map((member, index) => (
				<span
					key={member.user.id}
					style={{ width: diameter, height: diameter }}
					className={cn(
						"absolute overflow-hidden rounded-full",
						index === 0 ? "top-0 left-0" : "right-0 bottom-0",
					)}
				>
					<MemberTile user={member.user} size={diameter} />
				</span>
			))}
		</span>
	);
});
