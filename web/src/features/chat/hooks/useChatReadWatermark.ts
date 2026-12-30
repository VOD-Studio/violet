import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { useMarkChatRead } from "../api/queries";
import type { ChatMessage } from "../model/types";

/** 允许高 DPI 子像素取整误差，与滚动贴底判定保持一致。 */
const SUBPIXEL_TOLERANCE_PX = 2;
/** 底部留白（pb-4 = 16px）与贴底容差，用于判定高消息已在底端可见。 */
const BOTTOM_EDGE_TOLERANCE_PX = 24;

interface ChatReadWatermarkOptions {
	conversationID: string;
	messages: ChatMessage[];
	unreadCount: number;
	active: boolean;
	showDetails: boolean;
	scrollContainerRef: RefObject<HTMLDivElement | null>;
	messageRefs: RefObject<Record<string, HTMLElement | null>>;
}

/** 只提交当前前台视口里完整可见（或贴底视口内已露出）消息的已读位置。 */
export function useChatReadWatermark({
	conversationID,
	messages,
	unreadCount,
	active,
	showDetails,
	scrollContainerRef,
	messageRefs,
}: ChatReadWatermarkOptions) {
	const read = useMarkChatRead();
	const lastSubmittedReadRef = useRef<string | null>(null);
	const retriedUnreadForRef = useRef<string | null>(null);
	const messagesRef = useRef(messages);
	const unreadCountRef = useRef(unreadCount);
	const isPendingRef = useRef(Boolean(read.isPending));
	const mutateRef = useRef(read.mutate);
	const scheduleRef = useRef<(() => void) | null>(null);
	messagesRef.current = messages;
	unreadCountRef.current = unreadCount;
	isPendingRef.current = Boolean(read.isPending);
	mutateRef.current = read.mutate;

	useLayoutEffect(() => {
		if (conversationID) {
			lastSubmittedReadRef.current = null;
			retriedUnreadForRef.current = null;
		}
	}, [conversationID]);

	useEffect(() => {
		if (unreadCount === 0) {
			retriedUnreadForRef.current = null;
		}
	}, [unreadCount]);

	useEffect(() => {
		const container = scrollContainerRef.current;
		if (!container || !active || showDetails) {
			scheduleRef.current = null;
			return;
		}
		let frame = 0;
		const markVisibleRead = () => {
			if (document.visibilityState !== "visible" || !document.hasFocus()) {
				return;
			}
			const viewport = container.getBoundingClientRect();
			if (viewport.height <= 0) {
				return;
			}
			const atBottom =
				container.clientHeight > 0 &&
				container.scrollHeight - container.scrollTop - container.clientHeight <=
					BOTTOM_EDGE_TOLERANCE_PX;
			// 输入栏浮在消息上面，它后面的不算看见
			const covered = Number.parseFloat(getComputedStyle(container).scrollPaddingBottom) || 0;
			const bottom = viewport.bottom - covered;
			const isVisible = (messageID: string) => {
				const bounds = messageRefs.current[messageID]?.getBoundingClientRect();
				if (!bounds || bounds.height <= 0 || bounds.bottom <= viewport.top) {
					return false;
				}
				if (bounds.bottom <= bottom + SUBPIXEL_TOLERANCE_PX) {
					return true;
				}
				// 容器已滚到底部时，过高消息或底部脚标落入 pb-4 留白区也视为已读。
				return atBottom && bounds.top < bottom;
			};
			const submitRead = (messageID: string) => {
				lastSubmittedReadRef.current = messageID;
				mutateRef.current(
					{ id: conversationID, messageId: messageID },
					{
						onError: () => {
							if (lastSubmittedReadRef.current === messageID) {
								lastSubmittedReadRef.current = null;
							}
							if (retriedUnreadForRef.current === messageID) {
								retriedUnreadForRef.current = null;
							}
						},
					},
				);
			};
			const currentMessages = messagesRef.current;
			const previousIndex = currentMessages.findIndex(
				(message) => message.id === lastSubmittedReadRef.current,
			);
			for (let index = currentMessages.length - 1; index > previousIndex; index--) {
				const message = currentMessages[index];
				if (message.id.startsWith("local:")) {
					continue;
				}
				if (!isVisible(message.id)) {
					continue;
				}
				submitRead(message.id);
				return;
			}
			// 若最新服务端消息已可见但会话仍显示未读（如旧列表响应竞态），在非在途状态下补发一次已读对账。
			if (unreadCountRef.current > 0 && !isPendingRef.current) {
				for (let index = currentMessages.length - 1; index >= 0; index--) {
					const latest = currentMessages[index];
					if (latest.id.startsWith("local:")) {
						continue;
					}
					if (
						lastSubmittedReadRef.current === latest.id &&
						retriedUnreadForRef.current !== latest.id &&
						isVisible(latest.id)
					) {
						retriedUnreadForRef.current = latest.id;
						submitRead(latest.id);
					}
					break;
				}
			}
		};
		const scheduleRead = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(markVisibleRead);
		};
		scheduleRef.current = scheduleRead;
		container.addEventListener("scroll", scheduleRead, { passive: true });
		window.addEventListener("focus", scheduleRead);
		window.addEventListener("resize", scheduleRead);
		window.addEventListener("pointerdown", scheduleRead);
		document.addEventListener("visibilitychange", scheduleRead);
		const observer = new ResizeObserver(scheduleRead);
		observer.observe(container);
		if (container.firstElementChild) {
			observer.observe(container.firstElementChild);
		}
		scheduleRead();
		return () => {
			cancelAnimationFrame(frame);
			scheduleRef.current = null;
			observer.disconnect();
			container.removeEventListener("scroll", scheduleRead);
			window.removeEventListener("focus", scheduleRead);
			window.removeEventListener("resize", scheduleRead);
			window.removeEventListener("pointerdown", scheduleRead);
			document.removeEventListener("visibilitychange", scheduleRead);
		};
	}, [active, showDetails, conversationID, scrollContainerRef, messageRefs]);

	// 消息批次或未读数变化时只触发一次轻量对账，不拆装滚动监听器与 ResizeObserver。
	// biome-ignore lint/correctness/useExhaustiveDependencies: messages 与 unreadCount 仅作触发器
	useEffect(() => {
		scheduleRef.current?.();
	}, [messages, unreadCount]);
}
