import { type SpringTarget, springSet, springStop, springTo } from "@shared/lib/spring";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { TimelineFold } from "../lib/timeline-motion";
import { useChatMotion } from "./use-chat-motion";
import { useMessageActions } from "./use-message-actions";

/** 不回弹，边缘停在哪里就是哪里。 */
const UNFOLD = { stiffness: 300, damping: 34 };
/** 底板的边是虚的，比内容大出一圈。 */
const BLEED = 12;
/** 自己会随边缘淡入淡出的一行带上这个标记。 */
export const UNFOLD_ROW = "data-unfold-row";

interface Unfolding extends SpringTarget {
	shown: number;
}

/** 同一条消息里排在后面的东西，不跟着消息列表让位，要自己挪。 */
function elementsAfter(start: HTMLElement, article: Element | null): HTMLElement[] {
	const after: HTMLElement[] = [];
	for (let at: Element | null = start; at && at !== article; at = at.parentElement) {
		for (let next = at.nextElementSibling; next; next = next.nextElementSibling) {
			if (next instanceof HTMLElement) after.push(next);
		}
	}
	return after;
}

export interface UnfoldOptions {
	open: boolean;
	/** 展开的内容。收起时它仍按全高排版，占的高度由外层决定。 */
	panel: RefObject<HTMLElement | null>;
	/** 点的那一行，展开时它留在原处；内容可以就在这一行里。 */
	line: RefObject<HTMLElement | null>;
	/** 收起时仍然露出来的高度。 @default 0 */
	peek?: number;
}

/**
 * 展开和收起一块内容。
 *
 * @remarks 只有「露出来多高」一个数在走：裁剪、每一行的淡入淡出、后面的东西和消息列表的让位都由它算，边缘始终贴着。
 * 走到一半再点，从当时的高度和速度往回。
 * @returns 内容还在不在；收起时要等走完才变成 false
 */
export function useUnfold({ open, panel, line, peek = 0 }: UnfoldOptions): boolean {
	const spring = useRef<Unfolding | null>(null);
	const fold = useRef<TimelineFold>(undefined);
	const actions = useMessageActions();
	const motion = useChatMotion();
	const around = useRef({ actions, motion });
	around.current = { actions, motion };
	const [present, setPresent] = useState(open);
	if (open && !present) setPresent(true);
	const last = useRef(open);

	useLayoutEffect(() => {
		if (open === last.current) return;
		last.current = open;
		const element = panel.current;
		if (!element) return;
		const full = element.scrollHeight;
		const least = Math.min(peek, full);
		const to = open ? full : least;
		const target: Unfolding = spring.current ?? {
			shown: open ? least : full,
			paint: () => {},
		};
		spring.current = target;
		const from = target.shown;
		const article = element.closest("article");
		const row = line.current;
		const after = elementsAfter(row?.contains(element) ? row : element, article);
		const rows = [...element.querySelectorAll<HTMLElement>(`[${UNFOLD_ROW}]`)].map((row) => ({
			row,
			top: row.offsetTop,
			height: row.offsetHeight,
		}));
		fold.current?.end();
		fold.current = article ? around.current.motion?.fold(article, open) : undefined;
		target.paint = () => {
			const shown = Math.min(full, Math.max(least, target.shown));
			element.style.clipPath = `inset(-${BLEED}px -14px ${Math.max(-BLEED, full - shown - 4).toFixed(1)}px)`;
			for (const { row, top, height } of rows) {
				const part = (shown - top - 4) / Math.max(18, height);
				row.style.opacity = shown >= full ? "" : Math.min(1, Math.max(0, part)).toFixed(2);
			}
			const gap = shown - to;
			for (const item of after) {
				item.style.transform =
					Math.abs(gap) > 0.05 ? `translateY(${gap.toFixed(1)}px)` : "";
			}
			fold.current?.follow(from === to ? 0 : Math.abs(gap / (from - to)));
		};
		if (open && line.current) around.current.actions?.makeRoom(line.current, element);
		target.paint();
		const finish = () => {
			if (last.current !== open) return;
			springStop(target);
			springSet(target, "shown", to);
			target.paint();
			fold.current?.end();
			fold.current = undefined;
			spring.current = null;
			// 收起后留着裁剪，等内容拿掉；先清的话，晚一帧拿掉就会闪出来
			if (!open) {
				setPresent(false);
				return;
			}
			element.style.clipPath = "";
			for (const { row } of rows) row.style.opacity = "";
		};
		// 列表要等这一帧排好版才接手，和它同一帧起步
		const frame = requestAnimationFrame(() =>
			springTo(target, "shown", to, { ...UNFOLD, onDone: finish }),
		);
		return () => cancelAnimationFrame(frame);
	}, [open, panel, line, peek]);

	// 还露着一截的内容收好以后由外层裁，行宽再变时不会少露
	useLayoutEffect(() => {
		if (!present && panel.current) panel.current.style.clipPath = "";
	}, [present, panel]);

	useLayoutEffect(
		() => () => {
			if (spring.current) springStop(spring.current);
			fold.current?.end();
		},
		[],
	);

	return present;
}
