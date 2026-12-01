import { useEffect, useRef, useState } from "react";

/**
 * 首次从初始值计数；目标在动画中改变时，从屏幕上当前的数值继续。
 *
 * @param target 目标值
 * @param duration 动画时长（ms），默认 800
 * @param decimals 保留小数位，默认 0
 * @param initial 初始起始值，默认 0
 */
export function useCountUp(target: number, duration = 800, decimals = 0, initial = 0): number {
	const [display, setDisplay] = useState(initial);
	const fromRef = useRef(initial);
	const factor = 10 ** decimals;

	useEffect(() => {
		const reduced =
			window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ||
			document.documentElement.dataset.motion === "reduce";
		if (reduced || duration <= 0) {
			setDisplay(target);
			fromRef.current = target;
			return;
		}

		const from = fromRef.current;
		const diff = target - from;
		if (diff === 0) {
			setDisplay(target);
			return;
		}

		const start = performance.now();
		let frame: number;

		const tick = (now: number) => {
			const elapsed = now - start;
			const progress = Math.min(elapsed / duration, 1);
			// ease-out cubic
			const eased = 1 - (1 - progress) ** 3;
			const current = from + diff * eased;
			fromRef.current = Math.round(current * factor) / factor;
			setDisplay(fromRef.current);
			if (progress < 1) {
				frame = requestAnimationFrame(tick);
			}
		};

		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	}, [target, duration, factor]);

	return display;
}
