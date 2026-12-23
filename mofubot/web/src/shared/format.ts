/** 界面的语言，后台会在启动时改成选用的语言 */
export let locale = "zh-CN";
let day: Intl.DateTimeFormat;
let clock: Intl.DateTimeFormat;
let count: Intl.NumberFormat;
let rough: Intl.NumberFormat;
let short: Intl.NumberFormat;

export function setLocale(code: string) {
	locale = code;
	day = new Intl.DateTimeFormat(code, { month: "long", day: "numeric" });
	clock = new Intl.DateTimeFormat(code, { hour: "2-digit", minute: "2-digit", hour12: false });
	count = new Intl.NumberFormat(code);
	rough = new Intl.NumberFormat(code, { notation: "compact", maximumFractionDigits: 1 });
	short = new Intl.NumberFormat(code, { notation: "compact", maximumFractionDigits: 3 });
}
setLocale(locale);

export const number = (value: number) => count.format(value);
/** 很大的数只写到万或亿 */
export const about = (value: number) => rough.format(value);
/** 整千的数写成万，不丢掉零头 */
export const brief = (value: number) => short.format(value);
export const date = (value: string | number | Date) => day.format(new Date(value));
export const seconds = (ms: number) => (ms < 50 ? "不到 0.1 秒" : `${(ms / 1000).toFixed(1)} 秒`);
/** 费用，单位是元。很小的数保留更多小数位，不显示成 0 */
export const yuan = (value: number) => `¥${value >= 0.01 || value === 0 ? value.toFixed(2) : value.toPrecision(1)}`;

/** 列表里的时间：今天只写几点，更早的写日期 */
export function when(value: string) {
	const at = new Date(value);
	return at.toDateString() === new Date().toDateString() ? clock.format(at) : day.format(at);
}
/** 详情里的时间，日期和几点都写 */
export const moment = (value: string) => `${day.format(new Date(value))} ${clock.format(new Date(value))}`;

export function size(bytes: number) {
	const units = ["B", "KB", "MB", "GB", "TB"];
	const at = bytes > 0 ? Math.min(units.length - 1, Math.floor(Math.log2(bytes) / 10)) : 0;
	return `${(bytes / 1024 ** at).toFixed(at > 1 ? 1 : 0)} ${units[at]}`;
}

/** 经过了多久，只写最大的两级 */
export function elapsed(ms: number) {
	const minutes = Math.floor(ms / 60_000);
	const parts = [
		[Math.floor(minutes / 1440), "天"],
		[Math.floor(minutes / 60) % 24, "小时"],
		[minutes % 60, "分"],
	] as const;
	const from = parts.findIndex(([value]) => value > 0);
	if (from < 0) return "刚刚启动";
	return parts
		.slice(from, from + 2)
		.map(([value, unit]) => `${value} ${unit}`)
		.join(" ");
}
