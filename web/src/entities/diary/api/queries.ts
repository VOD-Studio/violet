import { apiDelete, apiGet, apiGetPaged } from "@shared/api/request";
import type { PagedResponse } from "@shared/api/types";
import {
	hashKey,
	queryOptions,
	useMutation,
	useQueries,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useState } from "react";
import type { Diary, DiaryListQuery } from "../model/types";
import { diaryKeys } from "./keys";

/** 读取一页公开莫芙日记。 */
export function fetchDiaries(
	query: DiaryListQuery = {},
	signal?: AbortSignal,
): Promise<PagedResponse<Diary>> {
	return apiGetPaged<Diary>("/diaries", { params: query, signal });
}

/** 公开日记流 SSR 与客户端分页共用查询配置。 */
export function diaryListQueryOptions(query: DiaryListQuery = {}) {
	return queryOptions({
		queryKey: diaryKeys.list(query),
		queryFn: ({ signal }) => fetchDiaries(query, signal),
	});
}

/** 游标分页读取公开莫芙日记流；筛选变化时重置游标，加载更多失败时保留已读条目。 */
export function useDiaryFeed(query: Omit<DiaryListQuery, "cursor">) {
	const first = useQuery(diaryListQueryOptions(query));
	const key = hashKey(diaryKeys.list(query));
	const [feed, setFeed] = useState<{ key: string; cursors: string[] }>({ key, cursors: [] });
	const cursors = feed.key === key ? feed.cursors : [];
	if (feed.key !== key) setFeed({ key, cursors });

	const more = useQueries({
		queries: cursors.map((cursor) => diaryListQueryOptions({ ...query, cursor })),
	});
	const lastMore = more.at(-1);

	const items: Diary[] = [];
	const seen = new Set<string>();
	let nextCursor: string | undefined;
	for (const page of [first, ...more]) {
		if (!page.data) break;
		for (const item of page.data.data) {
			if (seen.has(item.id)) continue;
			seen.add(item.id);
			items.push(item);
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
		items,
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

/** 读取单篇公开莫芙日记详情。 */
export function diaryDetailQueryOptions(id: string) {
	return queryOptions({
		queryKey: diaryKeys.detail(id),
		queryFn: ({ signal }) => apiGet<Diary>(`/diaries/${encodeURIComponent(id)}`, { signal }),
		enabled: id.length > 0,
	});
}

export function useDiaryDetail(id: string) {
	return useQuery(diaryDetailQueryOptions(id));
}

/** 管理员删除指定莫芙日记。 */
export function useDeleteDiary() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => apiDelete<null>(`/admin/diaries/${encodeURIComponent(id)}`),
		onSuccess: (_data, id) => {
			void queryClient.invalidateQueries({ queryKey: diaryKeys.lists() });
			queryClient.removeQueries({ queryKey: diaryKeys.detail(id) });
		},
	});
}
