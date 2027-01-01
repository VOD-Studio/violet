import type { JournalPage, JournalQuery } from "@entities/note/model/journal";
import type { PublicNote } from "@entities/note/model/types";
import { apiGet } from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { publishedNoteKeys } from "../keys";
import { journalQueryOptions, useJournalFeed } from "../queries";

vi.mock("@shared/api/request", () => ({
	apiGet: vi.fn(),
}));

const mockGet = vi.mocked(apiGet);

function note(id: string): PublicNote {
	return {
		id,
		title: id,
		content_html: "",
		tags: [],
		published_at: "2026-09-02T10:00:00Z",
		type: "unclassified",
		project: null,
		pitfall: null,
	};
}

function page(nextCursor?: string, ...notes: PublicNote[]): JournalPage {
	return {
		entries: notes.map((n) => ({ kind: "note", note: n })),
		next_cursor: nextCursor ?? null,
		progress: null,
	};
}

const notesOf = (entries: JournalPage["entries"]) =>
	entries.map((entry) => (entry.kind === "note" ? entry.note : entry.progress.day));

function createWrapper(
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
	return ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client }, children);
}

beforeEach(() => {
	mockGet.mockReset();
});

describe("journalQueryOptions", () => {
	it("首屏复用预取笔记，作者更新后能刷新当前手记列表", async () => {
		const query: JournalQuery = {
			limit: 24,
			type: "pitfall",
			tag: "redis",
			project_id: "0e9bc14a-3588-4dc1-9862-02562b6d6ee0",
		};
		const initialNote = { ...note("n1"), type: "pitfall" } satisfies PublicNote;
		mockGet.mockResolvedValueOnce(page(undefined, initialNote));
		const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });
		await client.ensureQueryData(journalQueryOptions(query));
		const { result } = renderHook(() => useJournalFeed(query), {
			wrapper: createWrapper(client),
		});
		expect(notesOf(result.current.entries)).toEqual([initialNote]);
		expect(mockGet).toHaveBeenCalledTimes(1);
		expect(mockGet).toHaveBeenCalledWith(
			"/journal",
			expect.objectContaining({ params: query }),
		);

		const editedNote = { ...initialNote, title: "修正后的手记标题" };
		mockGet.mockResolvedValueOnce(page(undefined, editedNote));
		await act(async () => {
			await client.invalidateQueries({ queryKey: publishedNoteKeys.all });
		});
		await waitFor(() => expect(notesOf(result.current.entries)).toEqual([editedNote]));
	});
});

describe("useJournalFeed", () => {
	it("首页请求失败后可以重试并读取手记", async () => {
		mockGet.mockRejectedValueOnce(new Error("boom"));
		const { result } = renderHook(() => useJournalFeed({ limit: 20 }), {
			wrapper: createWrapper(),
		});
		await waitFor(() => expect(result.current.isError).toBe(true));
		mockGet.mockResolvedValueOnce(page(undefined, note("n1")));
		await act(async () => {
			await result.current.refetch();
		});
		await waitFor(() => expect(notesOf(result.current.entries)).toEqual([note("n1")]));
	});

	it("loadMore 按上一页游标取下一页，失败可重试且不重复条目", async () => {
		mockGet.mockResolvedValueOnce(page("c1", note("n1")));
		const { result } = renderHook(() => useJournalFeed({ limit: 20 }), {
			wrapper: createWrapper(),
		});
		await waitFor(() => expect(notesOf(result.current.entries)).toEqual([note("n1")]));
		expect(result.current.hasMore).toBe(true);
		mockGet.mockRejectedValueOnce(new Error("boom"));
		act(() => result.current.loadMore());
		await waitFor(() => expect(result.current.loadMoreFailed).toBe(true));
		expect(notesOf(result.current.entries)).toEqual([note("n1")]);
		mockGet.mockResolvedValueOnce(page(undefined, note("n1"), note("n2")));
		act(() => result.current.loadMore());
		await waitFor(() =>
			expect(notesOf(result.current.entries)).toEqual([note("n1"), note("n2")]),
		);
		expect(mockGet).toHaveBeenLastCalledWith(
			"/journal",
			expect.objectContaining({ params: { limit: 20, cursor: "c1" } }),
		);
		expect(result.current.hasMore).toBe(false);
	});

	it("切换筛选后不沿用旧游标，返回之前的筛选也从首页继续", async () => {
		mockGet.mockResolvedValueOnce(page("c1", note("n1")));
		const { result, rerender } = renderHook(
			({ tag }: { tag?: string }) => useJournalFeed({ limit: 20, tag }),
			{ initialProps: {}, wrapper: createWrapper() },
		);
		await waitFor(() => expect(notesOf(result.current.entries)).toEqual([note("n1")]));
		mockGet.mockResolvedValueOnce(page(undefined, note("n2")));
		act(() => result.current.loadMore());
		await waitFor(() =>
			expect(notesOf(result.current.entries)).toEqual([note("n1"), note("n2")]),
		);

		mockGet.mockResolvedValueOnce(page(undefined, note("n3")));
		rerender({ tag: "redis" });
		await waitFor(() => expect(notesOf(result.current.entries)).toEqual([note("n3")]));
		expect(mockGet).toHaveBeenLastCalledWith(
			"/journal",
			expect.objectContaining({ params: { limit: 20, tag: "redis" } }),
		);

		rerender({});
		expect(notesOf(result.current.entries)).toEqual([note("n1")]);
	});

	it("进展条目按项目与日期去重，并带出同步状态", async () => {
		const progress = {
			day: "2026-09-02",
			project: { id: "p1", title: "violet", slug: "violet" },
			first_at: "2026-09-02T01:00:00Z",
			last_at: "2026-09-02T09:00:00Z",
			commit_count: 2,
			release_count: 0,
			feature_count: 1,
			fix_count: 0,
			commit_slots: Array<number>(48).fill(0),
			summary: "接入实时状态",
			commits: [],
			releases: [],
		};
		const entry = { kind: "progress" as const, progress };
		mockGet.mockResolvedValueOnce({
			entries: [entry],
			next_cursor: "c1",
			progress: { state: "ready", reason: null, last_synced_at: null },
		} satisfies JournalPage);
		const { result } = renderHook(() => useJournalFeed({ limit: 20, type: "progress" }), {
			wrapper: createWrapper(),
		});
		await waitFor(() => expect(result.current.entries).toEqual([entry]));
		expect(result.current.progress?.state).toBe("ready");
		mockGet.mockResolvedValueOnce({ entries: [entry], next_cursor: null, progress: null });
		act(() => result.current.loadMore());
		await waitFor(() => expect(result.current.hasMore).toBe(false));
		expect(result.current.entries).toEqual([entry]);
	});
});
