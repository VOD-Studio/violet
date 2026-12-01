import type { OverviewDay } from "../model/overview";

export type DeltaDirection = "up" | "down" | "flat";

export interface Delta {
	direction: DeltaDirection;
	/** 相对变化百分比绝对值；基数为 0 时为 null（环比无意义） */
	percent: number | null;
}

/**
 * computeDelta - 计算环比。
 *
 * 基数（previous）为 0 时返回 null：首日浏览、上周无评论等场景显示「无对比」而非 +∞。
 *
 * @param current 本期值
 * @param previous 基期值
 * @returns 方向 + 百分比；基数为 0 或两期均为 0 时为 null
 */
export function computeDelta(current: number, previous: number): Delta | null {
	if (previous <= 0) return null;
	if (current === previous) return { direction: "flat", percent: 0 };
	const ratio = (current - previous) / previous;
	return {
		direction: ratio > 0 ? "up" : "down",
		percent: Math.round(Math.abs(ratio) * 1000) / 10,
	};
}

const numberFormat = new Intl.NumberFormat("zh-CN");
/** 各卡片使用同一千分位格式，不随浏览器语言变化。 */
export const formatOverviewNumber = (value: number) => numberFormat.format(value);

/** 前期为零时没有可解释的百分比，不把新站点显示为暴涨。 */
export function formatOverviewDelta(current: number, previous: number): string {
	const delta = computeDelta(current, previous);
	if (!delta) return "无对比";
	const sign = delta.direction === "up" ? "+" : delta.direction === "down" ? "−" : "";
	return `${sign}${delta.percent}%`;
}

/** 缺少任意一天的授权字段时，整段读数不可用，不把缺失相加为零。 */
export function sumOverviewDays(
	days: readonly OverviewDay[],
	field: "views" | "comments",
): number | undefined {
	let total = 0;
	for (const day of days) {
		const value = day[field];
		if (value === undefined) return undefined;
		total += value;
	}
	return total;
}
