import type { Post } from "@entities/post/model/types";
import { timelineOptions } from "@features/tweets/api/queries";
import type { PagedResponse } from "@shared/api/types";
import { type UseQueryResult, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Skeleton } from "@violet/ui";
import {
	homeGalleriesOptions,
	homePostsOptions,
	homeSeriesOptions,
	TWEET_COUNT,
} from "./api/queries";
import { Coast } from "./coast/Coast";
import { Galleries } from "./galleries/Galleries";
import { Hero } from "./hero/Hero";
import styles from "./hero/Hero.module.css";
import { pickHeroPosts } from "./model/hero-posts";
import { Series } from "./series/SeriesChain";
import { LoadFailed } from "./ui/LoadFailed";

/** 首页正文，从上到下是首屏、文章和推文、系列、图集。要放在 `WaterStageProvider` 里。 */
export function Home() {
	const posts = useQuery(homePostsOptions());
	const tweets = useInfiniteQuery(timelineOptions("latest", TWEET_COUNT));
	const series = useQuery(homeSeriesOptions());
	const galleries = useQuery(homeGalleriesOptions());
	return (
		<main>
			{posts.data?.data.length ? (
				<Hero posts={pickHeroPosts(posts.data.data, posts.data.featured)} />
			) : (
				<HeroPlaceholder posts={posts} />
			)}
			<Coast
				posts={posts}
				tweets={{
					data: tweets.data?.pages.flatMap((page) => page.data).slice(0, TWEET_COUNT),
					isError: tweets.isError,
					isFetching: tweets.isFetching,
					refetch: tweets.refetch,
				}}
			/>
			<Series series={series} />
			<Galleries galleries={galleries} />
		</main>
	);
}

/** 没有封面可放时首屏照样占满，文字停在同一个位置。 */
function HeroPlaceholder({ posts }: { posts: UseQueryResult<PagedResponse<Post>> }) {
	return (
		<section aria-label="最近的文章" aria-busy={posts.isPending} className={styles.hero}>
			<div className={styles.stage}>
				<div className={styles.text}>
					{posts.isPending ? (
						<div className="space-y-4">
							<Skeleton className="h-5 w-24" />
							<Skeleton className="h-12 w-4/5" />
							<Skeleton className="h-20" />
						</div>
					) : (
						<div>
							<h1 className={styles.title}>Violet</h1>
							{posts.isError ? (
								<LoadFailed
									what="文章"
									retrying={posts.isFetching}
									onRetry={() => void posts.refetch()}
								/>
							) : (
								<p className={styles.excerpt}>还没有文章，过些天再来看看。</p>
							)}
						</div>
					)}
				</div>
			</div>
		</section>
	);
}
