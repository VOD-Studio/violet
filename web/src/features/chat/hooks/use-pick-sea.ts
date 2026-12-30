import { springSet, springStop, springTo } from "@shared/lib/spring";
import { type PointerEvent, useCallback, useLayoutEffect, useRef, useState } from "react";

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const SWAP = { stiffness: 170, damping: 24 };
/** 移动超过这么多像素才算拖。 */
const DRAG_FROM = 5;

/** 水面上的一样东西：平时的位置由整排决定，浮起和沉下由自己的弹簧决定。 */
interface Floater {
	node: HTMLElement;
	x: number;
	scale: number;
	shown: number;
	/** 比原位低多少像素。 */
	sunk: number;
	tilt: number;
	alpha: number;
	paint: () => void;
}

export interface PickSeaOptions {
	/** 每样东西的稳定标识。 */
	ids: readonly string[];
	/** 第一次出现时一样一样浮上来。 */
	rise: boolean;
}

/**
 * 推荐的东西漂在水面上，中间那样最大。位置和下面的说明由同一个数带着走，
 * 手拖到一半，字也正好换到一半。
 */
export function usePickSea({ ids, rise }: PickSeaOptions) {
	const seaRef = useRef<HTMLDivElement>(null);
	const textRef = useRef<HTMLDivElement>(null);
	const [index, setIndex] = useState(0);
	const floaters = useRef(new Map<string, Floater>());
	const riseRef = useRef(rise);
	const drag = useRef<{
		x: number;
		from: number;
		moved: number;
		trail: [number, number][];
	} | null>(null);
	const dragged = useRef(false);
	const row = useRef({ at: 0, step: 112, paint: () => {} });
	const last = ids.length - 1;
	const current = Math.min(index, Math.max(0, last));
	const signature = ids.join("\n");

	useLayoutEffect(() => {
		const sea = seaRef.current;
		if (!sea) return;
		const nodes = signature
			.split("\n")
			.flatMap((id) => sea.querySelector<HTMLElement>(`[data-pick="${id}"]`) ?? []);
		const texts = [...(textRef.current?.children ?? [])] as HTMLElement[];
		const shown = new Map<string, Floater>();
		for (const node of nodes) {
			const id = node.dataset.pick ?? "";
			const known = floaters.current.get(id);
			if (known?.node === node) {
				shown.set(id, known);
				continue;
			}
			const item: Floater = {
				node,
				x: 0,
				scale: 1,
				shown: 1,
				sunk: 0,
				tilt: 0,
				alpha: 1,
				paint() {
					node.style.transform = `translate(${item.x.toFixed(1)}px,${item.sunk.toFixed(1)}px) rotate(${item.tilt.toFixed(1)}deg) scale(${item.scale.toFixed(3)})`;
					node.style.opacity = clamp(item.shown * item.alpha).toFixed(2);
				},
			};
			shown.set(id, item);
			if (riseRef.current) {
				const delay = shown.size * 130;
				Object.assign(item, { sunk: 114, alpha: 0, tilt: 10 });
				springTo(item, "sunk", 0, { stiffness: 130, damping: 13, delay });
				springTo(item, "alpha", 1, { stiffness: 200, damping: 28, delay });
				springTo(item, "tilt", 0, { stiffness: 70, damping: 6, delay });
			}
		}
		for (const [id, item] of floaters.current) if (!shown.has(id)) springStop(item);
		floaters.current = shown;
		riseRef.current = false;
		const items = [...shown.values()];
		const layout = () => {
			const width = sea.clientWidth;
			const target = row.current;
			target.step = width < 330 ? 92 : 112;
			target.paint = () => {
				for (const [position, item] of items.entries()) {
					const offset = position - target.at;
					const away = Math.min(1, Math.abs(offset));
					item.x = width / 2 + offset * target.step - item.node.offsetWidth / 2;
					item.scale = 1 - away * 0.3;
					item.shown = clamp(2.8 - Math.abs(offset)) * (1 - away * 0.28);
					item.node.style.zIndex = String(9 - Math.round(Math.abs(offset)));
					item.paint();
				}
				for (const [position, text] of texts.entries()) {
					const offset = position - target.at;
					const alpha = clamp(1 - Math.abs(offset) * 1.9);
					text.style.opacity = alpha.toFixed(2);
					text.style.transform = `translateX(${(offset * 40).toFixed(1)}px)`;
					text.style.visibility = alpha < 0.02 ? "hidden" : "";
				}
			};
			target.paint();
		};
		layout();
		// 收走一样以后，剩下的滑过来补上
		if (row.current.at > items.length - 1) springTo(row.current, "at", items.length - 1, SWAP);
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(layout);
		observer.observe(sea);
		return () => observer.disconnect();
	}, [signature]);

	useLayoutEffect(
		() => () => {
			springStop(row.current);
			for (const item of floaters.current.values()) springStop(item);
		},
		[],
	);

	const show = useCallback(
		(next: number, velocity?: number) => {
			const to = clamp(next, 0, Math.max(0, last));
			setIndex(to);
			springTo(row.current, "at", to, { ...SWAP, velocity });
		},
		[last],
	);

	/** 让一样东西沉下去，沉完再继续。 */
	const sink = (id: string, delay = 0) =>
		new Promise<void>((done) => {
			const item = floaters.current.get(id);
			if (!item) return done();
			springTo(item, "sunk", 110, { stiffness: 120, damping: 16, delay });
			springTo(item, "tilt", 16, { stiffness: 90, damping: 12, delay });
			springTo(item, "alpha", 0, { stiffness: 120, damping: 22, delay: delay + 90 });
			window.setTimeout(done, delay + 260);
		});

	const release = (event: PointerEvent) => {
		const held = drag.current;
		drag.current = null;
		if (!held) return;
		if (held.moved < DRAG_FROM) {
			// 按下时停住了，没拖就接着滑到位
			show(current);
			return;
		}
		dragged.current = true;
		const first = held.trail[0];
		const end = held.trail[held.trail.length - 1];
		const { step, at } = row.current;
		const speed =
			event.timeStamp - end[0] > 90
				? 0
				: ((first[1] - end[1]) / Math.max(8, end[0] - first[0])) * (1000 / step);
		show(Math.round(at + clamp(speed * 0.16, -0.7, 0.7)), speed);
	};
	const pointer = {
		onPointerDown(event: PointerEvent<HTMLElement>) {
			// 不触发整条消息的滑动和长按
			event.stopPropagation();
			dragged.current = false;
			if (event.button !== 0) return;
			springStop(row.current);
			drag.current = {
				x: event.clientX,
				from: row.current.at,
				moved: 0,
				trail: [[event.timeStamp, event.clientX]],
			};
		},
		onPointerMove(event: PointerEvent<HTMLElement>) {
			const held = drag.current;
			if (!held) return;
			const distance = event.clientX - held.x;
			held.moved = Math.max(held.moved, Math.abs(distance));
			held.trail = [...held.trail.slice(-5), [event.timeStamp, event.clientX]];
			if (held.moved < DRAG_FROM) return;
			event.currentTarget.setPointerCapture?.(event.pointerId);
			let at = held.from - distance / row.current.step;
			if (at < 0) at *= 0.35;
			else if (at > last) at = last + (at - last) * 0.35;
			springSet(row.current, "at", at);
			row.current.paint();
		},
		onPointerUp: release,
		onPointerCancel: release,
	};
	/** 点一样东西换到它；刚拖完的那一下不算点。 */
	const choose = (position: number) => {
		if (!dragged.current) show(position);
		dragged.current = false;
	};
	return { seaRef, textRef, index: current, show, choose, sink, pointer };
}
