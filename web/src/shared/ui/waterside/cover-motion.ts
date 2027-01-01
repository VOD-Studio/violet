import { type SpringOptions, springSet, springStop, springTo } from "@shared/lib/spring";

const SWAP: SpringOptions = { stiffness: 210, damping: 25 };
const RISE: SpringOptions = { stiffness: 74, damping: 13 };
/** 封面探出水面后过这么久，水波从它脚下荡开，毫秒。 */
const SPLASH_AFTER = 60;
/** 滚到一排时，第一张隔多久、后面每张再隔多久升起来，毫秒。 */
const REACHED = { first: 60, next: 110 };

/** 一张封面眼下的样子，坐标相对它所在的那一排，底边是水线。 */
export interface CoverPose {
	x: number;
	width: number;
	height: number;
	/** 还在水里的那一截。 */
	sunk: number;
}

interface Cover extends CoverPose {
	element: HTMLElement;
	/** 停下来时的位置，由样式给出。 */
	rest: Pick<CoverPose, "x" | "width" | "height">;
	paint: () => void;
}

/** 元素相对这一排的横向位置，不受位移动画影响。 */
function offsetWithin(element: HTMLElement, row: HTMLElement) {
	let x = 0;
	for (
		let node: Element | null = element;
		node instanceof HTMLElement && node !== row;
		node = node.offsetParent
	) {
		x += node.offsetLeft;
	}
	return x;
}

const round = (value: number) => Math.round(value * 100) / 100;

export interface CoverMotionOptions {
	/** 任何一张动了就调用，倒影要跟着重画。 */
	onMove: () => void;
	/** 在这一排的 `x` 处、水线上落一滴水。 */
	splash: (x: number, strength: number) => void;
	/** 一个容器里有好几排时，挑出属于这一排的。默认全要。 */
	owns?: (key: string) => boolean;
	/** 先整张沉在水里，调用 `rise` 才升起来。用于还没滚到的那些排。 */
	sunken?: boolean;
}

/**
 * 封面换位的动效。位置和大小都由样式按 `data-slot` 决定，这里只在换位时把旧位置接到新位置，
 * 停下后清掉行内样式，因此窗口变化时不需要重算。
 */
export function createCoverMotion(
	row: HTMLElement,
	{ onMove, splash, owns = () => true, sunken = false }: CoverMotionOptions,
) {
	const covers = new Map<string, Cover>();
	const timers = new Set<number>();
	let waiting = sunken;

	const later = (delay: number, run: () => void) => {
		const timer = window.setTimeout(() => {
			timers.delete(timer);
			run();
		}, delay);
		timers.add(timer);
	};

	const measure = (element: HTMLElement) => {
		element.style.cssText = "";
		return {
			x: offsetWithin(element, row),
			width: element.offsetWidth,
			height: element.offsetHeight,
		};
	};

	const create = (element: HTMLElement): Cover => {
		const rest = measure(element);
		const cover: Cover = {
			element,
			rest,
			...rest,
			sunk: 0,
			paint() {
				const { x, width, height } = cover;
				const sunk = Math.min(height, Math.max(0, cover.sunk));
				const placed =
					x === cover.rest.x &&
					width === cover.rest.width &&
					height === cover.rest.height;
				const sink = `--sunk:${round(sunk)}px;transform:`;
				// 只是浮沉时不碰位置，排在文档流里的封面也能用
				if (!placed) {
					element.style.cssText = `left:0;width:${round(width)}px;height:${round(height)}px;${sink}translate(${round(x)}px,${round(sunk)}px)`;
				} else {
					element.style.cssText = sunk === 0 ? "" : `${sink}translateY(${round(sunk)}px)`;
				}
				onMove();
			},
		};
		return cover;
	};

	/** 封面在脚本就绪前已经用样式动画升起，从它眼下的位置接过来。 */
	const adoptRise = (cover: Cover, slot: number) => {
		const picture = cover.element.firstElementChild;
		const animation = picture?.getAnimations?.()[0];
		if (!picture || !animation || animation.playState !== "running") return;
		const { y } = new DOMPoint().matrixTransform(
			new DOMMatrix(getComputedStyle(picture).transform),
		);
		const delay = Math.max(
			0,
			Number(animation.effect?.getTiming().delay ?? 0) - Number(animation.currentTime ?? 0),
		);
		cover.sunk = y;
		cover.paint();
		springTo(cover, "sunk", 0, { ...RISE, delay });
		if (cover.x < row.clientWidth && y > cover.height / 2) {
			later(delay + SPLASH_AFTER, () => splash(cover.x + cover.width / 2, slot ? 4 : 8));
		}
	};

	/** 按现在的 `data-slot` 排好；换了位置的从原处弹过去。 */
	const sync = () => {
		const elements = [...row.querySelectorAll<HTMLElement>("[data-cover]")];
		const seen = new Set<string>();
		for (const element of elements) {
			const key = element.dataset.cover ?? "";
			if (!owns(key)) continue;
			seen.add(key);
			const cover = covers.get(key);
			if (cover?.element !== element) {
				const created = create(element);
				covers.set(key, created);
				if (waiting) {
					created.sunk = created.height;
					created.paint();
				} else {
					adoptRise(created, Number(element.dataset.slot));
				}
				continue;
			}
			cover.rest = measure(element);
			for (const side of ["x", "width", "height"] as const) {
				if (cover[side] !== cover.rest[side]) springTo(cover, side, cover.rest[side], SWAP);
			}
			cover.paint();
		}
		for (const [key, cover] of covers) {
			if (seen.has(key)) continue;
			springStop(cover);
			covers.delete(key);
		}
		row.toggleAttribute("data-ready", true);
	};

	/** 窗口变了，直接就位。 */
	const resize = () => {
		for (const cover of covers.values()) {
			cover.rest = measure(cover.element);
			for (const side of ["x", "width", "height"] as const) {
				springSet(cover, side, cover.rest[side]);
			}
			if (waiting) cover.sunk = cover.height;
			cover.paint();
		}
	};

	/** 沉着的一张张升起来，水波从脚下荡开。 */
	const rise = () => {
		if (!waiting) return;
		waiting = false;
		for (const [index, cover] of [...covers.values()].entries()) {
			const delay = REACHED.first + index * REACHED.next;
			springTo(cover, "sunk", 0, { ...RISE, delay });
			later(delay + SPLASH_AFTER, () =>
				splash(cover.rest.x + cover.rest.width / 2, index ? 4 : 8),
			);
		}
	};

	return {
		sync,
		rise,
		resize,
		/** 换位快到时，水波从大封面脚下荡开。 */
		splashFront(delay: number) {
			later(delay, () => {
				const front = [...covers.values()].find(
					({ element }) => element.dataset.slot === "0",
				);
				if (front) splash(front.rest.x + front.rest.width / 2, 9);
			});
		},
		pose: (key: string): CoverPose | undefined => covers.get(key),
		dispose() {
			for (const timer of timers) window.clearTimeout(timer);
			for (const cover of covers.values()) springStop(cover);
			covers.clear();
		},
	};
}

export type CoverMotion = ReturnType<typeof createCoverMotion>;
