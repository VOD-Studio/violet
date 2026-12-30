"use client";

import { animate, motion, useMotionTemplate, useMotionValue } from "motion/react";
import { type KeyboardEvent, type MouseEvent, useLayoutEffect, useRef } from "react";
import { reducedMotion } from "../../lib/reduced-motion";
import type { EmojiPickerGroup } from "./types";

const LEAD = { type: "spring", stiffness: 520, damping: 38 } as const;
const TRAIL = { type: "spring", stiffness: 230, damping: 25 } as const;
const STRIP = { type: "spring", stiffness: 200, damping: 28 } as const;

interface EmojiTabsProps {
	groups: readonly EmojiPickerGroup[];
	/** 正在看的那一组。 */
	current: string;
	onJump: (id: string) => void;
	/** 标签控制的长列表。 */
	listId: string;
	hidden: boolean;
}

/** 各组的封面排成一行，水滴停在正在看的那组，那组自动滚到中间。 */
export function EmojiTabs({ groups, current, onJump, listId, hidden }: EmojiTabsProps) {
	const strip = useRef<HTMLDivElement>(null);
	const tabs = useRef(new Map<string, HTMLButtonElement>());
	const placed = useRef(false);
	const left = useMotionValue(0);
	const right = useMotionValue(0);
	const clip = useMotionTemplate`inset(2px calc(100% - ${right}px) 2px ${left}px round 20px)`;

	useLayoutEffect(() => {
		const tab = tabs.current.get(current);
		const bar = strip.current;
		if (!tab || !bar || hidden) return;
		const from = tab.offsetLeft;
		const to = from + tab.offsetWidth;
		const middle = Math.max(0, from - bar.clientWidth / 2 + tab.offsetWidth / 2);
		if (!placed.current || reducedMotion(bar)) {
			placed.current = true;
			left.jump(from);
			right.jump(to);
			bar.scrollLeft = middle;
			return;
		}
		// 先到的一头快，后面的一头慢慢跟上
		const forward = from > left.get();
		animate(left, from, forward ? TRAIL : LEAD);
		animate(right, to, forward ? LEAD : TRAIL);
		const scroll = animate(bar.scrollLeft, middle, {
			...STRIP,
			onUpdate: (value) => {
				bar.scrollLeft = value;
			},
		});
		return () => scroll.stop();
	}, [current, hidden, left, right]);

	const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		const index = groups.findIndex((group) => group.id === current);
		const moves: Record<string, number> = {
			ArrowRight: (index + 1) % groups.length,
			ArrowLeft: (index - 1 + groups.length) % groups.length,
			Home: 0,
			End: groups.length - 1,
		};
		if (!Object.hasOwn(moves, event.key)) return;
		event.preventDefault();
		const group = groups[moves[event.key]];
		onJump(group.id);
		tabs.current.get(group.id)?.focus({ preventScroll: true });
	};

	return (
		<div ref={strip} className="v-emoji-picker__strip" hidden={hidden}>
			<div
				role="tablist"
				aria-label="表情分组"
				className="v-emoji-picker__tabs"
				onKeyDown={handleKeyDown}
			>
				<motion.span
					aria-hidden="true"
					className="v-emoji-picker__drop"
					style={{ clipPath: clip }}
				/>
				{groups.map((group) => (
					<button
						key={group.id}
						ref={(element) => {
							if (element) tabs.current.set(group.id, element);
							else tabs.current.delete(group.id);
						}}
						type="button"
						role="tab"
						aria-controls={listId}
						aria-selected={group.id === current}
						aria-label={group.label}
						title={group.label}
						tabIndex={group.id === current ? 0 : -1}
						className="v-emoji-picker__tab"
						onMouseDown={keepFocus}
						onClick={() => onJump(group.id)}
					>
						<EmojiGroupIcon group={group} />
					</button>
				))}
			</div>
		</div>
	);
}

export function EmojiGroupIcon({ group }: { group: EmojiPickerGroup }) {
	return (
		<span className="v-emoji-picker__cover" aria-hidden="true">
			{group.icon ?? group.sections.find((section) => section.items.length)?.items[0].content}
		</span>
	);
}

/** 指针按下时不抢走编辑器的焦点。 */
export function keepFocus(event: MouseEvent) {
	event.preventDefault();
}
