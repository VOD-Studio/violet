import { tagKeys } from "@features/tags/api/keys";
import { apiGet, apiGetPaged } from "@shared/api/request";
import type { PageQuery } from "@shared/api/types";
import { useQuery } from "@tanstack/react-query";
import type { TagUsage, TagUsageCounts, TagUsageQuery } from "../model/types";

/**
 * 标签用量的缓存键挂在 tagKeys.lists() 下，标签增删改后随公开列表一起失效。
 */
const adminTagKeys = {
	usage: (query: TagUsageQuery & PageQuery) =>
		[...tagKeys.lists(), "admin-usage", query] as const,
	counts: (keyword: string) => [...tagKeys.lists(), "admin-usage-counts", keyword] as const,
};

export function useAdminTagUsage(query: TagUsageQuery & PageQuery) {
	return useQuery({
		queryKey: adminTagKeys.usage(query),
		queryFn: ({ signal }) =>
			apiGetPaged<TagUsage>("/admin/tags", {
				params: {
					...query,
					keyword: query.keyword || undefined,
					usage: query.usage === "all" ? undefined : query.usage,
				},
				signal,
			}),
		meta: { sessionScoped: true },
	});
}

/** 页签计数随关键字收窄，与当前列表的筛选范围一致。 */
export function useAdminTagUsageCounts(keyword = "") {
	return useQuery({
		queryKey: adminTagKeys.counts(keyword),
		queryFn: ({ signal }) =>
			apiGet<TagUsageCounts>("/admin/tags/counts", {
				params: { keyword: keyword || undefined },
				signal,
			}),
		meta: { sessionScoped: true },
	});
}
