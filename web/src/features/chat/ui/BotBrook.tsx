import { type RefObject, useEffect, useRef } from "react";
import type { BrookKind } from "../lib/bot-process";
import { type Brook, type BrookEnd, createBrook } from "../lib/brook";

export interface BotBrookProps {
	/** 眼下的动法；空着表示没在做事，水静下来后自己收掉。 */
	kind?: BrookKind;
	/** 收掉时是做完了、出错了，还是被叫停。 */
	end: BrookEnd;
	/** 找到了几处来源，多一处溅一下。 */
	found: number;
	/** 放字的那一行。 */
	line: RefObject<HTMLElement | null>;
}

/** 灵伴头像脚下的水。头像由整组消息共用，只有它停在这一条旁边时才画。 */
export function BotBrook({ kind, end, found, line }: BotBrookProps) {
	const hostRef = useRef<HTMLSpanElement>(null);
	const brook = useRef<Brook | null>(null);
	/** 正在平下来的上一片水。 */
	const ebbing = useRef<Brook | null>(null);
	useEffect(() => {
		if (!kind) {
			if (!brook.current) return;
			brook.current.end(end);
			ebbing.current = brook.current;
			brook.current = null;
			return;
		}
		if (brook.current) {
			brook.current.turn(kind);
			return;
		}
		const host = hostRef.current;
		const article = host?.closest("article");
		const group = article?.parentElement;
		const avatar = group?.querySelector<HTMLElement>(":scope > [data-chat-group-avatar] > *");
		const last = group && [...group.querySelectorAll(":scope > article")].at(-1);
		if (!host || !avatar || !line.current || last !== article) return;
		ebbing.current?.dispose();
		brook.current = createBrook({
			host,
			avatar,
			line: line.current,
			bubble: () => article?.querySelector<HTMLElement>("[data-chat-bubble]") ?? null,
			kind,
		});
	}, [kind, end, line]);
	const counted = useRef(found);
	useEffect(() => {
		if (found > counted.current) brook.current?.splash();
		counted.current = found;
	}, [found]);
	useEffect(
		() => () => {
			brook.current?.dispose();
			ebbing.current?.dispose();
			brook.current = null;
		},
		[],
	);
	return (
		<span
			ref={hostRef}
			aria-hidden="true"
			inert
			className="chat-brook pointer-events-none absolute bottom-0 -left-11.5 size-9"
		/>
	);
}
