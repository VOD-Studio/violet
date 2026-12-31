import { publishedGalleryKeys } from "@entities/gallery/api/keys";
import { fetchPublishedGalleries } from "@entities/gallery/api/queries";
import { postKeys } from "@features/posts/api/keys";
import { fetchPosts } from "@features/posts/api/queries";
import { seriesKeys } from "@features/series/api/keys";
import { fetchSeries, fetchSeriesBySlug } from "@features/series/api/queries";
import type { SeriesDetail } from "@features/series/model/types";
import { queryOptions } from "@tanstack/react-query";

/** 首屏和“最近写的”从同一页里取。 */
const POSTS = { limit: 12 } as const;
const GALLERIES = { limit: 5 } as const;
export const TWEET_COUNT = 3;

export const homePostsOptions = () =>
	queryOptions({
		queryKey: postKeys.list(POSTS),
		queryFn: () => fetchPosts(POSTS),
		staleTime: 30_000,
	});

/** 最近有新章节的那个系列；一个有章节的系列都没有时为 null。 */
async function fetchLatestSeries(): Promise<SeriesDetail | null> {
	const { data } = await fetchSeries({ limit: 50 });
	const [latest] = data
		.filter((series) => series.chapter_count > 0)
		.sort((a, b) => b.latest_chapter_at.localeCompare(a.latest_chapter_at));
	return latest ? fetchSeriesBySlug(latest.slug) : null;
}

export const homeSeriesOptions = () =>
	queryOptions({
		queryKey: [...seriesKeys.all, "latest"] as const,
		queryFn: fetchLatestSeries,
		staleTime: 60_000,
	});

export const homeGalleriesOptions = () =>
	queryOptions({
		queryKey: publishedGalleryKeys.list(GALLERIES),
		queryFn: () => fetchPublishedGalleries(GALLERIES),
		staleTime: 60_000,
	});
