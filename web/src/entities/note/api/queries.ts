import {
	type JournalEntry,
	type JournalPage,
	type JournalProgressDay,
	type JournalQuery,
	journalEntryKey,
} from "@entities/note/model/journal";
import type {
	NoteSidebarSummary,
	PublicNote,
	PublicNotebookDetail,
	PublicNoteListQuery,
} from "@entities/note/model/types";
import { ApiError } from "@shared/api/error";
import { apiGet, apiGetPaged } from "@shared/api/request";
import type { PagedResponse } from "@shared/api/types";
import { formatDate } from "@shared/lib/date";
import { hashKey, queryOptions, useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { publishedNoteKeys } from "./keys";

/** 读取一页已发布笔记。 */
export function fetchPublishedNotes(
	query: PublicNoteListQuery = {},
	signal?: AbortSignal,
): Promise<PagedResponse<PublicNote>> {
	return apiGetPaged<PublicNote>("/notes", { params: query, signal });
}

/** 公开笔记流 SSR 与客户端分页共用查询配置。 */
export function publishedNotesQueryOptions(query: PublicNoteListQuery = {}) {
	return queryOptions({
		queryKey: publishedNoteKeys.list(query),
		queryFn: ({ signal }) => fetchPublishedNotes(query, signal),
	});
}

/** 公开笔记流游标分页：筛选变化时重置游标，末页加载失败时保留已读笔记。 */
export function usePublishedNoteFeed(query: Omit<PublicNoteListQuery, "cursor">) {
	const first = useQuery(publishedNotesQueryOptions(query));
	const key = hashKey(publishedNoteKeys.list(query));
	const [feed, setFeed] = useState<{ key: string; cursors: string[] }>({ key, cursors: [] });
	const cursors = feed.key === key ? feed.cursors : [];
	if (feed.key !== key) setFeed({ key, cursors });

	const more = useQueries({
		queries: cursors.map((cursor) => publishedNotesQueryOptions({ ...query, cursor })),
	});
	const lastMore = more.at(-1);
	let nextCursor = first.data?.pagination.has_more
		? first.data.pagination.next_cursor
		: undefined;
	const notes: PublicNote[] = [];
	const seen = new Set<string>();
	for (const page of [first, ...more]) {
		if (!page.data) break;
		for (const item of page.data.data) {
			if (seen.has(item.id)) continue;
			seen.add(item.id);
			notes.push(item);
		}
		nextCursor = page.data.pagination.has_more ? page.data.pagination.next_cursor : undefined;
	}

	const loadingMore = lastMore?.isFetching ?? false;
	const loadMoreFailed = lastMore?.isError ?? false;
	const loadMore = () => {
		if (loadingMore) return;
		if (loadMoreFailed) {
			void lastMore?.refetch();
			return;
		}
		const cursor = nextCursor;
		if (!cursor) return;
		setFeed((current) =>
			current.key !== key || current.cursors.includes(cursor)
				? current
				: { key, cursors: [...current.cursors, cursor] },
		);
	};

	return {
		notes,
		isLoading: first.isLoading,
		isError: first.isError && !first.data,
		refetch: first.refetch,
		hasMore:
			loadMoreFailed || loadingMore || Boolean(nextCursor && !cursors.includes(nextCursor)),
		loadingMore,
		loadMoreFailed,
		loadMore,
	};
}

/** 读取公开笔记页左侧筛选侧栏统计、笔记本列表与标签计数。 */
export function noteSidebarQueryOptions() {
	return queryOptions({
		queryKey: publishedNoteKeys.sidebar(),
		queryFn: ({ signal }) => apiGet<NoteSidebarSummary>("/notes/sidebar", { signal }),
		staleTime: 60_000,
	});
}

export function useNoteSidebar() {
	return useQuery(noteSidebarQueryOptions());
}

/** 读取公开笔记本概览及按阅读顺序排列的笔记列表。 */
export function publicNotebookQueryOptions(id: string) {
	return queryOptions({
		queryKey: publishedNoteKeys.book(id),
		queryFn: ({ signal }) =>
			apiGet<PublicNotebookDetail>(`/notes/books/${encodeURIComponent(id)}`, { signal }),
		enabled: id.length > 0,
	});
}

export function usePublicNotebook(id: string | undefined) {
	return useQuery({
		...publicNotebookQueryOptions(id ?? ""),
		enabled: Boolean(id),
	});
}

/** 读取一页手记时间线：已发布手记与公开项目的仓库进展按上海日合并。 */
export function fetchJournal(query: JournalQuery = {}, signal?: AbortSignal): Promise<JournalPage> {
	return apiGet<JournalPage>("/journal", { params: query, signal });
}

/** 时间线 SSR 和客户端分页共用相同的查询与缓存键。 */
export function journalQueryOptions(query: JournalQuery) {
	return queryOptions({
		queryKey: publishedNoteKeys.journal(query),
		queryFn: ({ signal }) => fetchJournal(query, signal),
	});
}

/** 筛选变更时从首页续读；末页请求失败时保留已读条目。 */
export function useJournalFeed(query: Omit<JournalQuery, "cursor">) {
	const first = useQuery(journalQueryOptions(query));
	const key = hashKey(publishedNoteKeys.journal(query));
	const [feed, setFeed] = useState<{ key: string; cursors: string[] }>({ key, cursors: [] });
	const cursors = feed.key === key ? feed.cursors : [];
	if (feed.key !== key) setFeed({ key, cursors });

	const more = useQueries({
		queries: cursors.map((cursor) => journalQueryOptions({ ...query, cursor })),
	});
	const lastMore = more.at(-1);
	let nextCursor = first.data?.next_cursor ?? undefined;
	const entries: JournalEntry[] = [];
	const seen = new Set<string>();
	for (const page of [first, ...more]) {
		if (!page.data) break;
		for (const entry of page.data.entries) {
			const entryKey = journalEntryKey(entry);
			if (seen.has(entryKey)) continue;
			seen.add(entryKey);
			entries.push(entry);
		}
		nextCursor = page.data.next_cursor ?? undefined;
	}

	const loadingMore = lastMore?.isFetching ?? false;
	const loadMoreFailed = lastMore?.isError ?? false;
	const loadMore = () => {
		if (loadingMore) return;
		if (loadMoreFailed) {
			void lastMore?.refetch();
			return;
		}
		const cursor = nextCursor;
		if (!cursor) return;
		setFeed((current) =>
			current.key !== key || current.cursors.includes(cursor)
				? current
				: { key, cursors: [...current.cursors, cursor] },
		);
	};

	return {
		entries,
		progress: first.data?.progress ?? null,
		isLoading: first.isLoading,
		isError: first.isError && !first.data,
		refetch: first.refetch,
		hasMore:
			loadMoreFailed || loadingMore || Boolean(nextCursor && !cursors.includes(nextCursor)),
		loadingMore,
		loadMoreFailed,
		loadMore,
	};
}

/** 读取项目某一天的完整进展，用于展开时间线里省略的提交。 */
export function journalDayQueryOptions(projectId: string, day: string) {
	return queryOptions({
		queryKey: publishedNoteKeys.journalDay(projectId, day),
		queryFn: ({ signal }) =>
			apiGet<JournalProgressDay>(
				`/journal/progress/${encodeURIComponent(projectId)}/${encodeURIComponent(day)}`,
				{ signal },
			),
		staleTime: 60_000,
	});
}

/** 手记按上海日历日归档；关联提交也按这一天取。 */
export function noteCommitDay(value: string | Date = new Date()): string {
	return formatDate(value, "iso-date", "", "Asia/Shanghai");
}

/**
 * 手记自动关联的提交：手记所属项目在发布当天（上海日）的全部提交，不单独存储。
 * 草稿按今天预估。项目没绑仓库或当天没有提交时为 null。
 */
export function useNoteDayCommits(projectId: string | null | undefined, day: string | undefined) {
	return useQuery({
		queryKey: publishedNoteKeys.noteDayCommits(projectId ?? "", day ?? ""),
		queryFn: async ({ signal }) => {
			try {
				return await apiGet<JournalProgressDay>(
					`/journal/progress/${encodeURIComponent(projectId ?? "")}/${encodeURIComponent(day ?? "")}`,
					{ signal },
				);
			} catch (error) {
				if (error instanceof ApiError && error.status === 404) return null;
				throw error;
			}
		},
		enabled: Boolean(projectId && day),
		staleTime: 60_000,
		retry: false,
	});
}

function fetchPublishedNote(id: string): Promise<PublicNote> {
	return apiGet<PublicNote>(`/notes/${encodeURIComponent(id)}`);
}

export function publishedNoteQueryOptions(id: string) {
	return queryOptions({
		queryKey: publishedNoteKeys.detail(id),
		queryFn: () => fetchPublishedNote(id),
		enabled: id.length > 0,
	});
}

export function usePublishedNote(id: string) {
	return useQuery(publishedNoteQueryOptions(id));
}
