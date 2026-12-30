import { type RefObject, useLayoutEffect, useState } from "react";
import { sprayMessage } from "../lib/message-spray";
import type { ChatMessage } from "../model/types";

/** 水珠盖住原处后，过这么久再换掉内容，毫秒。 */
const SWAP_MS = 90;

/**
 * 消息在眼前被删除时碎成水珠，再换成删除后的样子；上下的消息由列表自己弹拢。
 *
 * @remarks 只看缓存里的消息有没有变成已删除，自己删、别人删和外站同步过来的都一样；
 * 删除请求照常发出，失败时消息没有变化，也就没有动画。
 * @returns 现在应当显示的消息，刚碎开的一瞬仍是删除前的
 */
export function useMessageDissolve(
	incoming: ChatMessage,
	articleRef: RefObject<HTMLElement | null>,
): ChatMessage {
	const [latest, setLatest] = useState(incoming);
	const [leaving, setLeaving] = useState<ChatMessage | null>(null);
	if (incoming !== latest) {
		setLatest(incoming);
		if (!incoming.is_deleted) setLeaving(null);
		else if (!latest.is_deleted && latest.id === incoming.id) setLeaving(latest);
	}

	useLayoutEffect(() => {
		if (!leaving) return;
		const body = articleRef.current?.querySelector<HTMLElement>("[data-chat-message-body]");
		if (!body || !sprayMessage(body)) {
			setLeaving(null);
			return;
		}
		const timer = window.setTimeout(() => setLeaving(null), SWAP_MS);
		return () => window.clearTimeout(timer);
	}, [leaving, articleRef]);

	return leaving ?? incoming;
}
