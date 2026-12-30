import { formatRelativeTime } from "@shared/lib/date";
import { iconProps, Popover, PopoverTrigger, ScrollArea, WaterButton } from "@violet/ui";
import { Pin, X } from "lucide-react";
import { AnimatePresence, motion, useAnimate, useReducedMotion } from "motion/react";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { messagePreview } from "../../lib/conversation";
import type { ChatMessage, ChatUser, MessagePin } from "../../model/types";
import { ChatAvatar } from "../ChatAvatar";
import { LakePopover } from "../lake/LakePopover";

/** 竖条的高度、段距和最多画几段。 */
const RAIL = { height: 28, gap: 3, max: 4 };
/** 换下一条时上下挪这么远。 */
const SHIFT = 26;

const nameOf = (user: ChatUser) => user.display_name || user.username;

export interface PinnedBarProps {
	/** 先发的在前。 */
	pins: readonly MessagePin[];
	scrollRef: RefObject<HTMLElement | null>;
	/** 已经加载的消息所在的元素。 */
	nodeOf: (messageID: string) => HTMLElement | null | undefined;
	onJump: (messageID: string) => void;
	/** 省略时不能取消置顶。 */
	onUnpin?: (messages: ChatMessage[]) => void;
}

/**
 * 标题栏里的置顶条：显示屏幕中间往上最近的那条置顶，点一下跳过去，再点就是再往前一条。
 *
 * @remarks 没加载的置顶都比屏幕上的早，算作在上面。
 */
export function PinnedBar({ pins, scrollRef, nodeOf, onJump, onUnpin }: PinnedBarProps) {
	const still = useReducedMotion() ?? false;
	const [current, setCurrent] = useState({ index: pins.length - 1, direction: 0 });
	const [listOpen, setListOpen] = useState(false);
	const [scope, animate] = useAnimate<HTMLDivElement>();
	const lookup = useRef(nodeOf);
	lookup.current = nodeOf;

	useLayoutEffect(() => {
		const list = scrollRef.current;
		if (!list || pins.length === 0) return;
		let frame = 0;
		const update = () => {
			frame = 0;
			const middle =
				list.getBoundingClientRect().top + Math.max(0, list.clientHeight / 2 - 24);
			let above = pins.length - 1;
			for (; above >= 0; above--) {
				const node = lookup.current(pins[above].message.id);
				if (!node || node.getBoundingClientRect().bottom < middle) break;
			}
			const index = above < 0 ? pins.length - 1 : above;
			setCurrent((last) =>
				last.index === index ? last : { index, direction: index < last.index ? -1 : 1 },
			);
		};
		const schedule = () => {
			frame ||= requestAnimationFrame(update);
		};
		update();
		list.addEventListener("scroll", schedule, { passive: true });
		return () => {
			list.removeEventListener("scroll", schedule);
			cancelAnimationFrame(frame);
		};
	}, [pins, scrollRef]);

	// 多了一条就弹一下
	const count = useRef(pins.length);
	useEffect(() => {
		if (pins.length > count.current && !still && scope.current) {
			void animate(
				scope.current,
				{ scale: [0.72, 1] },
				{ type: "spring", stiffness: 380, damping: 17 },
			);
		}
		count.current = pins.length;
	}, [pins.length, still, animate, scope]);

	const index = Math.min(current.index, pins.length - 1);
	const shown = pins[index]?.message;
	if (!shown) return null;
	const { direction } = current;
	return (
		<div
			ref={scope}
			data-pin-target=""
			className="flex shrink-0 items-center rounded-full transition-[background-color] md:h-11.5 md:shrink md:basis-107.5 md:bg-[color-mix(in_srgb,var(--lake-bubble)_72%,transparent)] md:hover:bg-(--lake-bubble)"
		>
			<button
				type="button"
				aria-label={`跳到置顶的消息：${nameOf(shown.sender)}，${messagePreview(shown)}`}
				className="flex h-11.5 min-w-0 flex-1 items-center gap-2.75 rounded-full ps-4.75 pe-1 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-md:hidden"
				onClick={() => onJump(shown.id)}
			>
				{pins.length > 1 && <Rail count={pins.length} index={index} still={still} />}
				<span className="relative h-10 min-w-0 flex-1 overflow-hidden">
					<AnimatePresence initial={false} custom={direction}>
						<motion.span
							key={shown.id}
							custom={direction}
							variants={SLIDE}
							initial={still ? false : "enter"}
							animate="rest"
							exit={still ? undefined : "leave"}
							className="absolute inset-0 grid content-center text-sm/[1.32]"
						>
							<b className="truncate text-[13px] font-semibold text-primary">
								{nameOf(shown.sender)}
							</b>
							<span className="truncate">{messagePreview(shown)}</span>
						</motion.span>
					</AnimatePresence>
				</span>
			</button>
			<Popover open={listOpen} onOpenChange={setListOpen}>
				<PopoverTrigger asChild>
					<button
						type="button"
						aria-label={`全部 ${pins.length} 条置顶`}
						className="flex h-10.5 shrink-0 items-center gap-1.25 rounded-full px-2.25 hover:bg-selected focus-visible:outline-2 focus-visible:outline-ring md:me-1.25 md:h-9 md:px-3 md:text-muted-foreground"
					>
						<Pin aria-hidden="true" className="size-5 md:size-4.5" />
						{pins.length > 1 && (
							<b className="text-[13px] font-semibold tabular-nums">{pins.length}</b>
						)}
					</button>
				</PopoverTrigger>
				<LakePopover
					align="end"
					aria-label="置顶的消息"
					className="w-95 max-w-[calc(100vw-1.5rem)]"
				>
					<p className="px-3.25 pt-1.5 pb-1 text-[13px] text-muted-foreground">
						置顶的消息
					</p>
					<ScrollArea
						aria-label="置顶的消息"
						className="max-h-[min(24rem,60vh)] [--v-scroll-area-surface:var(--popover)]"
					>
						<AnimatePresence initial={false}>
							{[...pins].reverse().map(({ message }) => (
								<motion.div
									key={message.id}
									exit={still ? undefined : { height: 0, opacity: 0 }}
									transition={{ type: "spring", stiffness: 420, damping: 38 }}
									className="overflow-hidden"
								>
									<PinRow
										message={message}
										onJump={() => {
											setListOpen(false);
											onJump(message.id);
										}}
										onUnpin={onUnpin && (() => onUnpin([message]))}
									/>
								</motion.div>
							))}
						</AnimatePresence>
					</ScrollArea>
					{!onUnpin ? (
						<p className="px-3.25 pt-1 pb-2 text-[13px] text-muted-foreground">
							房主和房管能置顶、取消置顶
						</p>
					) : (
						pins.length > 1 && (
							<button
								type="button"
								data-danger=""
								className="v-water-menu__item"
								onClick={() => {
									setListOpen(false);
									onUnpin(pins.map(({ message }) => message));
								}}
							>
								全部取消置顶
							</button>
						)
					)}
				</LakePopover>
			</Popover>
		</div>
	);
}

const SLIDE = {
	enter: (direction: number) => ({ y: direction * SHIFT, opacity: 0 }),
	rest: {
		y: 0,
		opacity: 1,
		transition: { type: "spring", stiffness: 340, damping: 31 } as const,
	},
	leave: (direction: number) => ({
		y: -direction * SHIFT,
		opacity: 0,
		transition: { type: "spring", stiffness: 420, damping: 36 } as const,
	}),
};

/** 左边的竖条，分成几段，亮的那段是现在显示的这条。 */
function Rail({ count, index, still }: { count: number; index: number; still: boolean }) {
	const { height, gap, max } = RAIL;
	const parts = Math.min(max, count);
	const part = (height - gap * (parts - 1)) / parts;
	const at = count > max ? (index / (count - 1)) * (max - 1) : index;
	return (
		<svg
			aria-hidden="true"
			viewBox={`0 0 3 ${height}`}
			className="h-7 w-0.75 shrink-0 overflow-visible fill-primary"
		>
			{Array.from({ length: parts }, (_, order) => order).map((order) => (
				<rect
					key={order}
					y={order * (part + gap)}
					width={3}
					height={part}
					rx={1.5}
					opacity={0.26}
				/>
			))}
			<motion.rect
				initial={false}
				animate={{ y: at * (part + gap), height: part }}
				transition={
					still ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 28 }
				}
				width={3}
				rx={1.5}
			/>
		</svg>
	);
}

interface PinRowProps {
	message: ChatMessage;
	onJump: () => void;
	onUnpin?: () => void;
}

function PinRow({ message, onJump, onUnpin }: PinRowProps) {
	const media = message.media?.find(({ mime_type }) => mime_type.startsWith("image/"));
	return (
		<div className="flex h-15.5 items-center rounded-[18px] hover:bg-secondary">
			<button
				type="button"
				className="flex h-full min-w-0 flex-1 items-center gap-3 rounded-[18px] px-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
				onClick={onJump}
			>
				{media ? (
					<img
						alt=""
						src={media.thumbnail ?? media.url}
						className="size-9.5 shrink-0 rounded-[11px] object-cover"
					/>
				) : (
					<ChatAvatar
						user={message.sender}
						linked={false}
						className="size-9.5 shrink-0"
					/>
				)}
				<span className="min-w-0 flex-1 text-sm leading-snug">
					<span className="flex items-baseline gap-2">
						<b className="truncate font-semibold">{nameOf(message.sender)}</b>
						<time className="shrink-0 text-[13px] text-muted-foreground">
							{formatRelativeTime(message.created_at)}
						</time>
					</span>
					<span className="block truncate text-muted-foreground">
						{messagePreview(message)}
					</span>
				</span>
			</button>
			{onUnpin && (
				<WaterButton
					iconOnly
					size="sm"
					variant="ghost"
					aria-label="取消置顶"
					className="me-1.5 shrink-0"
					onClick={onUnpin}
				>
					<X {...iconProps(16)} aria-hidden="true" />
				</WaterButton>
			)}
		</div>
	);
}
