import type { Diary } from "@entities/diary/model/types";
import { SITE_URL } from "@shared/config/env";

export const DIARY_PAGE_LIMIT = 20;
export const DIARY_TIME_ZONE = "Asia/Shanghai";

export interface DiarySearch {
	year?: number;
	mood?: string;
}

/** 从路由地址栏解析日记筛选参数，忽略非法值。 */
export function parseDiarySearch(raw: Record<string, unknown>): DiarySearch {
	const out: DiarySearch = {};
	const rawYear = raw.year;
	if (
		typeof rawYear === "number" &&
		Number.isInteger(rawYear) &&
		rawYear >= 1970 &&
		rawYear <= 2100
	) {
		out.year = rawYear;
	} else if (typeof rawYear === "string" && /^\d{4}$/.test(rawYear.trim())) {
		const parsed = Number.parseInt(rawYear.trim(), 10);
		if (parsed >= 1970 && parsed <= 2100) out.year = parsed;
	}
	if (typeof raw.mood === "string" && raw.mood.trim().length > 0) {
		out.mood = raw.mood.trim();
	}
	return out;
}

/** 构造日记对外分享绝对链接。 */
export function diaryUrl(id: string): string {
	const base =
		typeof window !== "undefined" && window.location?.origin
			? window.location.origin
			: SITE_URL.replace(/\/+$/, "");
	return `${base}/diary/${encodeURIComponent(id)}`;
}

/** 展示用日记标题；无标题时使用「YYYY-MM-DD 日记」。 */
export function diaryDisplayTitle(diary: Pick<Diary, "title" | "diary_date">): string {
	const title = diary.title.trim();
	return title.length > 0 ? title : `${diary.diary_date} 日记`;
}

/** 从纯文本或 HTML 中提取简短摘要，用于页面 meta description。 */
export function diaryExcerpt(diary: Pick<Diary, "content_md">, maxLength = 120): string {
	const plain = diary.content_md
		.replace(/```[\s\S]*?```/g, " ")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.replace(/[#>*_`~-]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	const chars = Array.from(plain);
	if (chars.length <= maxLength) return plain;
	return `${chars.slice(0, maxLength).join("")}…`;
}

/** 按月份（YYYY-MM）聚合日记，保持输入顺序。 */
export function groupDiariesByMonth(diaries: Diary[]): [string, Diary[]][] {
	const groups = new Map<string, Diary[]>();
	for (const diary of diaries) {
		const monthKey = diary.diary_date.slice(0, 7) || "未知月份";
		const bucket = groups.get(monthKey);
		if (bucket) {
			bucket.push(diary);
		} else {
			groups.set(monthKey, [diary]);
		}
	}
	return Array.from(groups.entries());
}

const WEEKDAY_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
	timeZone: DIARY_TIME_ZONE,
	weekday: "short",
});

/** 格式化 YYYY-MM-DD 为「MM.DD」与星期。 */
export function formatDiaryDateParts(diaryDate: string): {
	monthDay: string;
	weekday: string;
	monthHeading: string;
} {
	const parts = diaryDate.split("-");
	if (parts.length !== 3) {
		return { monthDay: diaryDate, weekday: "", monthHeading: diaryDate };
	}
	const [year, month, day] = parts;
	const parsed = new Date(`${diaryDate}T12:00:00+08:00`);
	const weekday = Number.isNaN(parsed.getTime()) ? "" : WEEKDAY_FORMATTER.format(parsed);
	return {
		monthDay: `${month}.${day}`,
		weekday,
		monthHeading: `${year} 年 ${Number(month)} 月`,
	};
}

/** 格式化月键 YYYY-MM 为中文月份标题。 */
export function formatMonthHeading(monthKey: string): string {
	const [year, month] = monthKey.split("-");
	if (!year || !month) return monthKey;
	return `${year} 年 ${Number(month)} 月`;
}

const TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
	timeZone: DIARY_TIME_ZONE,
	hour: "2-digit",
	minute: "2-digit",
	hour12: false,
});

const DATETIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
	timeZone: DIARY_TIME_ZONE,
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
	hour12: false,
});

/** 按站点时区格式化 HH:mm，保证 SSR 与浏览器渲染一致。 */
export function formatDiaryTime(iso: string): string {
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? "" : TIME_FORMATTER.format(date);
}

/** 按站点时区格式化完整日期时间。 */
export function formatDiaryDateTime(iso: string): string {
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? "—" : DATETIME_FORMATTER.format(date);
}
