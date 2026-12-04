import { apiGet, apiGetPaged } from "@shared/api/request";
import type { PageQuery } from "@shared/api/types";
import { useQuery } from "@tanstack/react-query";
import type { Post, PostSource } from "../model/types";

export const adminPostsRootKey = ["admin-posts"] as const;

/** 管理清单包含非公开文章；计划时间与实际发布时间不能互作回退。 */
export interface AdminPostListItem extends Omit<Post, "published_at"> {
	status: string;
	author_id?: string;
	published_at?: string;
	scheduled_at?: string;
}

export type AdminPostSortKey = "manual" | "updated_at" | "view_count" | "comment_count";

export interface AdminPostListQuery extends PageQuery {
	status?: string;
	keyword?: string;
	/** 多个标签 slug 取交集。 */
	tags?: string[];
	/** 来源筛选；省略时包含原创与转载。 */
	source?: PostSource;
	/** 按系列 UUID 筛选；传 "none" 仅看未归属系列的文章。 */
	series_id?: string;
	sort?: AdminPostSortKey;
	order?: "asc" | "desc";
	/** 仅定时清单可用；两个 RFC3339 边界组成左闭右开区间。 */
	scheduled_from?: string;
	scheduled_before?: string;
}

/** 后台文章按状态聚合计数（回收站单独统计软删除行）。 */
export interface AdminPostStatusCounts {
	all: number;
	published: number;
	draft: number;
	scheduled: number;
	archived: number;
	trashed: number;
}

export function useAdminPosts(query: AdminPostListQuery = {}) {
	return useQuery({
		queryKey: [...adminPostsRootKey, "list", query],
		queryFn: ({ signal }) => {
			const { tags, ...params } = query;
			return apiGetPaged<AdminPostListItem>("/admin/posts", {
				params: { ...params, tags: tags?.length ? tags.join(",") : undefined },
				signal,
			});
		},
		meta: { sessionScoped: true },
		refetchInterval: query.status === "scheduled" ? 30_000 : false,
	});
}

export function useAdminPostCounts() {
	return useQuery({
		queryKey: [...adminPostsRootKey, "counts"],
		queryFn: ({ signal }) => apiGet<AdminPostStatusCounts>("/admin/posts/counts", { signal }),
		meta: { sessionScoped: true },
	});
}
