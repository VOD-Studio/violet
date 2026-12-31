import type { PostBrowseFilter } from "@entities/post/model/types";
import { apiGet, apiGetPaged } from "@shared/api/request";
import type { PagedResponse } from "@shared/api/types";
import { queryOptions, useQuery } from "@tanstack/react-query";
import type {
	Post,
	PostDetail,
	PostListQuery,
	PostSearchResult,
	PostTagOption,
} from "../model/types";
import { postKeys } from "./keys";

export const fetchPosts = async (query: PostListQuery = {}): Promise<PagedResponse<Post>> =>
	apiGetPaged<Post>("/posts", { params: query });

export const usePosts = (query: PostListQuery = {}) =>
	useQuery({
		queryKey: postKeys.list(query),
		queryFn: () => fetchPosts(query),
	});

export const fetchPostTags = (filter: Pick<PostBrowseFilter, "source"> = {}) =>
	apiGet<PostTagOption[]>("/posts/filters/tags", { params: filter });

export const usePostTags = (filter: Pick<PostBrowseFilter, "source"> = {}) =>
	useQuery({
		queryKey: postKeys.tags(filter),
		queryFn: () => fetchPostTags(filter),
	});

/**
 * fetchPostBySlug - 调后端 GET /posts/{slug} 按 slug 获取文章详情
 *
 * @param slug 文章 slug
 */
export const fetchPostBySlug = async (slug: string): Promise<PostDetail> =>
	apiGet<PostDetail>(`/posts/${slug}`);

/**
 * usePost - 按 slug 获取文章详情 hook
 *
 * @param slug 文章 slug，传入空串时不启用查询
 * @param initialData 路由 loader 已取到的文章：客户端的查询缓存不随 SSR 传递，不给它首帧没有数据，
 * 与服务端直出的 HTML 对不上
 */
export const usePost = (slug: string, initialData?: PostDetail) =>
	useQuery({
		queryKey: postKeys.detail(slug),
		queryFn: () => fetchPostBySlug(slug),
		enabled: slug.length > 0,
		initialData,
	});

/**
 * fetchSearchPosts - 调后端 GET /posts/search 公开搜索已发布文章
 *
 * @param q 关键词（title/excerpt/content 三列 ILIKE）
 */
export const fetchSearchPosts = async (
	q: string,
	limit = 8,
): Promise<PagedResponse<PostSearchResult>> =>
	apiGetPaged<PostSearchResult>("/posts/search", { params: { q, limit } });

/** 前台公开搜索；q 去空格后不足两个字时不查，避免单字符噪音。 */
export const searchPostsOptions = (q: string) =>
	queryOptions({
		queryKey: postKeys.search(q),
		queryFn: () => fetchSearchPosts(q),
		enabled: q.trim().length >= 2,
		staleTime: 60_000,
	});

export const useSearchPosts = (q: string) => useQuery(searchPostsOptions(q));
