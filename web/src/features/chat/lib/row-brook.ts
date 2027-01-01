import { clamp, type Streak, taper } from "@shared/lib/water-line";
import type { BrookKind } from "./bot-process";

/** 各种动法缩到一行字那么长：水面在 `x` 处比静水低多少。 */
const HEIGHT: Record<BrookKind, (x: number, time: number, width: number) => number> = {
	think: (x, time) =>
		1.5 * Math.sin(x * 0.05 - time * 1.25) + 0.6 * Math.sin(x * 0.021 + time * 0.7),
	find: (x, time, width) => {
		const far = x - sweep(time, width);
		return (
			-2 * Math.exp(-((far / 9) ** 2)) + Math.sin(far * 0.3) * Math.exp(-Math.abs(far) / 22)
		);
	},
	read: (x, time, width) => {
		const far = x - stop(time, width);
		const rest = time % 0.5;
		return (
			1.3 *
			Math.cos(far * 0.45 - rest * 16) *
			Math.exp(-Math.abs(far) / 11) *
			Math.exp(-rest * 4)
		);
	},
	work: (x, time) => {
		const part = (time / 0.85) % 1;
		const far = x - part * 110;
		return 2.4 * Math.sin(far * 0.34) * Math.exp(-((far / 12) ** 2)) * (1 - part);
	},
	write: (x, time) => 1.2 * Math.sin(x * 0.11 + time * 6.4),
	wait: () => 0,
};

/** 水面上亮着的一段在哪里、多长；等人点头时没有光。 */
const LIT: Record<
	BrookKind,
	(time: number, width: number) => readonly [at: number, length: number]
> = {
	think: (time, width) => [width * (0.5 + 0.3 * Math.sin(time * 0.5)), 50],
	find: (time, width) => [sweep(time, width), 34],
	read: (time, width) => [stop(time, width), 26],
	work: (time, width) => [width * ((time / 1.7) % 1), 30],
	write: (time, width) => [width * (1 - ((time / 1.5) % 1)), 60],
	wait: () => [0, 0],
};

/** 来回扫着找。 */
const sweep = (time: number, width: number) =>
	width * (0.5 - 0.5 * Math.cos(((time / 3.3) % 1) * 2 * Math.PI));
/** 一处一处地停下来看。 */
const stop = (time: number, width: number) => (width * ((Math.floor(time / 0.5) % 5) + 0.5)) / 5;

/** 会话列表那一行底下的水：水面和光各一条路径。 */
export function rowBrookPaths(kind: BrookKind, time: number, width: number) {
	const surface: Streak = [];
	for (let x = 0; x <= width; x += 3) {
		const edge = clamp(Math.min(x / 16, (width - x) / 30));
		surface.push([
			x,
			7 + HEIGHT[kind](x, time, width) * edge,
			0.8 * clamp(Math.min(x / 14, (width - x) / 60)),
		]);
	}
	const [at, length] = LIT[kind](time, width);
	const lit = surface
		.filter(([x]) => Math.abs(x - at) < length / 2)
		.map(([x, y], index, all): Streak[number] => [
			x,
			y - 0.3,
			1.5 * Math.max(0, Math.sin((Math.PI * index) / Math.max(1, all.length - 1))) ** 0.8,
		]);
	return { surface: taper(surface), light: taper(lit) };
}
