import { Empty, ScrollArea, Spinner, WaterButton } from "@violet/ui";
import { cn } from "cn";
import { ArrowDown, ArrowUp, AtSign } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useRef } from "react";
import type { ConversationScrollState } from "../hooks/useConversationScroll";
import { MessageEmpty, MessageSkeleton } from "./chat-states";
import { LAKE_TINT_ROOT } from "./lake/lake-tint";

interface ConversationMessageViewportProps {
	scroll: ConversationScrollState;
	empty: boolean;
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
				className="min-h-0 flex-1 [--v-scroll-area-padding:1.25rem_var(--chat-gutter)_0] [--v-scroll-area-surface:transparent]"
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
										<Spinner size={16} aria-hidden="true" />
										加载更早的消息…
									</>
								)}
							</span>
						</div>
					)}
					{loading.failed && empty ? (
						<Empty
							variant="plain"
							title="消息加载失败"
							description="可以重新加载，草稿不会清空。"
							action={
								<WaterButton variant="soft" onClick={loading.reload}>
									重新加载消息
								</WaterButton>
							}
						/>
					) : loading.pending && empty ? (
						<MessageSkeleton />
					) : empty ? (
						<MessageEmpty />
					) : (
						children
					)}
				</div>
			</ScrollArea>
			{scroll.unreadAboveCount > 0 && (
				<div className="pointer-events-none absolute top-3 right-4 z-10 flex justify-end">
					<WaterButton
						aria-label={`跳转到上方未读消息（${scroll.unreadAboveCount} 条）`}
						className="pointer-events-auto gap-1.5 border border-primary/30 bg-card px-3 text-primary shadow-soft hover:bg-accent"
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
			{(scroll.unseenMentionCount > 0 ||
				scroll.showScrollBottom ||
				scroll.unseenNewCount > 0) && (
				<div className="pointer-events-none absolute right-4 bottom-[calc(var(--chat-dock)+0.5rem)] z-10 flex flex-col items-end gap-2">
					{scroll.unseenMentionCount > 0 && (
						<WaterButton
							aria-label={`跳转到提及我的消息（${scroll.unseenMentionCount} 条）`}
							className="pointer-events-auto gap-1 border border-primary/30 bg-card px-2.5 text-primary shadow-soft hover:bg-accent"
							onClick={scroll.jumpToNextMention}
							size="sm"
							variant="soft"
						>
							<AtSign className="size-3.5" />
							<span className="text-xs font-semibold tabular-nums">
								{scroll.unseenMentionCount > 99 ? "99+" : scroll.unseenMentionCount}
							</span>
						</WaterButton>
					)}
					{scroll.unseenNewCount > 0 ? (
						<WaterButton
							aria-label={`${scroll.unseenNewCount} 条新消息，回到底部查看`}
							className="pointer-events-auto gap-1.5 px-3 shadow-soft"
							onClick={scroll.jumpToUnreadOrBottom}
							size="sm"
						>
							<span className="text-xs font-medium tabular-nums">
								{scroll.unseenNewCount > 99 ? "99+" : scroll.unseenNewCount}{" "}
								条新消息
							</span>
							<ArrowDown className="size-3.5" />
						</WaterButton>
					) : scroll.showScrollBottom ? (
						<WaterButton
							aria-label="回到底部"
							className="pointer-events-auto border border-border bg-card shadow-soft"
							onClick={() => scroll.scrollToBottom(true, true)}
							iconOnly
							size="sm"
							variant="soft"
						>
							<ArrowDown className="size-4" />
						</WaterButton>
					) : null}
				</div>
			)}
		</>
	);
}
