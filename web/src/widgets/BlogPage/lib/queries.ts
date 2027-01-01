import { postKeys } from "@features/posts/api/keys";
import { fetchPosts } from "@features/posts/api/queries";
import { fetchSeries, seriesKeys } from "@features/series/api";
import { useQuery } from "@tanstack/react-query";
import { BLOG_SERIES_PAGE_SIZE, type BlogSearch } from "./search";

/** 一页列表的查询条件。系列的每页数量是固定的，不看 `limit`。 */
export interface BlogListQuery extends BlogSearch {
	page: number;
	limit: number;
}

/** 页头的篇数和下面的列表读同一份缓存，查询条件必须和 `loadBlog` 预取的一致。 */
export function usePostList({ tag, source, page, limit }: BlogListQuery, enabled: boolean) {
	const query = { tag, source, page, limit };
	return useQuery({
		queryKey: postKeys.list(query),
		queryFn: () => fetchPosts(query),
		enabled,
	});
}

export function useSeriesList({ tag, source, page }: BlogListQuery, enabled: boolean) {
	const query = { tag, source, page, limit: BLOG_SERIES_PAGE_SIZE };
	return useQuery({
		queryKey: seriesKeys.list(query),
		queryFn: () => fetchSeries(query),
		enabled,
	});
}
