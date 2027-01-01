import { Empty, ScrollArea, WaterButton } from "@violet/ui";
import { cn } from "cn";
import { ArrowDown, ArrowUp, AtSign } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type KeyboardEvent, type ReactNode, useRef } from "react";
import type { ConversationScrollState } from "../hooks/useConversationScroll";
import { MessageEmpty, MessageSkeleton } from "./chat-states";
import { LAKE_TINT_ROOT } from "./lake/lake-tint";
import { WaterDots } from "./lake/WaterDots";

interface ConversationMessageViewportProps {
	scroll: ConversationScrollState;
	empty: boolean;
	/** 还没有消息时写的话和头像。 */
	emptyTitle: string;
	emptyAvatar: ReactNode;
	loading: {
		pending: boolean;
		failed: boolean;
		reload: () => void;
		hasNextPage: boolean;
		fetchingNext: boolean;
	};
	children: ReactNode;
}

/** 焦点在消息记录或某条消息上时，上下键在消息之间走；从记录进入时先到看得见的最后一条。 */
function moveBetweenMessages(event: KeyboardEvent<HTMLDivElement>) {
	if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
	if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
	const list = event.currentTarget;
	const { target } = event;
	if (target !== list && !(target instanceof HTMLElement && target.matches("article"))) return;
	const messages = [...list.querySelectorAll<HTMLElement>("article")];
	const step = event.key === "ArrowUp" ? -1 : 1;
	const next =
		target === list
			? messages
					.filter(
						(message) =>
							message.getBoundingClientRect().top <
							list.getBoundingClientRect().bottom,
					)
					.at(-1)
			: messages[messages.indexOf(target as HTMLElement) + step];
	if (!next) return;
	event.preventDefault();
	next.focus({ preventScroll: true });
	next.scrollIntoView?.({ block: "nearest" });
}

/** 输入区不参与历史滚动，键盘和指针向上浏览时暂停追随新消息。 */
export function ConversationMessageViewport({
	scroll,
	empty,
	emptyTitle,
	emptyAvatar,
	loading,
	children,
}: ConversationMessageViewportProps) {
	const touchStartYRef = useRef<number | null>(null);
	return (
		<>
			<ScrollArea
				ref={scroll.scrollContainerRef}
				data-testid="chat-message-list"
				{...{ [LAKE_TINT_ROOT]: "" }}
				tabIndex={0}
				role="region"
				aria-label="消息记录"
				onScroll={scroll.handleScroll}
				onTouchStartCapture={(event) => {
					touchStartYRef.current = event.touches[0]?.clientY ?? null;
				}}
				onTouchEndCapture={() => {
					touchStartYRef.current = null;
				}}
				onTouchMoveCapture={(event) => {
					if (
						!(
							event.target instanceof Node &&
							event.currentTarget.contains(event.target)
						)
					) {
						return;
					}
					const currentY = event.touches[0]?.clientY;
					const startY = touchStartYRef.current;
					// 仅当手指明显向下拖动（查看更早历史）时暂停贴底追随，轻点抖动或向下滑不打断。
					if (startY === null || currentY === undefined || currentY > startY + 8) {
						scroll.pauseFollow();
					}
				}}
				onWheelCapture={(event) => {
					if (
						event.deltaY < 0 &&
						event.target instanceof Node &&
						event.currentTarget.contains(event.target)
					) {
						scroll.pauseFollow();
					}
				}}
				onKeyDownCapture={(event) => {
					if (
						event.target instanceof HTMLElement &&
						(event.target === event.currentTarget || event.target.matches("article")) &&
						(event.key === "ArrowUp" ||
							event.key === "PageUp" ||
							event.key === "Home" ||
							(event.key === " " && event.shiftKey))
					) {
						scroll.pauseFollow();
					}
				}}
				onKeyDown={moveBetweenMessages}
				className="min-h-0 flex-1 [--v-scroll-area-padding:1.25rem_calc(var(--chat-gutter)+var(--chat-side,0px))_0_var(--chat-gutter)] [--v-scroll-area-surface:transparent]"
				// 背景会动，不能盖一条同色的渐变，消息滚到上下边缘时自己淡出
				viewportClassName="flex flex-col justify-end-safe scroll-pb-[calc(var(--chat-dock)+0.5rem)] mask-t-from-[calc(100%-1.5rem)] mask-b-from-[calc(100%-5rem)] mask-b-to-[calc(100%-2rem)] md:mask-b-from-[calc(100%-6.25rem)] md:mask-b-to-[calc(100%-2.5rem)] [overflow-anchor:none]"
			>
				<div
					data-chat-timeline=""
					// 从输入框飞出来的消息会越过底边，裁掉才不会撑高滚动区
					className="relative mx-auto w-full max-w-205 shrink-0 overflow-y-clip pb-[calc(var(--chat-dock)+1rem)]"
				>
					{!empty && loading.hasNextPage && (
						<div
							ref={scroll.topSentinelRef}
							data-testid="chat-load-older-sentinel"
							className="flex min-h-8 items-center justify-center gap-2 py-2 text-xs text-muted-foreground"
						>
							<span
								aria-hidden={!loading.fetchingNext}
								className={cn(
									"inline-flex items-center gap-2 transition-opacity duration-150 motion-reduce:transition-none",
									loading.fetchingNext ? "opacity-100" : "opacity-0",
								)}
							>
								{loading.fetchingNext && (
									<>
										<WaterDots />
										<span className="sr-only">正在加载更早的消息</span>
									</>
								)}
							</span>
						</div>
					)}
					{loading.failed && empty ? (
						<Empty
							variant="plain"
							title="消息没加载出来"
							description="可能是网络不好"
							action={
								<WaterButton variant="soft" onClick={loading.reload}>
									再试一次
								</WaterButton>
							}
						/>
					) : loading.pending && empty ? (
						<MessageSkeleton />
					) : empty ? (
						<MessageEmpty avatar={emptyAvatar} title={emptyTitle} />
					) : (
						children
					)}
				</div>
			</ScrollArea>
			{scroll.unreadAboveCount > 0 && (
				<div
					data-chat-float=""
					className="pointer-events-none absolute top-3 right-[calc(1rem+var(--chat-side,0px))] z-10 will-change-[opacity] flex justify-end"
				>
					<WaterButton
						aria-label={`跳转到上方未读消息（${scroll.unreadAboveCount} 条）`}
						className="pointer-events-auto gap-1.5 bg-(--lake-bubble) px-3.5 text-(--lake-deep) shadow-soft"
						onClick={scroll.jumpToFirstUnread}
						size="sm"
						variant="soft"
					>
						<ArrowUp className="size-3.5" />
						<span className="text-xs font-medium tabular-nums">
							{scroll.unreadAboveCount > 99 ? "99+" : scroll.unreadAboveCount}{" "}
							条未读消息
						</span>
					</WaterButton>
				</div>
			)}
			{/* 和输入栏一样单独成层 */}
			<div
				data-chat-float=""
				className="pointer-events-none absolute right-[calc(1rem+var(--chat-side,0px))] bottom-[calc(var(--chat-dock)+0.75rem)] z-10 will-change-[opacity] flex flex-col items-end gap-2 md:right-[calc(1.75rem+var(--chat-side,0px))]"
			>
				<AnimatePresence>
					{scroll.unseenMentionCount > 0 && (
						<FloatingButton
							key="mention"
							label={`跳转到提及我的消息（${scroll.unseenMentionCount} 条）`}
							count={scroll.unseenMentionCount}
							onClick={scroll.jumpToNextMention}
						>
							<AtSign className="size-5.5" />
						</FloatingButton>
					)}
					{(scroll.showScrollBottom || scroll.unseenNewCount > 0) && (
						<FloatingButton
							key="bottom"
							label={
								scroll.unseenNewCount > 0
									? `${scroll.unseenNewCount} 条新消息，回到底部查看`
									: "回到底部"
							}
							count={scroll.unseenNewCount}
							onClick={() => {
								if (scroll.unseenNewCount > 0) scroll.jumpToUnreadOrBottom();
								else scroll.scrollToBottom(true, true);
							}}
						>
							<ArrowDown className="size-5.5" />
						</FloatingButton>
					)}
				</AnimatePresence>
			</div>
		</>
	);
}

interface FloatingButtonProps {
	label: string;
	/** 大于 0 时在右上角写出来。 */
	count: number;
	onClick: () => void;
	children: ReactNode;
}

/** 浮在消息右下角的圆按钮，弹出来，收起时缩回去。 */
function FloatingButton({ label, count, onClick, children }: FloatingButtonProps) {
	const still = useReducedMotion();
	return (
		<motion.button
			type="button"
			aria-label={label}
			onClick={onClick}
			initial={{ scale: still ? 1 : 0 }}
			animate={{ scale: 1 }}
			exit={{ scale: still ? 1 : 0 }}
			transition={{ type: "spring", stiffness: 420, damping: 24 }}
			className="pointer-events-auto relative grid size-12 place-items-center rounded-full bg-(--lake-bubble) text-foreground shadow-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
		>
			{children}
			{count > 0 && (
				<span className="absolute -top-1.5 -right-1 grid h-5.5 min-w-5.5 place-items-center rounded-full bg-destructive px-1.75 text-[13px] font-semibold tabular-nums text-destructive-foreground">
					{count > 99 ? "99+" : count}
				</span>
			)}
		</motion.button>
	);
}
