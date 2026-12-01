import { apiGetPaged } from "@shared/api/request";
import type { PageQuery } from "@shared/api/types";
import { useQuery } from "@tanstack/react-query";
import type { Post } from "../model/types";

export const adminPostsRootKey = ["admin-posts"] as const;

/** 管理清单包含非公开文章；计划时间与实际发布时间不能互作回退。 */
export interface AdminPostListItem extends Omit<Post, "published_at"> {
	status: string;
	author_id?: string;
	published_at?: string;
	scheduled_at?: string;
}

export interface AdminPostListQuery extends PageQuery {
	status?: string;
	keyword?: string;
	/** 多个标签 slug 取交集。 */
	tags?: string[];
	/** 仅定时清单可用；两个 RFC3339 边界组成左闭右开区间。 */
	scheduled_from?: string;
	scheduled_before?: string;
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
