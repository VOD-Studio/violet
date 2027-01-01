import { useMe } from "@features/auth/api/queries";
import { tweetDetailContextOptions } from "@features/tweets/api/detail-context";
import { tweetKeys } from "@features/tweets/api/keys";
import { fetchTweetDetail, useTweetDetail } from "@features/tweets/api/queries";
import { useRecordTweetView } from "@features/tweets/api/useRecordTweetView";
import { MAX_TWEET_IMAGES } from "@features/tweets/model/types";
import TweetCard from "@features/tweets/ui/TweetCard";
import TweetCommentSection from "@features/tweets/ui/TweetCommentSection";
import { TweetDetailRail } from "@features/tweets/ui/TweetDetailRail";
import { tweetColumns } from "@features/tweets/ui/TweetTimeline";
import { ApiError } from "@shared/api/error";
import { SITE_URL } from "@shared/config/env";
import { getForwardedCookie } from "@shared/server/cookies";
import { LakeBack, LakeNotice, LakePage, LakeRetry, Shimmer } from "@shared/ui/lake-page";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, notFound, useNavigate, useRouter } from "@tanstack/react-router";
import { createServerOnlyFn } from "@tanstack/react-start";
import { WaterButton } from "@violet/ui";
import { useEffect, useRef } from "react";

const requestCookie = createServerOnlyFn(() => getForwardedCookie());

// 详情 GET 的唯一输入是 ID；非法 ID 不指向有效的详情页。
const isMissingTweet = (error: unknown) =>
	error instanceof ApiError && (error.status === 404 || error.status === 400);

function TweetDetailPending() {
	return (
		<LakePage>
			<div role="status" aria-label="正在加载推文" className="max-w-165">
				<Shimmer className="h-65" />
			</div>
		</LakePage>
	);
}

function TweetDetailNotFound() {
	return (
		<LakePage>
			<LakeNotice
				title="这条推文不在了"
				description="可能已经删除，也可能链接不对。"
				action={
					<WaterButton asChild>
						<Link to="/tweets">看其他推文</Link>
					</WaterButton>
				}
			/>
		</LakePage>
	);
}

function TweetDetailError() {
	const router = useRouter();
	return (
		<LakePage>
			<LakeRetry title="推文没加载出来" onRetry={() => void router.invalidate()} />
		</LakePage>
	);
}

function TweetDetailPage() {
	const { id } = Route.useParams();
	const { image } = Route.useSearch();
	const initial = Route.useLoaderData();
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const viewerId = useMe().data?.id;
	const previousViewerId = useRef(viewerId);
	const { data: tweet, isLoading, error } = useTweetDetail(id);
	const current = tweet ?? initial;
	useRecordTweetView(id, !!current && !error);

	useEffect(() => {
		if (previousViewerId.current === viewerId) return;
		previousViewerId.current = viewerId;
		void queryClient.invalidateQueries({ queryKey: tweetKeys.details });
		void queryClient.resetQueries({ queryKey: tweetKeys.commentReactionRoot });
	}, [queryClient, viewerId]);

	if (isMissingTweet(error)) throw notFound();
	if (isLoading && !current) return <TweetDetailPending />;
	if (!current) throw error ?? notFound();

	return (
		<LakePage>
			<LakeBack to="/tweets" label="全部推文" history />
			<div className={tweetColumns}>
				<div key={id} className="min-w-0">
					<TweetCard
						tweet={current}
						variant="detail"
						initialImageIndex={image === undefined ? undefined : image - 1}
						onDeleted={() => void navigate({ to: "/tweets" })}
					/>
					<TweetCommentSection
						tweetId={current.id}
						tweetAuthorId={current.author.id}
						commentCount={current.comment_count}
					/>
				</div>
				{/* 隐藏的推文只有作者与管理员能打开，作者卡片与引用按公开口径读取，这里不再请求 */}
				{current.hidden ? (
					<p className="text-muted-foreground max-lg:mt-10">
						这条推文已隐藏，作者卡片和引用不公开显示。
					</p>
				) : (
					<TweetDetailRail
						key={`${id}:rail`}
						tweetId={current.id}
						quoteCount={current.quote_count}
					/>
				)}
			</div>
		</LakePage>
	);
}

export const Route = createFileRoute("/tweets/$id")({
	validateSearch: ({ image }: Record<string, unknown>): { image?: number } => {
		if (typeof image !== "number" || !Number.isInteger(image)) return {};
		return image > 1 && image <= MAX_TWEET_IMAGES ? { image } : {};
	},
	loader: async ({ context, params }) => {
		const { queryClient } = context;
		const rail = tweetDetailContextOptions(params.id);
		const cookie = typeof window === "undefined" ? requestCookie() : undefined;
		try {
			// 服务端与水合首帧必须看到同一份侧栏快照。
			const [tweet] = await Promise.all([
				queryClient.fetchQuery({
					queryKey: tweetKeys.detail(params.id),
					queryFn: () => fetchTweetDetail(params.id, cookie),
				}),
				queryClient.ensureQueryData({ ...rail, retry: false }).catch(() => {
					queryClient.removeQueries({ queryKey: rail.queryKey, exact: true });
				}),
			]);
			return tweet;
		} catch (error) {
			if (isMissingTweet(error)) throw notFound();
			throw error;
		}
	},
	head: ({ loaderData }) => {
		const tweet = loaderData;
		if (!tweet) return { meta: [{ title: "推文不存在" }] };
		const source =
			tweet.external_tweet?.availability === "available"
				? tweet.external_tweet.snapshot
				: null;
		const quote = tweet.quoted_tweet;
		const quotedSource =
			quote?.external_tweet?.availability === "available"
				? quote.external_tweet.snapshot
				: null;
		const excerpt =
			tweet.content ||
			source?.text ||
			quote?.content ||
			quotedSource?.text ||
			`@${tweet.author.username} 的推文`;
		const image =
			tweet.images[0]?.url ||
			source?.media?.[0]?.url ||
			quote?.images[0]?.url ||
			quotedSource?.media?.[0]?.url;
		return {
			meta: [
				{ title: `${tweet.author.username} 的推文` },
				{ name: "description", content: excerpt.slice(0, 140) },
				{ property: "og:title", content: `${tweet.author.username} 的推文` },
				{ property: "og:description", content: excerpt.slice(0, 140) },
				...(image
					? [{ property: "og:image", content: new URL(image, SITE_URL).href }]
					: []),
			],
		};
	},
	component: TweetDetailPage,
	pendingComponent: TweetDetailPending,
	notFoundComponent: TweetDetailNotFound,
	errorComponent: TweetDetailError,
});
