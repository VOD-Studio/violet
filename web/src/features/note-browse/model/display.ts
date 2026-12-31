import type { JournalEntry } from "@entities/note/model/journal";
import type { PublicNote } from "@entities/note/model/types";
import { formatDate } from "@shared/lib/date";
import { Slugger } from "@shared/lib/slug";
import type { Element, Nodes } from "hast";
import { raw } from "hast-util-raw";

/** 笔记列表每页条数；路由预取与列表查询共用同一个 queryKey。 */
export const NOTES_PAGE_LIMIT = 24;

export const JOURNAL_TIME_ZONE = "Asia/Shanghai";

const TITLE_FALLBACK_MAX = 48;
const QUICK_INLINE_MAX_CHARS = 280;
const BLOCK_ELEMENTS = {
	blockquote: true,
	br: true,
	div: true,
	h1: true,
	h2: true,
	h3: true,
	h4: true,
	h5: true,
	h6: true,
	li: true,
	p: true,
	pre: true,
	td: true,
	th: true,
};

function readText(node: Nodes, chunks: string[]) {
	if (node.type === "text") {
		chunks.push(node.value);
		return;
	}
	if (node.type === "root") {
		for (const child of node.children) readText(child, chunks);
	}
	if (node.type === "element" && !["script", "style", "template"].includes(node.tagName)) {
		const isBlock = Object.hasOwn(BLOCK_ELEMENTS, node.tagName);
		if (isBlock) chunks.push(" ");
		for (const child of node.children) readText(child, chunks);
		if (isBlock) chunks.push(" ");
	}
}

function plainText(html: string): string {
	const chunks: string[] = [];
	readText(raw({ type: "root", children: [{ type: "raw", value: html }] }), chunks);
	return chunks.join("").replace(/\s+/g, " ").trim();
}

function truncate(text: string, max: number): string {
	let offset = 0;
	for (const char of text) {
		if (max === 0) return `${text.slice(0, offset)}…`;
		offset += char.length;
		max -= 1;
	}
	return text;
}

function fallbackTitle(text: string): string {
	return truncate(text, TITLE_FALLBACK_MAX) || "无标题笔记";
}

/** 笔记展示标题：无标题时以正文开头兜底，列表与详情共用同一口径。 */
export function noteTitle(note: Pick<PublicNote, "title" | "content_html">): string {
	return note.title || fallbackTitle(plainText(note.content_html));
}

/** 从公开正文提取摘要，仅保留可阅读的纯文本。 */
export function notePreview(note: Pick<PublicNote, "title" | "content_html">, max = 180) {
	const text = plainText(note.content_html);
	return { title: note.title || fallbackTitle(text), excerpt: truncate(text, max) };
}

/** 判断随记在时间线直出时是否过长需要折叠并附「继续阅读」入口。 */
export function isLongQuickNote(note: Pick<PublicNote, "content_html">): boolean {
	const text = plainText(note.content_html);
	if (Array.from(text).length > QUICK_INLINE_MAX_CHARS) return true;
	const blockMatches = note.content_html.match(/<(p|li|pre|blockquote|h[1-6])\b/gi);
	return (blockMatches?.length ?? 0) >= 6;
}

/** 主题笔记详情页左侧「本篇」目录项，ID 规则与 HtmlContent.ensureHeadingIds 完全一致。 */
export interface NoteHeading {
	id: string;
	text: string;
	level: 2 | 3;
}

/** 从预渲染 HTML 提取 H2/H3 目录项，复用与 HtmlContent 相同的 Slugger 保证锚点一致。 */
export function extractNoteHeadings(contentHtml: string): NoteHeading[] {
	if (!contentHtml.trim()) return [];
	const tree = raw({ type: "root", children: [{ type: "raw", value: contentHtml }] });
	const slugger = new Slugger();
	const headings: NoteHeading[] = [];
	const visit = (node: Nodes) => {
		if (node.type === "element") {
			const el = node as Element;
			if (el.tagName === "h2" || el.tagName === "h3" || el.tagName === "h4") {
				const chunks: string[] = [];
				readText(el, chunks);
				const text = chunks.join("").replace(/\s+/g, " ").trim();
				if (text) {
					const existingId =
						typeof el.properties?.id === "string" && el.properties.id.trim()
							? el.properties.id.trim()
							: slugger.slug(text);
					if (el.tagName === "h2" || el.tagName === "h3") {
						headings.push({
							id: existingId,
							text,
							level: el.tagName === "h2" ? 2 : 3,
						});
					}
				}
			}
		}
		if ("children" in node) {
			for (const child of node.children) visit(child);
		}
	};
	visit(tree);
	return headings;
}

/** 公开笔记按上海日历日归档，同一天共用一个日期标题。 */
export function groupPublishedNotesByDay(notes: PublicNote[]): [string, PublicNote[]][] {
	const days = new Map<string, PublicNote[]>();
	for (const note of notes) {
		const day = formatDate(note.published_at, "iso-date", "", JOURNAL_TIME_ZONE);
		const group = days.get(day);
		if (group) {
			group.push(note);
		} else {
			days.set(day, [note]);
		}
	}
	return [...days];
}

/** 条目所属的上海日历日：手记按发布时刻，进展按服务端归档的日期。 */
export function journalEntryDay(entry: JournalEntry): string {
	return entry.kind === "progress"
		? entry.progress.day
		: formatDate(entry.note.published_at, "iso-date", "", JOURNAL_TIME_ZONE);
}

/** 按已加载游标页的顺序归档，同一天的条目共用一个日期标题。 */
export function groupJournalDays(entries: JournalEntry[]) {
	const days = new Map<string, JournalEntry[]>();
	for (const entry of entries) {
		const day = journalEntryDay(entry);
		const group = days.get(day);
		if (group) {
			group.push(entry);
		} else {
			days.set(day, [entry]);
		}
	}
	return [...days];
}

const WEEKDAY = new Intl.DateTimeFormat("zh-CN", {
	timeZone: JOURNAL_TIME_ZONE,
	weekday: "short",
});

/** 将 YYYY-MM-DD 拆为「MM.DD」与星期，供笔记时间线日期列展示。 */
export function formatNoteDayHeading(day: string): {
	monthDay: string;
	weekday: string;
	fullDate: string;
} {
	const parts = day.split("-");
	if (parts.length !== 3) {
		return { monthDay: day, weekday: "", fullDate: day };
	}
	const [, month, date] = parts;
	const parsed = new Date(`${day}T12:00:00+08:00`);
	return {
		monthDay: `${month}.${date}`,
		weekday: Number.isNaN(parsed.getTime()) ? "" : WEEKDAY.format(parsed),
		fullDate: formatDate(day, "long-date"),
	};
}

/** 将 RFC3339 时刻转为上海时区 MM.DD，供「更新于 MM.DD」使用。 */
export function formatNoteShortDate(iso: string): string {
	const day = formatDate(iso, "iso-date", "", JOURNAL_TIME_ZONE);
	const parts = day.split("-");
	if (parts.length !== 3) return day;
	return `${parts[1]}.${parts[2]}`;
}

const CLOCK = new Intl.DateTimeFormat("zh-CN", {
	timeZone: JOURNAL_TIME_ZONE,
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});

/** 上海时区的 HH:mm；无效时刻返回空串。 */
export function journalClock(value: string): string {
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? "" : CLOCK.format(date);
}

const CONVENTIONAL = /^([a-z]+)(?:\([^)]*\))?!?:\s*(.+)$/i;

/** 把 Conventional Commits 标题拆成类型与主题；不符合约定时类型为空。 */
export function splitCommitTitle(title: string): { kind: string; subject: string } {
	const match = CONVENTIONAL.exec(title.trim());
	return match
		? { kind: match[1].toLowerCase(), subject: match[2] }
		: { kind: "", subject: title.trim() };
}
