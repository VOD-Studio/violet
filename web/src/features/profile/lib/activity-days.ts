import { formatDate, SITE_TIME_ZONE } from "@shared/lib/date";
import type { PublicActivity } from "../model/public-profile";

export interface ActivityDay {
	/** 站点所在时区的日期。 */
	day: string;
	items: PublicActivity[];
}

/** 相邻的同一天收在一起，顺序照服务端给的。 */
export function groupByDay(items: readonly PublicActivity[]): ActivityDay[] {
	const days: ActivityDay[] = [];
	for (const item of items) {
		const day = formatDate(item.created_at, "iso-date", "", SITE_TIME_ZONE);
		const last = days.at(-1);
		if (last?.day === day) last.items.push(item);
		else days.push({ day, items: [item] });
	}
	return days;
}

/** 「今天」「昨天」「12 月 23 日」，往年带上年份。 */
export function dayLabel(day: string, now: Date = new Date()): string {
	const today = formatDate(now, "iso-date", "", SITE_TIME_ZONE);
	if (day === today) return "今天";
	const before = new Date(`${today}T00:00:00Z`);
	before.setUTCDate(before.getUTCDate() - 1);
	if (day === before.toISOString().slice(0, 10)) return "昨天";
	const [year, month, date] = day.split("-").map(Number);
	const short = `${month} 月 ${date} 日`;
	return day.slice(0, 4) === today.slice(0, 4) ? short : `${year} 年 ${short}`;
}
