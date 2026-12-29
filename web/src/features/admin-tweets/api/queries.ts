import { tweetKeys } from "@entities/tweet/api/keys";
import type { Tweet } from "@entities/tweet/model/types";
import { apiDelete, apiGet, apiGetPaged, apiPost, apiPut } from "@shared/api/request";
import type { PageQuery } from "@shared/api/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { AdminTweetCounts, AdminTweetQuery, TweetBulkResult } from "../model/types";

/** 后台键挂在 tweetKeys.all 下，前台发推、删推后也会刷新后台列表。 */
const adminTweetKeys = {
	list: (query: AdminTweetQuery & PageQuery) => [...tweetKeys.admin, "list", query] as const,
	counts: (keyword: string) => [...tweetKeys.admin, "counts", keyword] as const,
};

export function useAdminTweets(query: AdminTweetQuery & PageQuery) {
	return useQuery({
		queryKey: adminTweetKeys.list(query),
		queryFn: ({ signal }) =>
			apiGetPaged<Tweet>("/admin/tweets", {
				params: {
					...query,
					tab: query.tab === "all" ? undefined : query.tab,
					keyword: query.keyword || undefined,
				},
				signal,
			}),
		meta: { sessionScoped: true },
	});
}

export function useAdminTweetCounts(keyword = "") {
	return useQuery({
		queryKey: adminTweetKeys.counts(keyword),
		queryFn: ({ signal }) =>
			apiGet<AdminTweetCounts>("/admin/tweets/counts", {
				params: { keyword: keyword || undefined },
				signal,
			}),
		meta: { sessionScoped: true },
	});
}

/** 置顶、隐藏与删除都会改变前台时间线、置顶位与详情，统一刷新推文缓存。 */
function useTweetModeration<TVars>(
	mutationFn: (vars: TVars) => Promise<unknown>,
	success: (vars: TVars, data: unknown) => string,
) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn,
		onSuccess: (data, vars) => {
			toast.success(success(vars, data));
			void qc.invalidateQueries({ queryKey: tweetKeys.all });
		},
	});
}

export function usePinTweet() {
	return useTweetModeration(
		({ id, pinned }: { id: string; pinned: boolean }) =>
			pinned
				? apiDelete<null>(`/admin/tweets/${id}/pin`)
				: apiPut<null>(`/admin/tweets/${id}/pin`),
		({ pinned }) => (pinned ? "已取消置顶" : "已置顶，原来置顶的那条会自动取消"),
	);
}

export function useSetTweetsHidden() {
	return useTweetModeration(
		({ ids, hidden }: { ids: string[]; hidden: boolean }) =>
			apiPost<TweetBulkResult>(hidden ? "/admin/tweets/hide" : "/admin/tweets/restore", {
				ids,
			}),
		({ hidden }, data) => {
			const n = (data as TweetBulkResult).affected;
			return hidden ? `已隐藏 ${n} 条，只有作者自己还能看到` : `已恢复显示 ${n} 条`;
		},
	);
}

export function useDeleteTweets() {
	return useTweetModeration(
		({ ids }: { ids: string[] }) => apiPost<TweetBulkResult>("/admin/tweets/delete", { ids }),
		(_vars, data) => `已删除 ${(data as TweetBulkResult).affected} 条`,
	);
}

/** 作者删除自己的推文：没有 tweet:delete-any 也能走前台同一个删除接口。 */
export function useDeleteOwnTweet() {
	return useTweetModeration(
		({ id }: { id: string }) => apiDelete<null>(`/tweets/${id}`),
		() => "已删除",
	);
}

/**
 * 下架共享的 X 原文：所有本站转发与聊天分享不再展示原文，本站正文与讨论保留。
 * 原文被多处引用，聊天缓存也要重新读取，所以刷新全部查询。
 */
export function useWithdrawExternalTweet() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ externalId }: { externalId: string }) =>
			apiDelete<null>(`/tweets/external/${externalId}`),
		onSuccess: () => {
			toast.success("共享原文已下架，本站正文与讨论保留");
		},
		onSettled: () => {
			void qc.invalidateQueries({ queryKey: tweetKeys.all });
			void qc.invalidateQueries({ queryKey: ["chat"] });
		},
	});
}
