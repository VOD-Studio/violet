import { Avatar, type AvatarSize } from "@violet/ui";
import { cn } from "cn";
import { UsersRound } from "lucide-react";
import { memo, useState } from "react";
import type { ChatMember, ChatUser } from "../model/types";

export interface RoomAvatarProps {
	/** 群成员列表，最多取前 9 位拼成等大圆形网格。 */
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
				loading="lazy"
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
				"flex size-full items-center justify-center bg-card font-medium text-muted-foreground select-none",
				compact ? "text-[9px] leading-none" : "text-[11px] leading-none",
			)}
		>
			{userInitial(user)}
		</span>
	);
}

/**
 * 群聊默认成员拼接头像：外框与私聊/频道头像统一为圆形，内部每个成员格子严格等大等形，
 * 按成员数量自动排布为单人、2×2（2–4 人）或 3×3（5–9 人），无成员时回退群组图标。
 */
export const RoomAvatar = memo(function RoomAvatar({
	members = [],
	size = 48,
	className,
}: RoomAvatarProps) {
	if (members.length === 0) {
		return <Avatar size={size} icon={<UsersRound className="size-5" />} alt="" />;
	}

	const items = members.slice(0, 9);
	const cols = items.length === 1 ? 1 : items.length <= 4 ? 2 : 3;
	const compact = cols === 3;
	const rows: ChatMember[][] = [];
	const firstRowCount = items.length % cols;
	let cursor = 0;
	if (firstRowCount > 0) {
		rows.push(items.slice(0, firstRowCount));
		cursor = firstRowCount;
	}
	while (cursor < items.length) {
		rows.push(items.slice(cursor, cursor + cols));
		cursor += cols;
	}

	const pad = items.length === 1 ? 0 : compact ? 4 : 5;
	const gap = items.length === 1 ? 0 : 2;
	const inner = size - pad * 2;
	const tileSize = Math.floor((inner - gap * (cols - 1)) / cols);

	return (
		<span
			aria-hidden="true"
			data-room-avatar=""
			style={{ width: size, height: size, padding: pad, gap }}
			className={cn(
				"inline-flex shrink-0 flex-col items-center justify-center overflow-hidden rounded-full bg-muted",
				className,
			)}
		>
			{rows.map((row, rowIndex) => (
				<span
					key={row[0]?.user.id ?? rowIndex}
					style={{ gap }}
					className="flex items-center justify-center"
				>
					{row.map((member) => (
						<span
							key={member.user.id}
							style={{ width: tileSize, height: tileSize }}
							className="block shrink-0 overflow-hidden rounded-full"
						>
							<MemberTile user={member.user} compact={compact} />
						</span>
					))}
				</span>
			))}
		</span>
	);
});
