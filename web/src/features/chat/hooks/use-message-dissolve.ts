import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { dissolveMessage } from "../lib/message-dust";
import type { ChatMessage } from "../model/types";

/** 尘埃散去后空位收拢用时，毫秒。 */
const CLOSE_MS = 260;

/**
 * 消息在眼前被删除时，先让原来的内容碎成尘埃，再换成删除后的样子并平滑收拢高度。
 *
 * @remarks 只看缓存里的消息有没有变成已删除，自己删、别人删和外站同步过来的都一样；
 * 删除请求照常发出，失败时消息没有变化，也就没有动画。
 * @returns 现在应当显示的消息，动画期间仍是删除前的
 */
export function useMessageDissolve(
	incoming: ChatMessage,
	articleRef: RefObject<HTMLElement | null>,
): ChatMessage {
	const [latest, setLatest] = useState(incoming);
	const [leaving, setLeaving] = useState<ChatMessage | null>(null);
	const heightBefore = useRef<number | null>(null);
	if (incoming !== latest) {
		setLatest(incoming);
		if (!incoming.is_deleted) setLeaving(null);
		else if (!latest.is_deleted && latest.id === incoming.id) setLeaving(latest);
	}

	useLayoutEffect(() => {
		const article = articleRef.current;
		const body = article?.querySelector<HTMLElement>("[data-chat-message-body]");
		if (!article || !body) return;
		if (leaving) {
			const stop = dissolveMessage(article, body, () => {
				heightBefore.current = article.offsetHeight;
				setLeaving(null);
			});
			if (!stop) {
				setLeaving(null);
				return;
			}
			return stop;
		}
		if (heightBefore.current === null) return;
		const height = body.offsetHeight;
		// 表情回应跟着一起消失，差值按整条消息算
		const extra = heightBefore.current - article.offsetHeight;
		heightBefore.current = null;
		body.animate(
			[
				{ height: `${height + Math.max(0, extra)}px`, opacity: 0 },
				{ height: `${height}px`, opacity: 1 },
			],
			{ duration: CLOSE_MS, easing: "cubic-bezier(0.2, 0, 0, 1)" },
		);
	}, [leaving, articleRef]);

	return leaving ?? incoming;
}
