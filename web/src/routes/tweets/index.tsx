import type { TweetTimelineSort } from "@entities/tweet/model/types";
import {
	pinnedTweetOptions,
	timelineOptions,
	tweetSidebarOptions,
} from "@features/tweets/api/queries";
import { TweetTimeline } from "@features/tweets/ui/TweetTimeline";
import { getForwardedCookie } from "@shared/server/cookies";
import { LakeHead, LakePage } from "@shared/ui/lake-page";
import { createFileRoute, Link } from "@tanstack/react-router";
import { createServerOnlyFn } from "@tanstack/react-start";
import { WaterSegmentLinks } from "@violet/ui";

const SORTS = [
	{ value: "latest", label: "最新" },
	{ value: "hot", label: "热门" },
	{ value: "images", label: "有图" },
] as const;

interface TweetsSearch {
	sort?: Exclude<TweetTimelineSort, "latest">;
}

function validateTweetsSearch(search: Record<string, unknown>): TweetsSearch {
	return search.sort === "hot" || search.sort === "images" ? { sort: search.sort } : {};
}

const requestCookie = createServerOnlyFn(() => getForwardedCookie());

function TweetsPage() {
	const { sort = "latest" } = Route.useSearch();
	const { auth } = Route.useRouteContext();

	return (
		<LakePage>
			<TweetTimeline
				sort={sort}
				isAuthenticated={auth.isAuthenticated}
				header={
					<LakeHead title="推文" inline>
						<WaterSegmentLinks
							label="推文排序与筛选"
							track
							value={sort}
							segments={SORTS}
							renderLink={(next, props) => (
								<Link
									key={next}
									to="/tweets"
									search={next === "latest" ? {} : { sort: next }}
									resetScroll={false}
									{...props}
								/>
							)}
						/>
					</LakeHead>
				}
			/>
		</LakePage>
	);
}

export const Route = createFileRoute("/tweets/")({
	validateSearch: validateTweetsSearch,
	loaderDeps: ({ search }) => search,
	loader: async ({ context, deps }) => {
		// 客户端切换筛选时让已缓存的页面即时出现，未缓存的页在原位加载。
		if (typeof window !== "undefined") return;
		const cookie = requestCookie();
		await Promise.all([
			context.queryClient.prefetchInfiniteQuery(
				timelineOptions(deps.sort, undefined, cookie),
			),
			!deps.sort && context.queryClient.prefetchQuery(pinnedTweetOptions(cookie)),
			context.queryClient.prefetchQuery(tweetSidebarOptions()),
		]);
	},
	component: TweetsPage,
});
