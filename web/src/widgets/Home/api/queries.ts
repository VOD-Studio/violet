import { publishedGalleryKeys } from "@entities/gallery/api/keys";
import { fetchPublishedGalleries } from "@entities/gallery/api/queries";
import type { Post } from "@entities/post/model/types";
import { postKeys } from "@features/posts/api/keys";
import { fetchPosts } from "@features/posts/api/queries";
import { seriesKeys } from "@features/series/api/keys";
import { fetchSeries, fetchSeriesBySlug } from "@features/series/api/queries";
import type { SeriesDetail } from "@features/series/model/types";
import type { PagedResponse } from "@shared/api/types";
import { queryOptions } from "@tanstack/react-query";
import { HERO_COUNT } from "../model/hero-posts";

const RECENT = { limit: 12, sort: "latest" } as const;
/** 默认顺序里置顶的在最前，精选从这几篇里取。 */
const PINNED = { limit: HERO_COUNT } as const;
const GALLERIES = { limit: 5 } as const;
export const TWEET_COUNT = 3;

/** 最近的文章，从新到旧。 */
export interface HomePosts extends PagedResponse<Post> {
	/** 精选的文章，再旧也在里面。 */
	featured: Post[];
}

async function fetchHomePosts(): Promise<HomePosts> {
	const [recent, pinned] = await Promise.all([fetchPosts(RECENT), fetchPosts(PINNED)]);
	return { ...recent, featured: pinned.data.filter((post) => post.is_featured) };
}

export const homePostsOptions = () =>
	queryOptions({
		queryKey: [...postKeys.lists(), "home"] as const,
		queryFn: fetchHomePosts,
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
