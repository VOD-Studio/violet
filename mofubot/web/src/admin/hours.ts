import type { ChatSettings } from "./api.ts";

/** 一小时说多少的四档，factor 与积极程度相乘 */
export const HOUR_LEVELS = [
	{ label: "不插话", factor: 0 },
	{ label: "少说点", factor: 0.5 },
	{ label: "照常", factor: 1 },
	{ label: "多说点", factor: 2 },
] as const;

const at = (hour: number) => `${String(hour % 24).padStart(2, "0")}:00`;

/** 每个小时的倍数，取整点时的值。和服务端一样，时段有重叠时用排在前面的 */
export const hoursFrom = (periods: ChatSettings["periods"]) =>
	Array.from({ length: 24 }, (_, hour) => {
		const now = at(hour);
		const hit = (periods ?? []).find(({ from, to }) => (from <= to ? now >= from && now < to : now >= from || now < to));
		return hit?.factor ?? 1;
	});

/** 把 24 个小时合并成时段，倍数为 1 的不用写 */
export function periodsFrom(hours: number[]): ChatSettings["periods"] {
	const out: ChatSettings["periods"] = [];
	for (let start = 0; start < hours.length; ) {
		let end = start + 1;
		// 服务端把起止相同的时段当作空的，因此全天一样时也要在中午断开
		while (end < 24 && hours[end] === hours[start] && !(start === 0 && end === 12)) end++;
		if (hours[start] !== 1) out.push({ from: at(start), to: at(end), factor: hours[start] as number });
		start = end;
	}
	return out;
}

/** 倍数最接近哪一档 */
export const levelOf = (factor: number) =>
	HOUR_LEVELS.reduce(
		(best, level, i) => (Math.abs(level.factor - factor) < Math.abs((HOUR_LEVELS[best]?.factor ?? 0) - factor) ? i : best),
		0,
	);
