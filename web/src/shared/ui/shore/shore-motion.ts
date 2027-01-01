import { springSet, springStop, springTo } from "@shared/lib/spring";
import { type Inlet, narrowShorePath, type ShoreSize, shorePath } from "./shore-line";

/** 漂来的封面停下时，左边离文字的右边缘多远。 */
const DRIFT_INSET = 2;
const DRIFT_FROM = 80;

interface Water extends Inlet {
	row: HTMLElement;
	leaving: boolean;
	paint: () => void;
}

export interface ShoreElements {
	host: HTMLElement;
	path: SVGPathElement;
	/** 从水里漂过来的封面。 */
	drift: HTMLElement;
}

const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** 岸线的动效：指到哪一行，水就漫进那一行，封面从水里漂过来。 */
export function createShoreMotion({ host, path, drift }: ShoreElements, isNarrow: () => boolean) {
	const waters = new Map<HTMLElement, Water>();
	let size: ShoreSize = { width: 0, height: 0, left: 0 };
	let current: HTMLElement | null = null;
	let queued = false;
	let disposed = false;
	const float = { y: 0, shown: 0, paint: () => request() };

	const paint = () => {
		if (disposed || size.width === 0) return;
		if (isNarrow()) {
			path.setAttribute("d", narrowShorePath(size));
			drift.style.opacity = "0";
			return;
		}
		path.setAttribute("d", shorePath(size, [...waters.values()]));
		const away = 1 - float.shown;
		drift.style.opacity = ease(clamp(float.shown * 1.25)).toFixed(2);
		const x = size.width - DRIFT_INSET + away * DRIFT_FROM;
		const y = float.y + 2 + (current ? 0 : 10 * away);
		drift.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(away * 7 - 2).toFixed(1)}deg)`;
	};
	// 几行的水同时在动，一帧只画一次
	const request = () => {
		if (queued) return;
		queued = true;
		queueMicrotask(() => {
			queued = false;
			paint();
		});
	};

	const measure = () => {
		const bounds = host.getBoundingClientRect();
		size = {
			width: host.offsetWidth,
			height: host.offsetHeight,
			left: Math.max(0, bounds.left),
		};
		const rows = [...host.querySelectorAll<HTMLElement>("[data-shore-row]")];
		for (const [row, water] of waters) {
			if (rows.includes(row)) continue;
			springStop(water);
			waters.delete(row);
			if (current === row) current = null;
		}
		for (const row of rows) {
			const rect = row.getBoundingClientRect();
			const half = rect.height / 2;
			const y = rect.top - bounds.top + half;
			const water = waters.get(row);
			if (water) Object.assign(water, { y, half });
			else {
				waters.set(row, {
					row,
					y,
					half,
					depth: 0,
					slosh: 0,
					leaving: false,
					paint: request,
				});
			}
		}
		paint();
	};

	const flood = (row: HTMLElement | null) => {
		if (isNarrow() || row === current) return;
		current = row;
		for (const water of waters.values()) {
			if (water.row === row) {
				water.leaving = false;
				springTo(water, "depth", 1, { stiffness: 150, damping: 21 });
				continue;
			}
			if (water.depth > 0.001 && !water.leaving) {
				water.leaving = true;
				springTo(water, "slosh", 0, {
					stiffness: 46,
					damping: 4.4,
					velocity: 5.5 * clamp(water.depth * 2.5),
				});
				springTo(water, "depth", 0, { stiffness: 96, damping: 14.5 });
			}
		}
		const target = row && waters.get(row);
		// 没有封面的行只漫水，不漂东西过来
		if (!target || row.dataset.shoreCover === undefined) {
			springTo(float, "shown", 0, { stiffness: 90, damping: 17 });
			return;
		}
		const y = target.y - drift.offsetHeight / 2;
		if (float.shown < 0.06) springSet(float, "y", y);
		else springSet(float, "shown", Math.min(float.shown, 0.55));
		springTo(float, "y", y, { stiffness: 210, damping: 25 });
		springTo(float, "shown", 1, { stiffness: 150, damping: 18, delay: 40 });
	};

	return {
		measure,
		flood,
		dispose() {
			disposed = true;
			springStop(float);
			for (const water of waters.values()) springStop(water);
		},
	};
}

export type ShoreMotion = ReturnType<typeof createShoreMotion>;
