import { springStop, springTo } from "@shared/lib/spring";
import { useWaterStage } from "@shared/ui/water-stage";
import { type RefObject, useEffect, useRef } from "react";

const SPREAD = { stiffness: 190, damping: 15 };
const GATHER = { stiffness: 120, damping: 17 };
const RIPPLE = 4;

/** 从上到下三张，收着和散开时的位移（百分比）、角度和大小。 */
const POSES = [
	{ x: [0, 0], y: [0, -4], turn: [-0.6, 0], scale: [1, 1] },
	{ x: [3.5, 13], y: [1.5, 1], turn: [4, 8], scale: [0.95, 0.96] },
	{ x: [-3, -11], y: [2, 3], turn: [-3.2, -9], scale: [0.94, 0.95] },
] as const;

const mix = ([from, to]: readonly [number, number], amount: number) => from + (to - from) * amount;

/**
 * 第几张照片散开到 `spread`（0 收着，1 散开，弹簧会冲过头）时的 `transform`。
 *
 * @param side - 1 或 -1，往哪边歪；相邻两本错开
 */
export function photoPose(layer: number, spread: number, side: number) {
	const { x, y, turn, scale } = POSES[layer] ?? POSES[0];
	return `translate(${(side * mix(x, spread)).toFixed(2)}%, ${mix(y, spread).toFixed(2)}%) rotate(${(side * mix(turn, spread)).toFixed(2)}deg) scale(${mix(scale, spread).toFixed(3)})`;
}

/**
 * 指到或聚焦时一叠照片散开，并在水面落一滴。
 *
 * 听的是外面那层链接，没有链接（后台预览）时听这叠照片自己。
 *
 * @returns 放在照片的容器上，它的子元素从上到下依次是每张照片
 */
export function useFan(side: number): RefObject<HTMLDivElement | null> {
	const stackRef = useRef<HTMLDivElement>(null);
	const stage = useWaterStage();
	const stageRef = useRef(stage);
	stageRef.current = stage;

	useEffect(() => {
		const stack = stackRef.current;
		if (!stack) return;
		const host = stack.closest<HTMLElement>("a") ?? stack;
		const fan = {
			spread: 0,
			paint() {
				for (const [layer, photo] of Array.from(stack.children).entries()) {
					(photo as HTMLElement).style.transform = photoPose(layer, fan.spread, side);
				}
			},
		};
		const open = () => springTo(fan, "spread", 1, SPREAD);
		const close = () => springTo(fan, "spread", 0, GATHER);
		const onEnter = (event: PointerEvent) => {
			if (event.pointerType === "touch") return;
			open();
			const box = stack.getBoundingClientRect();
			stageRef.current?.drop(box.left + box.width / 2, box.bottom, RIPPLE);
		};
		const onFocus = () => host.matches(":focus-visible") && open();
		host.addEventListener("pointerenter", onEnter);
		host.addEventListener("pointerleave", close);
		host.addEventListener("focus", onFocus);
		host.addEventListener("blur", close);
		return () => {
			host.removeEventListener("pointerenter", onEnter);
			host.removeEventListener("pointerleave", close);
			host.removeEventListener("focus", onFocus);
			host.removeEventListener("blur", close);
			springStop(fan);
		};
	}, [side]);

	return stackRef;
}
