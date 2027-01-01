import type { Drop } from "@shared/lib/water/water-path";
import type { ArchiveMonthCount } from "../model/types";

/** 水珠串的中线离左边多远，左右再摆开一点。 */
const AXIS = 60;
const SWAY = 13;
/** 同一年挨着，换一年隔开。 */
const MONTH_GAP = 7;
const YEAR_GAP = 34;
/** 第一颗满上时会胀大一圈，上面留出来。 */
const HEAD = 6;
const TAIL = 60;

/** 代表一个月的水珠，写得多的那个月大一点。 */
export interface Buoy extends Drop, ArchiveMonthCount {
	/** 和下一颗同一年，中间有水颈连着。 */
	linked: boolean;
}

/** 从上到下排好一串水珠，坐标单位像素。 */
export function layoutBuoys(months: readonly ArchiveMonthCount[]): {
	buoys: Buoy[];
	height: number;
} {
	const buoys: Buoy[] = [];
	for (const [index, month] of months.entries()) {
		const radius = 17 + Math.sqrt(month.count) * 6.6;
		const last = buoys.at(-1);
		const gap = last && (last.year === month.year ? MONTH_GAP : YEAR_GAP);
		buoys.push({
			...month,
			radius,
			x: AXIS + SWAY * Math.sin(index * 1.9 + 0.6),
			y: last ? last.y + last.radius + (gap ?? 0) + radius : HEAD + radius,
			linked: months[index + 1]?.year === month.year,
		});
	}
	const end = buoys.at(-1);
	return { buoys, height: end ? end.y + TAIL : 0 };
}
