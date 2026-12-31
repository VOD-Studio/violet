import type { JournalQuery } from "@entities/note/model/journal";
import type { PublicNoteListQuery } from "@entities/note/model/types";

/** 公开笔记 query key 工厂。 */
export const publishedNoteKeys = {
	all: ["published-notes"] as const,
	lists: () => [...publishedNoteKeys.all, "list"] as const,
	list: (query: PublicNoteListQuery) => [...publishedNoteKeys.lists(), query] as const,
	sidebar: () => [...publishedNoteKeys.all, "sidebar"] as const,
	books: () => [...publishedNoteKeys.all, "books"] as const,
	book: (id: string) => [...publishedNoteKeys.books(), id] as const,
	/** 挂在 all 之下，后台改手记后的整体失效能同时刷新时间线。 */
	journal: (query: JournalQuery) => [...publishedNoteKeys.all, "journal", query] as const,
	journalDay: (projectId: string, day: string) =>
		[...publishedNoteKeys.all, "journal-day", projectId, day] as const,
	/** 手记关联的当天提交；当天没有提交时缓存 null，所以和 journalDay 分开。 */
	noteDayCommits: (projectId: string, day: string) =>
		[...publishedNoteKeys.all, "note-day-commits", projectId, day] as const,
	details: () => [...publishedNoteKeys.all, "detail"] as const,
	detail: (id: string) => [...publishedNoteKeys.details(), id] as const,
};
