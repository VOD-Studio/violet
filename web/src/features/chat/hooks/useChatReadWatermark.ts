import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { useMarkChatRead } from "../api/queries";
import type { ChatMessage } from "../model/types";

/** 允许高 DPI 子像素取整误差，与滚动贴底判定（distance <= 2）保持一致。 */
const SUBPIXEL_TOLERANCE_PX = 2;

interface ChatReadWatermarkOptions {
	conversationID: string;
	messages: ChatMessage[];
	unreadCount: number;
	active: boolean;
	showDetails: boolean;
	scrollContainerRef: RefObject<HTMLDivElement | null>;
	messageRefs: RefObject<Record<string, HTMLElement | null>>;
}

/** 只提交当前前台视口里完整可见消息的已读位置。 */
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
			const isVisible = (messageID: string) => {
				const bounds = messageRefs.current[messageID]?.getBoundingClientRect();
				return Boolean(
					bounds &&
						bounds.height > 0 &&
						bounds.bottom <= viewport.bottom + SUBPIXEL_TOLERANCE_PX &&
						bounds.bottom > viewport.top,
				);
			};
			const submitRead = (messageID: string) => {
				lastSubmittedReadRef.current = messageID;
				read.mutate(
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
			const previousIndex = messages.findIndex(
				(message) => message.id === lastSubmittedReadRef.current,
			);
			for (let index = messages.length - 1; index > previousIndex; index--) {
				const message = messages[index];
				if (message.id.startsWith("local:")) {
					continue;
				}
				if (!isVisible(message.id)) {
					continue;
				}
				submitRead(message.id);
				return;
			}
			// 若最新服务端消息已完整可见但会话仍显示未读（如旧列表响应竞态），补发一次已读对账。
			if (unreadCount > 0) {
				for (let index = messages.length - 1; index >= 0; index--) {
					const latest = messages[index];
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
		container.addEventListener("scroll", scheduleRead);
		window.addEventListener("focus", scheduleRead);
		window.addEventListener("resize", scheduleRead);
		window.addEventListener("pointerdown", scheduleRead);
		window.addEventListener("keydown", scheduleRead);
		document.addEventListener("visibilitychange", scheduleRead);
		const observer = new ResizeObserver(scheduleRead);
		observer.observe(container);
		if (container.firstElementChild) {
			observer.observe(container.firstElementChild);
		}
		scheduleRead();
		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
			container.removeEventListener("scroll", scheduleRead);
			window.removeEventListener("focus", scheduleRead);
			window.removeEventListener("resize", scheduleRead);
			window.removeEventListener("pointerdown", scheduleRead);
			window.removeEventListener("keydown", scheduleRead);
			document.removeEventListener("visibilitychange", scheduleRead);
		};
	}, [
		active,
		showDetails,
		conversationID,
		messages,
		unreadCount,
		read.mutate,
		scrollContainerRef,
		messageRefs,
	]);
}
