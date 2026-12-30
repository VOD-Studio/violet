import type { Emoji } from "@entities/emoji/model/types";
import type { AggregatedReaction } from "@entities/reaction/model/types";
import { useEmojiCatalog } from "@features/emojis/hooks/use-emoji-catalog";
import { EmojiContent } from "@features/emojis/ui/EmojiContent";
import {
	reactionLabel,
	reactionPeople,
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@violet/ui";
import { cn } from "cn";
import { AnimatePresence, usePresence } from "motion/react";
import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { useAddChatMessageReaction, useRemoveChatMessageReaction } from "../api/queries";
import { useChatMotion } from "../hooks/use-chat-motion";

/** 一条消息收到的回应。 */
export interface MessageBudsProps {
	conversationId: string;
	messageId: string;
	currentUserId: string;
	reactions: AggregatedReaction[];
	/** 只读会话和已删除的消息照常显示，但不能增删。 */
	readOnly?: boolean;
	mine: boolean;
}

/** 动效与读屏共用的键，和表情目录里的一致。 */
const budKey = (reaction: AggregatedReaction) =>
	reaction.emoji_id > 0
		? `system:${reaction.emoji_id}`
		: `remote:${reaction.emoji_name}:${reaction.emoji_url}`;

/** 气泡下沿挂着的回应，和气泡连成一块水；最后一个缩回去之后才让出位置。 */
export function MessageBuds({
	conversationId,
	messageId,
	currentUserId,
	reactions,
	readOnly = false,
	mine,
}: MessageBudsProps) {
	const add = useAddChatMessageReaction(conversationId, messageId);
	const remove = useRemoveChatMessageReaction(conversationId, messageId);
	const catalog = useEmojiCatalog({ showMyEmojis: false });
	const motion = useChatMotion();
	const toggle = (reaction: AggregatedReaction, bud: HTMLElement) => {
		if (readOnly) return;
		if (reaction.emoji_id <= 0) {
			toast.info("来自远端站点的表情暂不支持直接点选");
			return;
		}
		if (reaction.self) {
			remove.mutate(reaction.emoji_id);
			return;
		}
		const key = budKey(reaction);
		catalog.select(key);
		add.mutate(reaction.emoji_id);
		const article = bud.closest("article");
		if (article) motion?.react(article, key);
	};
	return (
		<TooltipProvider delayDuration={150}>
			<AnimatePresence initial={false}>
				{reactions.map((reaction) => (
					<Bud
						key={budKey(reaction)}
						id={budKey(reaction)}
						reaction={reaction}
						meta={catalog.directory.byKey.get(budKey(reaction))}
						currentUserId={currentUserId}
						readOnly={readOnly}
						mine={mine}
						onToggle={(bud) => toggle(reaction, bud)}
					/>
				))}
			</AnimatePresence>
		</TooltipProvider>
	);
}

interface BudProps extends Required<Pick<MessageBudsProps, "currentUserId" | "readOnly" | "mine">> {
	id: string;
	reaction: AggregatedReaction;
	/** 目录里的同一个表情，用来认出颜文字。 */
	meta: Emoji | undefined;
	onToggle: (bud: HTMLElement) => void;
}

function Bud({ id, reaction, meta, currentUserId, readOnly, mine, onToggle }: BudProps) {
	const ref = useRef<HTMLButtonElement>(null);
	const [present, remove] = usePresence();
	const motion = useChatMotion();
	useEffect(() => {
		if (present) return;
		// 在弹簧停下的那一帧里就撤掉，列表才能在画出来之前补好滚动位置
		if (motion && ref.current) motion.retract(ref.current, () => flushSync(remove));
		else remove();
	}, [present, remove, motion]);
	const item = {
		id,
		name: reaction.emoji_name.replace(/^\[|\]$/g, ""),
		content: null,
		count: reaction.count,
		self: reaction.self,
		recentUsers: reaction.recent_users.map((user) => ({
			name: user.name,
			self: user.id === currentUserId,
		})),
	};
	const emoji: Emoji = {
		...meta,
		id: reaction.emoji_id,
		name: reaction.emoji_name,
		url: reaction.emoji_url,
		gif_url: reaction.gif_url,
	};
	return (
		<Tooltip open={present ? undefined : false}>
			<TooltipTrigger asChild>
				<button
					ref={ref}
					type="button"
					data-chat-bud={id}
					aria-label={reactionLabel(item)}
					aria-pressed={reaction.self}
					aria-disabled={readOnly || undefined}
					aria-hidden={!present || undefined}
					inert={!present}
					onClick={(event) => onToggle(event.currentTarget)}
					className={cn(
						"flex h-7.75 origin-top items-center gap-1.5 rounded-full pt-0.5 pr-2.75 pl-2.25 text-sm font-semibold tabular-nums outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
						mine
							? "bg-(--lake-mine-to) text-(--lake-mine-ink-soft) focus-visible:outline-(--lake-mine-ink) aria-pressed:text-(--lake-mine-ink)"
							: "bg-(--lake-bubble) text-muted-foreground aria-pressed:text-(--lake-deep)",
						// 有水形时底色由它一起画
						"data-lake-bud:bg-transparent",
					)}
				>
					<span
						aria-hidden="true"
						className="max-w-32 truncate text-[17px]/none [&_img]:size-4.75 [&_img]:object-contain"
					>
						<EmojiContent emoji={emoji} />
					</span>
					<span aria-hidden="true">{reaction.count > 99 ? "99+" : reaction.count}</span>
				</button>
			</TooltipTrigger>
			<TooltipContent>
				{item.name} · {reactionPeople(item)}
			</TooltipContent>
		</Tooltip>
	);
}
