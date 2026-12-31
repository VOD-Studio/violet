import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { layoutTop } from "../lib/glide-scroll";
import type { ChatMessage } from "../model/types";

interface AppearanceScrollFollowOptions {
	scrollRef: RefObject<HTMLDivElement | null>;
	followLatestRef: RefObject<boolean>;
	prependAnchorRef: RefObject<number | null>;
	/** 正在滑向别处，位置由它决定，这里不插手。 */
	glidingRef: RefObject<unknown>;
	messageRefs: RefObject<Record<string, HTMLElement | null>>;
	messages: ChatMessage[];
	conversationID: string;
}

interface MessageScrollAnchor {
	messageID: string;
	edge: "top" | "bottom";
	offset: number;
}

/**
 * 贴底时跟随末条，翻阅历史时保持下方消息的位置。
 *
 * @remarks 顶部翻页的高度回补由调用方完成，此处不重复补偿。
 * @returns `hold` 让一条消息停在屏幕上原来的地方，期间贴底也不跟随；返回的函数解除它。
 */
export function useAppearanceScrollFollow({
	scrollRef,
	followLatestRef,
	prependAnchorRef,
	glidingRef,
	messageRefs,
	messages,
	conversationID,
}: AppearanceScrollFollowOptions) {
	const messagesRef = useRef(messages);
	const heldRef = useRef<{ element: HTMLElement; offset: number } | null>(null);
	const restoreRef = useRef<{ conversationID: string; restore: () => void } | null>(null);
	useLayoutEffect(() => {
		messagesRef.current = messages;
		if (restoreRef.current?.conversationID === conversationID) {
			restoreRef.current.restore();
		}
	}, [messages, conversationID]);

	useEffect(() => {
		const viewport = scrollRef.current;
		const content = viewport?.firstElementChild;
		if (!viewport || !content || typeof ResizeObserver === "undefined") return;
		let previousHeight = viewport.scrollHeight;
		let previousClientHeight = viewport.clientHeight;
		let previousTop = viewport.scrollTop;
		const captureAnchor = (): MessageScrollAnchor | null => {
			// 静默机器人回复等消息不渲染 DOM 节点；跳过无节点消息，避免二分命中后直接放弃锚定导致列表跳动。
			const mounted: { id: string; element: HTMLElement }[] = [];
			for (const msg of messagesRef.current) {
				const el = messageRefs.current[msg.id];
				if (el) mounted.push({ id: msg.id, element: el });
			}
			if (mounted.length === 0) return null;
			const bounds = viewport.getBoundingClientRect();
			let start = 0;
			let end = mounted.length;
			while (start < end) {
				const middle = Math.floor((start + end) / 2);
				if (mounted[middle].element.getBoundingClientRect().top < bounds.bottom) {
					start = middle + 1;
				} else {
					end = middle;
				}
			}
			const chosen = mounted[Math.min(start, mounted.length - 1)];
			const edge = start < mounted.length ? "top" : "bottom";
			return {
				messageID: chosen.id,
				edge,
				offset: chosen.element.getBoundingClientRect()[edge] - bounds.top,
			};
		};
		let anchor = followLatestRef.current ? null : captureAnchor();
		let scrollFrame = 0;
		const rememberPosition = (capture = !followLatestRef.current) => {
			previousHeight = viewport.scrollHeight;
			previousClientHeight = viewport.clientHeight;
			previousTop = viewport.scrollTop;
			anchor = capture && prependAnchorRef.current === null ? captureAnchor() : null;
		};
		const handleScroll = () => {
			if (
				prependAnchorRef.current !== null ||
				viewport.scrollTop !== previousTop ||
				(viewport.scrollHeight === previousHeight &&
					viewport.clientHeight === previousClientHeight)
			) {
				if (followLatestRef.current) {
					rememberPosition(false);
					return;
				}
				previousHeight = viewport.scrollHeight;
				previousClientHeight = viewport.clientHeight;
				previousTop = viewport.scrollTop;
				if (scrollFrame === 0) {
					scrollFrame = requestAnimationFrame(() => {
						scrollFrame = 0;
						anchor =
							!followLatestRef.current && prependAnchorRef.current === null
								? captureAnchor()
								: null;
					});
				}
			}
		};
		const restore = () => {
			if (prependAnchorRef.current !== null || glidingRef.current) {
				rememberPosition();
				return;
			}
			const held = heldRef.current;
			if (held?.element.isConnected) {
				viewport.scrollTop = layoutTop(held.element, viewport) - held.offset;
				rememberPosition();
				return;
			}
			if (followLatestRef.current) {
				const previousGap = Math.max(
					0,
					previousHeight - previousTop - previousClientHeight,
				);
				// 贴底容差内保留原有余量，避免内容更新时再吸附 1–2px。
				const gap = previousGap <= 2 ? previousGap : 0;
				viewport.scrollTop = Math.max(
					0,
					viewport.scrollHeight - viewport.clientHeight - gap,
				);
			} else if (anchor && viewport.scrollHeight !== previousHeight) {
				const element = messageRefs.current[anchor.messageID];
				if (element) {
					const offset =
						element.getBoundingClientRect()[anchor.edge] -
						viewport.getBoundingClientRect().top;
					viewport.scrollTop += offset - anchor.offset;
				}
			}
			rememberPosition();
		};
		restoreRef.current = { conversationID, restore };
		// React 更新和图片解码都在绘制前补偿，不能再等下一帧出现先下移后回弹。
		const observer = new ResizeObserver(restore);
		viewport.addEventListener("scroll", handleScroll, { passive: true });
		observer.observe(content);
		observer.observe(viewport);
		return () => {
			cancelAnimationFrame(scrollFrame);
			viewport.removeEventListener("scroll", handleScroll);
			observer.disconnect();
			restoreRef.current = null;
		};
	}, [scrollRef, followLatestRef, prependAnchorRef, glidingRef, messageRefs, conversationID]);

	const hold = useCallback(
		(element: HTMLElement) => {
			const viewport = scrollRef.current;
			if (!viewport) return () => {};
			const held = { element, offset: layoutTop(element, viewport) - viewport.scrollTop };
			heldRef.current = held;
			return () => {
				if (heldRef.current === held) heldRef.current = null;
			};
		},
		[scrollRef],
	);
	return { hold, heldRef };
}
