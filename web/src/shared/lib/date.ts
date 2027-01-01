import {
	differenceInCalendarDays,
	differenceInMinutes,
	format,
	formatDistanceToNow,
	isValid,
	parseISO,
	toDate,
} from "date-fns";
import { zhCN } from "date-fns/locale";

import { SITE_TIME_ZONE } from "./site-time-zone";

export { SITE_TIME_ZONE };

type DateDisplayStyle =
	| "iso-date"
	| "dotted-date"
	| "slash-date"
	| "long-date"
	| "month-day"
	| "dotted-month-day"
	| "long-month-day"
	| "month"
	| "month-name"
	| "year"
	| "weekday-date"
	| "year-month";
type DateTimeDisplayStyle =
	| "minute"
	| "second"
	| "short-minute"
	| "short-second"
	| "long-minute"
	| "long";
type TimeDisplayPrecision = "minute" | "second";
type DateInput = Date | number | string | null | undefined;

const DATE_FORMATS: Record<DateDisplayStyle, string> = {
	"iso-date": "yyyy-MM-dd",
	"dotted-date": "yyyy.MM.dd",
	"slash-date": "yyyy/M/d",
	"long-date": "yyyy年M月d日",
	"month-day": "MM-dd",
	"dotted-month-day": "MM·dd",
	"long-month-day": "M月d日",
	"month-name": "MMMM",
	month: "M月",
	"weekday-date": "yyyy年MM月dd日 EEEE",
	year: "yyyy年",
	"year-month": "yyyy年M月",
};

const DATE_TIME_FORMATS: Record<DateTimeDisplayStyle, string> = {
	minute: "yyyy-MM-dd HH:mm",
	second: "yyyy-MM-dd HH:mm:ss",
	"short-minute": "MM-dd HH:mm",
	"short-second": "MM-dd HH:mm:ss",
	"long-minute": "PPPp",
	long: "PPPpp",
};

const TIME_FORMATS: Record<TimeDisplayPrecision, string> = {
	minute: "HH:mm",
	second: "HH:mm:ss",
};

function formatPattern(value: DateInput, pattern: string, fallback: string): string {
	if (value == null) return fallback;
	const date = typeof value === "string" ? parseISO(value) : toDate(value);
	return isValid(date) ? format(date, pattern, { locale: zhCN }) : fallback;
}

/**
 * 钟面上的日期时间，本地取值方法读的是建它时写进 UTC 的那几个数。
 *
 * @remarks 本机的夏令时会让某些钟面时间不存在，所以不能把它们当本地时间交给 date-fns。
 */
class WallClock extends Date {
	override getFullYear() {
		return this.getUTCFullYear();
	}
	override getMonth() {
		return this.getUTCMonth();
	}
	override getDate() {
		return this.getUTCDate();
	}
	override getDay() {
		return this.getUTCDay();
	}
	override getHours() {
		return this.getUTCHours();
	}
	override getMinutes() {
		return this.getUTCMinutes();
	}
	override getSeconds() {
		return this.getUTCSeconds();
	}
}

/** 把时刻换成 `timeZone` 里钟面上的日期时间；无效时刻原样返回。 */
function inTimeZone(value: DateInput, timeZone: string | undefined): DateInput {
	// 纯日期没有时刻，换时区会差一天
	if (!timeZone || value == null) return value;
	if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
	const date = typeof value === "string" ? parseISO(value) : toDate(value);
	if (!isValid(date)) return value;
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone,
		year: "numeric",
		month: "numeric",
		day: "numeric",
		hour: "numeric",
		minute: "numeric",
		second: "numeric",
		hourCycle: "h23",
	}).formatToParts(date);
	const part = (type: Intl.DateTimeFormatPartTypes) =>
		Number(parts.find((entry) => entry.type === type)?.value);
	return new WallClock(
		Date.UTC(
			part("year"),
			part("month") - 1,
			part("day"),
			part("hour"),
			part("minute"),
			part("second"),
		),
	);
}

/**
 * 按站点约定格式化绝对日期。
 *
 * @param value - Date、时间戳、ISO 8601 字符串或空值。
 * @param style - 固定展示形态，默认 `yyyy-MM-dd`。
 * @param fallback - 无效输入的返回值；默认保留字符串输入，否则显示破折号。
 * @param timeZone - 显式 IANA 时区；SSR 与浏览器应传相同值。纯日期字符串保留日历日期。
 * @returns 格式化后的日期，或无效输入的兜底值。
 */
export function formatDate(
	value: DateInput,
	style: DateDisplayStyle = "iso-date",
	fallback = typeof value === "string" ? value : "—",
	timeZone?: string,
): string {
	return formatPattern(inTimeZone(value, timeZone), DATE_FORMATS[style], fallback);
}

/**
 * 按站点约定格式化日期时间。
 *
 * @param value - Date、时间戳、ISO 8601 字符串或空值。
 * @param style - 分钟、秒、短日期或中文完整日期时间。
 * @param fallback - 无效输入的返回值；默认保留字符串输入，否则显示破折号。
 * @param timeZone - 显式 IANA 时区，省略时按本地时区；SSR 与浏览器应传相同值。
 * @returns 格式化后的日期时间，或无效输入的兜底值。
 */
export function formatDateTime(
	value: DateInput,
	style: DateTimeDisplayStyle = "minute",
	fallback = typeof value === "string" ? value : "—",
	timeZone?: string,
): string {
	return formatPattern(inTimeZone(value, timeZone), DATE_TIME_FORMATS[style], fallback);
}

/** 站点时区的「12 月 31 日」式日期，不是今年的才写年份。 */
export function formatRecentDate(value: DateInput, now: DateInput = Date.now()): string {
	const year = (date: DateInput) => formatDate(date, "year", "", SITE_TIME_ZONE);
	const style = year(value) === year(now) ? "long-month-day" : "long-date";
	return formatDate(value, style, "", SITE_TIME_ZONE);
}

/**
 * 按站点约定格式化一天内的时间。
 *
 * @param value - Date、时间戳、ISO 8601 字符串或空值。
 * @param precision - 是否显示秒。
 * @param fallback - 无效输入的返回值；默认保留字符串输入，否则显示破折号。
 * @param timeZone - 显式 IANA 时区，省略时按本地时区；SSR 与浏览器应传相同值。
 * @returns 格式化后的时间，或无效输入的兜底值。
 */
export function formatTime(
	value: DateInput,
	precision: TimeDisplayPrecision = "minute",
	fallback = typeof value === "string" ? value : "—",
	timeZone?: string,
): string {
	return formatPattern(inTimeZone(value, timeZone), TIME_FORMATS[precision], fallback);
}

/**
 * 以中文显示距离当前时间的相对时长。
 *
 * @param value - Date、时间戳、ISO 8601 字符串或空值。
 * @param fallback - 无效输入的返回值；默认保留字符串输入，否则显示破折号。
 * @returns 带过去或未来后缀的相对时间，或无效输入的兜底值。
 */
export function formatRelativeTime(
	value: DateInput,
	fallback = typeof value === "string" ? value : "—",
): string {
	if (value == null) return fallback;
	const date = typeof value === "string" ? parseISO(value) : toDate(value);
	return isValid(date) ? formatDistanceToNow(date, { addSuffix: true, locale: zhCN }) : fallback;
}

/**
 * 消息面板里的相对时间：当天按「刚刚」「N 分钟前」「N 小时前」，隔天起按日历日数
 * 「昨天」「前天」「N 天前」，满一周显示月日。
 *
 * @param value - Date、时间戳、ISO 8601 字符串或空值。
 * @param fallback - 无效输入的返回值；默认保留字符串输入，否则显示破折号。
 * @returns 紧凑的中文相对时间；时钟略快造成的未来时间按「刚刚」。
 */
export function formatMessageTime(
	value: DateInput,
	fallback = typeof value === "string" ? value : "—",
): string {
	if (value == null) return fallback;
	const date = typeof value === "string" ? parseISO(value) : toDate(value);
	if (!isValid(date)) return fallback;
	const now = new Date();
	const minutes = differenceInMinutes(now, date);
	if (minutes < 1) return "刚刚";
	const days = differenceInCalendarDays(now, date);
	if (days === 0)
		return minutes < 60 ? `${minutes} 分钟前` : `${Math.floor(minutes / 60)} 小时前`;
	if (days === 1) return "昨天";
	if (days === 2) return "前天";
	if (days < 7) return `${days} 天前`;
	return format(date, "M月d日", { locale: zhCN });
}
