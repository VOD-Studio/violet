import { formatDate, SITE_TIME_ZONE } from "@shared/lib/date";

/** 发布日期，不是今年的带上年份。 */
export function releaseDate(publishedAt: string, now = Date.now()) {
	const year = (value: string | number) => formatDate(value, "year", "", SITE_TIME_ZONE);
	const style = year(publishedAt) === year(now) ? "long-month-day" : "long-date";
	return formatDate(publishedAt, style, "", SITE_TIME_ZONE);
}
