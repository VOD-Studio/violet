import { cn } from "cn";
import { Check } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useRef } from "react";
import type { ChatUser } from "../../model/types";
import { BotTag } from "../BotTag";
import { ChatAvatar } from "../ChatAvatar";

const ROW =
	"flex h-16 w-full items-center gap-3.25 rounded-[20px] px-3 text-left hover:bg-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-50";

/** 多选用的圆勾。 */
export function PickMark({ checked, className }: { checked: boolean; className?: string }) {
	const still = useReducedMotion();
	const shown = useRef(checked);
	const changed = shown.current !== checked;
	useEffect(() => {
		shown.current = checked;
	}, [checked]);
	return (
		<motion.span
			key={String(checked)}
			initial={changed && !still ? { scale: 0.6 } : false}
			animate={{ scale: 1 }}
			transition={{ type: "spring", stiffness: 420, damping: 15 }}
			aria-hidden="true"
			className={cn(
				"grid size-6 shrink-0 place-items-center rounded-full transition-colors",
				checked ? "bg-primary text-primary-foreground" : "bg-selected text-transparent",
				className,
			)}
		>
			<Check className="size-3.75" strokeWidth={2.6} />
		</motion.span>
	);
}

export interface PersonRowProps {
	user: ChatUser;
	picked: boolean;
	online?: boolean;
	/** 不能选的原因，写在名字下面。 */
	blocked?: string;
	onToggle: () => void;
}

/** 选人列表里的一行。 */
export function PersonRow({ user, picked, online = false, blocked, onToggle }: PersonRowProps) {
	return (
		<button
			type="button"
			aria-pressed={picked}
			disabled={blocked !== undefined}
			className={ROW}
			onClick={onToggle}
		>
			<span className="relative shrink-0">
				<ChatAvatar user={user} linked={false} className="size-11.5" />
				{online && (
					<span
						aria-hidden="true"
						className="absolute -right-px -bottom-px size-3.5 rounded-full border-3 border-card bg-(--lake-online)"
					/>
				)}
			</span>
			<RowText
				title={
					<>
						<span className="truncate">{user.display_name || user.username}</span>
						{user.is_bot && <BotTag />}
					</>
				}
				detail={blocked ?? `@${user.username}`}
			/>
			<PickMark checked={picked} />
		</button>
	);
}

/** 选人列表最上面的入口。 */
export function EntryRow({
	icon,
	title,
	detail,
	onClick,
}: {
	icon: ReactNode;
	title: string;
	detail: string;
	onClick: () => void;
}) {
	return (
		<button type="button" className={ROW} onClick={onClick}>
			<span
				aria-hidden="true"
				className="grid size-11.5 shrink-0 place-items-center rounded-full bg-selected text-primary *:size-5"
			>
				{icon}
			</span>
			<RowText title={title} detail={detail} />
		</button>
	);
}

function RowText({ title, detail }: { title: ReactNode; detail: string }) {
	return (
		<span className="min-w-0 flex-1 leading-snug">
			<span className="flex items-center gap-1.5 font-semibold">{title}</span>
			<span className="block truncate text-[13px] text-muted-foreground">{detail}</span>
		</span>
	);
}
