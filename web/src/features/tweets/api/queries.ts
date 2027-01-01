/** tweets feature 查询层（cursor 分页时间线） */

import type { CommentSort } from "@entities/comment/model/types";
import type { Tweet, TweetComment, TweetTimelineSort } from "@entities/tweet/model/types";
import { apiGet, apiGetPaged } from "@shared/api/request";
import type { PagedResponse } from "@shared/api/types";
import {
	infiniteQueryOptions,
	queryOptions,
	useInfiniteQuery,
	useQuery,
} from "@tanstack/react-query";
import {
	TWEET_COMMENT_PAGE_SIZE,
	type TweetCommentListQuery,
	type TweetCommentPageQuery,
	type TweetSidebar,
	type TweetTimelineQuery,
} from "../model/types";
import { TIMELINE_PAGE_SIZE, tweetKeys } from "./keys";

export const timelineOptions = (
	sort: TweetTimelineSort = "latest",
	limit: number = TIMELINE_PAGE_SIZE,
	cookie?: string,
) =>
	infiniteQueryOptions({
		queryKey: tweetKeys.timelineOf(limit, sort),
		meta: { viewerDependent: true },
		queryFn: ({ pageParam, signal }) =>
			apiGetPaged<Tweet>("/tweets", {
				params: { cursor: pageParam, limit, ...(sort === "latest" ? {} : { sort }) },
				signal,
				...(cookie ? { headers: { Cookie: cookie } } : {}),
			}),
		initialPageParam: undefined as string | undefined,
		getNextPageParam: (lastPage) => lastPage.pagination?.next_cursor ?? undefined,
	});

/** 按关键词搜索推文，新的在前。关键词为空时不查。 */
export const searchTweetsOptions = (query: string, limit: number) =>
	queryOptions({
		queryKey: tweetKeys.searchOf(query, limit),
		meta: { viewerDependent: true },
		queryFn: ({ signal }) =>
			apiGetPaged<Tweet>("/tweets/search", { params: { q: query, limit }, signal }),
		enabled: query.length > 0,
		staleTime: 60_000,
	});

export const useTimeline = (limit?: number, enabled = true, sort: TweetTimelineSort = "latest") =>
	useInfiniteQuery({ ...timelineOptions(sort, limit), enabled });

export const tweetSidebarOptions = () =>
	queryOptions({
		queryKey: tweetKeys.sidebar,
		queryFn: ({ signal }) => apiGet<TweetSidebar>("/tweets/sidebar", { signal }),
	});

export const useTweetSidebar = () => useQuery(tweetSidebarOptions());

/**
 * fetchTopicTimeline - 调后端 GET /tweets/topics/{tag} 拉话题时间线（公开，cursor 分页）
 */
export const fetchTopicTimeline = async (
	tag: string,
	query: TweetTimelineQuery = {},
): Promise<PagedResponse<Tweet>> =>
	apiGetPaged<Tweet>(`/tweets/topics/${encodeURIComponent(tag)}`, { params: query });

/**
 * useTopicTimeline - 话题时间线 hook（cursor 滚动加载）
 *
 * @param tag 话题标签名称
 * @param limit 每页条数，默认 20
 */
export const useTopicTimeline = (tag: string, limit: number = TIMELINE_PAGE_SIZE) =>
	useInfiniteQuery({
		queryKey: tweetKeys.topicTimelineOf(tag, limit),
		meta: { viewerDependent: true },
		queryFn: ({ pageParam }) => fetchTopicTimeline(tag, { cursor: pageParam, limit }),
		initialPageParam: undefined as string | undefined,
		getNextPageParam: (lastPage) => lastPage.pagination?.next_cursor || undefined,
		enabled: !!tag,
	});
export const fetchTweetDetail = (id: string, cookie?: string): Promise<Tweet> =>
	apiGet<Tweet>(`/tweets/${id}`, cookie ? { headers: { Cookie: cookie } } : undefined);

/** 与详情路由预取共用缓存，避免水合时重复请求。 */
export const useTweetDetail = (id: string) =>
	useQuery({
		queryKey: tweetKeys.detail(id),
		queryFn: () => fetchTweetDetail(id),
		enabled: !!id,
	});
/**
 * fetchUserTimeline - 调后端 GET /users/{username}/tweets 拉用户推文列表（公开，cursor 分页）
 */
export const fetchUserTimeline = async (
	username: string,
	query: TweetTimelineQuery = {},
): Promise<PagedResponse<Tweet>> =>
	apiGetPaged<Tweet>(`/users/${username}/tweets`, { params: query });

/**
 * useUserTimeline - 用户推文列表 hook（cursor 滚动加载）
 */
export const useUserTimeline = (username: string, limit: number = TIMELINE_PAGE_SIZE) =>
	useInfiniteQuery({
		queryKey: tweetKeys.userTimelineOf(username, limit),
		meta: { viewerDependent: true },
		queryFn: ({ pageParam }) => fetchUserTimeline(username, { cursor: pageParam, limit }),
		initialPageParam: undefined as string | undefined,
		getNextPageParam: (lastPage) => lastPage.pagination?.next_cursor || undefined,
		enabled: !!username,
	});

// --- 推文评论（P2 / issue #108）---

/**
 * fetchTweetComments - 调后端 GET /tweets/{id}/comments 拉顶层评论（公开，page/limit 分页）
 */
export const fetchTweetComments = async (
	tweetId: string,
	query: TweetCommentListQuery = {},
): Promise<PagedResponse<TweetComment>> =>
	apiGetPaged<TweetComment>(`/tweets/${tweetId}/comments`, { params: query });

/** pageBasedNextPageParam - page/limit 分页的 getNextPageParam：有下一页返回 page+1，否则 undefined */
const pageBasedNextPageParam = (lastPage: PagedResponse<unknown>): number | undefined => {
	const totalPages = lastPage.pagination?.total_pages ?? 1;
	const currentPage = lastPage.pagination?.page ?? 1;
	return currentPage < totalPages ? currentPage + 1 : undefined;
};
/** 顶层列表按真实排序独立缓存，回复仍按需加载并保持时间正序。 */
export const useTweetComments = (
	tweetId: string,
	sort: CommentSort = "latest",
	limit: number = TWEET_COMMENT_PAGE_SIZE,
) =>
	useInfiniteQuery({
		queryKey: tweetKeys.commentListOf(tweetId, sort),
		queryFn: ({ pageParam }) => fetchTweetComments(tweetId, { page: pageParam, limit, sort }),
		initialPageParam: 1,
		getNextPageParam: pageBasedNextPageParam,
		enabled: !!tweetId,
	});

/**
 * fetchTweetReplies - 调 GET /tweets/{id}/comments/{commentId}/replies 拉某顶层评论的回复
 *
 * URL 需 tweetId（路由参数），但后端 ListReplies 仅按 commentId 查（顶层 ancestor path 前缀）。
 */
export const fetchTweetReplies = async (
	tweetId: string,
	commentId: string,
	query: TweetCommentPageQuery = {},
): Promise<PagedResponse<TweetComment>> =>
	apiGetPaged<TweetComment>(`/tweets/${tweetId}/comments/${commentId}/replies`, {
		params: query,
	});

/** useTweetReplies - 某顶层评论的回复列表 hook（page/limit 滚动加载，最早在前） */
export const useTweetReplies = (
	tweetId: string,
	commentId: string,
	limit: number = TWEET_COMMENT_PAGE_SIZE,
) =>
	useInfiniteQuery({
		queryKey: tweetKeys.replies(commentId),
		queryFn: ({ pageParam }) =>
			fetchTweetReplies(tweetId, commentId, { page: pageParam, limit }),
		initialPageParam: 1,
		getNextPageParam: pageBasedNextPageParam,
		enabled: !!tweetId && !!commentId,
	});

/** 当前全站置顶推文；没有置顶时为 null。 */
export const pinnedTweetOptions = (cookie?: string) =>
	queryOptions({
		queryKey: tweetKeys.pinned,
		staleTime: 60_000,
		// is_liked 因访客而异，换登录身份时与时间线一起丢弃。
		meta: { viewerDependent: true },
		queryFn: ({ signal }) =>
			apiGet<Tweet | null>("/tweets/pinned", {
				signal,
				...(cookie ? { headers: { Cookie: cookie } } : {}),
			}),
	});

export function usePinnedTweet(enabled = true) {
	return useQuery({ ...pinnedTweetOptions(), enabled });
}
