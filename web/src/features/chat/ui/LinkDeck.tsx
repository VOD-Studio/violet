import { cn } from "cn";
import { motion, useReducedMotion } from "motion/react";
import {
	type KeyboardEvent,
	type MouseEvent,
	type PointerEvent,
	useEffect,
	useRef,
	useState,
} from "react";
import type { ChatLink } from "../lib/chat-links";
import { createLinkDeck } from "../lib/link-deck";
import { ChatLinkContextMenu } from "./ChatLinkContextMenu";
import { LinkPlayButton } from "./LinkPlayButton";
import { LinkIcon, LinkImage } from "./LinkRow";
import { LinkSummary } from "./LinkSummary";

/** 移动超过这么多像素算拖动，松手后不再打开链接。 */
const DRAG_AT = 5;
const WHEEL_STEP = 46;
const WHEEL_PAUSE_MS = 420;

function DeckFace({ link }: { link: ChatLink }) {
	return (
		<LinkSummary link={link}>
			{(summary) => (
				<ChatLinkContextMenu href={link.href}>
					<div
						data-chat-link-kind={link.kind}
						data-chat-link-url={link.href}
						className="relative size-full"
					>
						<a
							href={link.href}
							target="_blank"
							rel="noopener noreferrer"
							draggable={false}
							aria-busy={summary.pending || undefined}
							className="block size-full rounded-[14px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
						>
							<LinkImage
								src={summary.image}
								className="h-35.5 w-full"
								fallback={
									summary.quote ? (
										<span className="flex h-35.5 items-center bg-muted px-5">
											<span className="line-clamp-4 text-[17px] leading-normal wrap-anywhere">
												{summary.quote}
											</span>
										</span>
									) : (
										<span
											className={cn(
												"grid h-35.5 place-items-center bg-muted",
												summary.pending && "animate-pulse",
											)}
										>
											<LinkIcon
												kind={link.kind}
												className="size-24 bg-transparent"
											/>
										</span>
									)
								}
							/>
							<span className="block truncate px-3.25 pt-2.25 text-[15px] font-semibold">
								{summary.title}
							</span>
							<span className="block truncate px-3.25 text-[13px] text-muted-foreground">
								{summary.detail}
							</span>
						</a>
						<LinkPlayButton
							summary={summary}
							href={link.href}
							className="absolute top-11.75 left-1/2 size-12 -translate-x-1/2 bg-card text-primary shadow-soft hover:bg-card"
						/>
					</div>
				</ChatLinkContextMenu>
			)}
		</LinkSummary>
	);
}

/** 叠成一摞的链接，左右拖动或用左右方向键翻看，点最上面一张打开。 */
export function LinkDeck({
	links,
	top,
	onTopChange,
}: {
	links: readonly ChatLink[];
	top: number;
	onTopChange: (index: number) => void;
}) {
	const hostRef = useRef<HTMLDivElement>(null);
	const reducedRef = useRef(false);
	reducedRef.current = useReducedMotion() ?? false;
	const [deck] = useState(() =>
		createLinkDeck(
			links.length,
			() => hostRef.current?.offsetWidth || 340,
			() => reducedRef.current,
			onTopChange,
		),
	);
	const drag = useRef<{
		id: number;
		startX: number;
		startY: number;
		/** 卡片横向位置与指针的差。 */
		offset: number;
		moved: boolean;
		trail: { time: number; x: number }[];
	} | null>(null);
	const draggedRef = useRef(false);
	useEffect(() => () => deck.dispose(), [deck]);

	useEffect(() => {
		const host = hostRef.current;
		if (!host) return;
		let distance = 0;
		let pausedUntil = 0;
		const onWheel = (event: WheelEvent) => {
			if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
			event.preventDefault();
			if (event.timeStamp < pausedUntil) return;
			distance += event.deltaX;
			if (Math.abs(distance) < WHEEL_STEP) return;
			deck.turn(distance > 0 ? 1 : -1);
			distance = 0;
			pausedUntil = event.timeStamp + WHEEL_PAUSE_MS;
		};
		host.addEventListener("wheel", onWheel, { passive: false });
		return () => host.removeEventListener("wheel", onWheel);
	}, [deck]);

	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		// 消息的左滑回复和长按不接管这里
		event.stopPropagation();
		if (event.button !== 0 || !event.isPrimary) return;
		const x = deck.grab();
		draggedRef.current = Math.abs(x) > 1;
		drag.current = {
			id: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			offset: x - event.clientX,
			moved: draggedRef.current,
			trail: [{ time: event.timeStamp, x: event.clientX }],
		};
	};
	const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
		const current = drag.current;
		if (!current || event.pointerId !== current.id) return;
		if (!current.moved) {
			if (
				Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < DRAG_AT
			)
				return;
			current.moved = true;
			// 从真正拖起来的地方算，不跳一下
			current.offset += current.startX - event.clientX;
			draggedRef.current = true;
		}
		// 拖起来才接管指针，否则点击不会落到链接上
		if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.setPointerCapture(event.pointerId);
		}
		current.trail.push({ time: event.timeStamp, x: event.clientX });
		if (current.trail.length > 6) current.trail.shift();
		deck.drag(event.clientX + current.offset);
	};
	const finish = (event: PointerEvent<HTMLDivElement>) => {
		const current = drag.current;
		if (!current || event.pointerId !== current.id) return;
		drag.current = null;
		const first = current.trail[0];
		const last = current.trail[current.trail.length - 1];
		const stale = event.type !== "pointerup" || event.timeStamp - last.time > 90;
		deck.release(stale ? 0 : ((last.x - first.x) / Math.max(8, last.time - first.time)) * 1000);
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
		event.preventDefault();
		event.stopPropagation();
		deck.turn(event.key === "ArrowRight" ? 1 : -1);
		// 焦点跟到新的最上面一张，旧的那张随后不可操作
		requestAnimationFrame(() =>
			hostRef.current
				?.querySelector<HTMLElement>("[data-deck-top] a")
				?.focus({ preventScroll: true }),
		);
	};

	return (
		<div
			ref={hostRef}
			data-chat-link-deck=""
			className="relative h-59.5 cursor-grab touch-pan-y overflow-hidden select-none active:cursor-grabbing"
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={finish}
			onPointerCancel={finish}
			onPointerLeave={finish}
			onLostPointerCapture={finish}
			onKeyDown={onKeyDown}
			onDragStart={(event) => event.preventDefault()}
			onClickCapture={(event: MouseEvent) => {
				if (!draggedRef.current) return;
				draggedRef.current = false;
				event.preventDefault();
				event.stopPropagation();
			}}
		>
			{links.map((link, index) => (
				<motion.div
					key={link.key}
					style={deck.cards[index]}
					data-deck-top={index === top ? "" : undefined}
					inert={index !== top}
					className="absolute inset-x-0 top-px h-51.5 chat-lake-card overflow-hidden rounded-[14px] shadow-[0_1px_5px_var(--lake-shade,transparent)]"
				>
					<DeckFace link={link} />
				</motion.div>
			))}
		</div>
	);
}
