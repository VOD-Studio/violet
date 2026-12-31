import { PRIMARY_NOTE_TYPES, type PrimaryNoteType } from "@entities/note/model/types";
import { SITE_URL } from "@shared/config/env";
import { redirect } from "@tanstack/react-router";

/** 笔记列表在地址栏支持的筛选组合，不含分页游标。 */
export interface NotesSearch {
	q?: string;
	type?: PrimaryNoteType;
	notebook_id?: string;
	tag?: string;
	project_id?: string;
}

/** 兼容旧引用别名。 */
export type JournalSearch = NotesSearch;

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function parseUUID(raw: unknown): string | undefined {
	return typeof raw === "string" && UUID_PATTERN.test(raw.trim())
		? raw.trim().toLowerCase()
		: undefined;
}

/** 解析笔记页的可分享筛选条件；旧版 idea/excerpt/unclassified 自动归到随记。 */
export function parseNotesSearch(search: Record<string, unknown>): NotesSearch {
	let type: PrimaryNoteType | undefined;
	if (typeof search.type === "string") {
		const raw = search.type.trim();
		const direct = PRIMARY_NOTE_TYPES.find((item) => item === raw);
		if (direct) {
			type = direct;
		} else if (raw === "unclassified" || raw === "idea" || raw === "excerpt") {
			type = "quick";
		}
	}
	return {
		q: typeof search.q === "string" ? search.q.trim() || undefined : undefined,
		type,
		notebook_id: parseUUID(search.notebook_id),
		tag: typeof search.tag === "string" ? search.tag.trim() || undefined : undefined,
		project_id: parseUUID(search.project_id),
	};
}

/** 笔记详情页支持的可选笔记本上下文参数（?book=<uuid>）。 */
export interface NoteDetailSearch {
	book?: string;
}

export function parseNoteDetailSearch(search: Record<string, unknown>): NoteDetailSearch {
	return { book: parseUUID(search.book) };
}

/** 笔记详情公开地址，用于可分享链接与 SEO。 */
export function noteUrl(id: string, bookId?: string): string {
	const base = `${SITE_URL.replace(/\/+$/, "")}/notes/${encodeURIComponent(id)}`;
	return bookId ? `${base}?book=${encodeURIComponent(bookId)}` : base;
}

/** 笔记本公开地址，用于可分享链接与 SEO。 */
export function notebookUrl(id: string): string {
	return `${SITE_URL.replace(/\/+$/, "")}/notes/book/${encodeURIComponent(id)}`;
}

/** 兼容别名：指向新的 /notes/{id} 地址。 */
export const journalNoteUrl = noteUrl;

/** 解析历史 /journal 与 /journal/$id 的重定向目标；旧仓库进展筛选映射至项目页。 */
export function resolveLegacyJournalTarget(href: string, id?: string): string {
	const url = new URL(href, "https://violet.invalid");
	if (id === undefined && url.searchParams.get("type")?.trim() === "progress") {
		return `/projects?status=progress${url.hash}`;
	}
	const path = id === undefined ? "/notes" : `/notes/${encodeURIComponent(id)}`;
	return `${path}${url.search}${url.hash}`;
}

/** 将历史 /journal 与 /journal/$id 301 重定向到新路径，保留查询与锚点。 */
export function legacyJournalRedirect(href: string, id?: string) {
	return redirect({
		href: resolveLegacyJournalTarget(href, id),
		statusCode: 301,
		reloadDocument: true,
	});
}
