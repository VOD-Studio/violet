import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { sprayMessage } from "../lib/message-spray";
import type { ChatMessage } from "../model/types";

/** 水珠盖住原处后，过这么久再换掉内容，毫秒。 */
const SWAP_MS = 90;
const NONE: ReadonlyMap<string, ChatMessage> = new Map();

/**
 * 消息在眼前被撤回或删除时碎成水珠，再换成一行说明；上下的消息由列表自己弹拢。
 *
 * @remarks 只看列表里的消息有没有变成已删除，自己撤回、别人删和外站同步过来的都一样。
 * @param nodeOf - 按消息 ID 取它在页面上的元素
 * @returns 现在应当显示的消息，刚碎开的一瞬仍是删除前的
 */
export function useMessageDissolve(
	incoming: ChatMessage[],
	nodeOf: (messageID: string) => HTMLElement | null | undefined,
): ChatMessage[] {
	const [latest, setLatest] = useState(incoming);
	const [leaving, setLeaving] = useState(NONE);
	const sprayed = useRef(new Set<string>());
	const find = useRef(nodeOf);
	find.current = nodeOf;
	if (incoming !== latest) {
		setLatest(incoming);
		const gone = incoming.flatMap((message) => {
			if (!message.is_deleted || leaving.has(message.id)) return [];
			const before = latest.find(({ id }) => id === message.id);
			return before && !before.is_deleted ? [[message.id, before] as const] : [];
		});
		if (gone.length > 0) setLeaving(new Map([...leaving, ...gone]));
	}

	useLayoutEffect(() => {
		if (leaving.size === 0) return;
		let burst = false;
		for (const id of leaving.keys()) {
			if (sprayed.current.has(id)) {
				burst = true;
				continue;
			}
			sprayed.current.add(id);
			const body = find.current(id)?.querySelector<HTMLElement>("[data-chat-message-body]");
			if (body && sprayMessage(body)) burst = true;
		}
		const finish = () => {
			sprayed.current.clear();
			setLeaving(NONE);
		};
		if (!burst) {
			finish();
			return;
		}
		const timer = window.setTimeout(finish, SWAP_MS);
		return () => window.clearTimeout(timer);
	}, [leaving]);

	return useMemo(
		() =>
			leaving.size > 0
				? incoming.map((message) => leaving.get(message.id) ?? message)
				: incoming,
		[incoming, leaving],
	);
}
