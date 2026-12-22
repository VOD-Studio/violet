import { Avatar, type AvatarSize } from "@violet/ui";
import { cn } from "cn";
import { UsersRound } from "lucide-react";
import { memo, useState } from "react";
import type { ChatMember, ChatUser } from "../model/types";
import { avatarFallbackColorClass } from "./ChatAvatar";

export interface RoomAvatarProps {
	/** 群成员列表，最多取前 4 位拼成圆角方形马赛克头像。 */
	members?: readonly ChatMember[];
	/** 头像容器边长（px），默认 48。 */
	size?: Extract<AvatarSize, number>;
	className?: string;
}

function userInitial(user: ChatUser): string {
	const text = (user.display_name || user.username || "?").trim();
	return Array.from(text)[0]?.toUpperCase() || "?";
}

function MemberTile({ user, compact }: { user: ChatUser; compact: boolean }) {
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
				"flex size-full items-center justify-center font-semibold text-primary-foreground select-none",
				avatarFallbackColorClass(user.username || user.id),
				compact ? "text-[10px] leading-none" : "text-xs leading-none",
			)}
		>
			{userInitial(user)}
		</span>
	);
}

/**
 * 群聊圆角方形拼接头像：最多展示 4 位成员，按 1 / 2 / 3（左大右二）/ 4（2×2）铺满画幅，
 * 避免圆形外框裁切九宫格边角造成的杂乱观感；无成员时回退群组图标。
 */
export const RoomAvatar = memo(function RoomAvatar({
	members = [],
	size = 48,
	className,
}: RoomAvatarProps) {
	if (members.length === 0) {
		return <Avatar size={size} icon={<UsersRound className="size-5" />} alt="" />;
	}

	const items = members.slice(0, 4);
	const count = items.length;
	const single = count === 1;
	const compact = count >= 3;

	return (
		<span
			aria-hidden="true"
			data-room-avatar=""
			style={{ width: size, height: size }}
			className={cn(
				"inline-grid shrink-0 overflow-hidden rounded-xl bg-secondary/80 ring-1 ring-inset ring-border/60",
				single ? "grid-cols-1 grid-rows-1 p-0" : "gap-0.5 p-0.5",
				count === 2 && "grid-cols-2 grid-rows-1",
				count >= 3 && "grid-cols-2 grid-rows-2",
				className,
			)}
		>
			{items.map((member, index) => (
				<span
					key={member.user.id}
					className={cn(
						"block size-full overflow-hidden",
						single ? "rounded-xl" : "rounded-sm",
						count === 3 && index === 0 && "row-span-2",
					)}
				>
					<MemberTile
						user={member.user}
						compact={compact && !(count === 3 && index === 0)}
					/>
				</span>
			))}
		</span>
	);
});
