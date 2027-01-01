/** 公开的全局或话题时间线，登录者可发布，所有人可按 cursor 加载更多。 */

import type { Tweet, TweetTimelineSort } from "@entities/tweet/model/types";
import {
	timelineOptions,
	usePinnedTweet,
	useTimeline,
	useTopicTimeline,
} from "@features/tweets/api/queries";
import { ApiError } from "@shared/api/error";
import { useLoginDialogStore } from "@shared/api/login-dialog-store";
import { useAuthenticated } from "@shared/api/use-authenticated";
import { formatDate, SITE_TIME_ZONE } from "@shared/lib/date";
import { LakeNotice, Shimmer } from "@shared/ui/lake-page";
import { useQueryClient } from "@tanstack/react-query";
import { WaterButton } from "@violet/ui";
import { type ReactNode, useMemo, useRef } from "react";
import { useArrival } from "../hooks/useArrival";
import TweetCard from "./TweetCard";
import { TweetComposer } from "./TweetComposer";
import { TWEET_DISCOVERY_ID, TweetFeedRails } from "./TweetFeedRails";
import styles from "./TweetTimeline.module.css";

/** 左边一列推文、右边一栏的排布，详情页也用。 */
export const tweetColumns = styles.columns;

/** 全局与指定话题的公开游标时间线。 */
export interface TweetTimelineProps {
	limit?: number;
	/** 提供标签时只加载该话题，不应用全局筛选。 */
	tag?: string;
	sort?: TweetTimelineSort;
	header?: ReactNode;
	/** 服务端已知的登录态，首帧据此决定给发布框还是登录入口。 */
	isAuthenticated?: boolean;
}

export function TweetTimeline({
	limit,
	tag,
	sort = "latest",
	header,
	isAuthenticated = false,
}: TweetTimelineProps = {}) {
	const qc = useQueryClient();
	const timelineTop = useRef<HTMLDivElement>(null);
	const isLoggedIn = useAuthenticated(isAuthenticated);
	const globalQuery = useTimeline(limit, !tag, sort);
	const topicQuery = useTopicTimeline(tag ?? "", limit);
	const activeQuery = tag ? topicQuery : globalQuery;
	const {
		data,
		error,
		isError,
		isFetching,
		isFetchingNextPage,
		isFetchNextPageError,
		fetchNextPage,
		hasNextPage,
		refetch,
	} = activeQuery;
	// 置顶只在全站「最新」视图顶部单独展示一次，时间顺序里的那条不再重复。
	const showPinned = !tag && sort === "latest";
	const pinned = usePinnedTweet(showPinned).data ?? null;
	const pinnedTweet = showPinned ? pinned : null;
	const tweets = useMemo(
		() =>
			(data?.pages.flatMap((page) => page.data) ?? []).filter(
				(tweet) => tweet.id !== pinnedTweet?.id,
			),
		[data, pinnedTweet?.id],
	);
	const expired =
		!tag &&
		sort === "hot" &&
		error instanceof ApiError &&
		error.code === "TWEET_HOT_CURSOR_EXPIRED";
	const empty = tag
		? { title: "这个话题还没有人说过" }
		: {
				latest: {
					title: "还没有人说话",
					description: isLoggedIn ? "第一条可以由你来。" : "登录以后可以说第一句。",
				},
				hot: { title: "还没有热门的推文", description: "最近 30 天还没有人喜欢或评论。" },
				images: { title: "还没有带图的推文", description: "切到「最新」能看到全部。" },
			}[sort];
	const arrivalRef = useArrival(tweets[0]?.id);

	async function restartHotTimeline() {
		const options = timelineOptions("hot", limit);
		await qc.invalidateQueries({
			queryKey: options.queryKey,
			exact: true,
			refetchType: "none",
		});
		// 旧页保留到新快照首页成功；不能带已失效的游标重试。
		try {
			await qc.fetchInfiniteQuery({ ...options, pages: 1 });
			timelineTop.current?.scrollIntoView({ block: "start" });
		} catch {
			// Query 保留旧页和错误，原位显示重试入口。
		}
	}

	return (
		<div ref={timelineTop} className="scroll-mt-24">
			{header}
			{!tag && (
				<a href={`#${TWEET_DISCOVERY_ID}`} className={styles.discover}>
					浏览作者、话题与图片
				</a>
			)}
			<div className={tag ? styles.single : styles.columns}>
				<section ref={arrivalRef} aria-label="推文时间线" className={styles.feed}>
					{isLoggedIn ? <TweetComposer quickAccess /> : !tag && data && <SignInToTweet />}
					{!data && !isError && (
						<div
							role="status"
							aria-busy="true"
							aria-label="正在加载推文"
							className="flex flex-col gap-4"
						>
							<Shimmer className="h-37.5" />
							<Shimmer className="h-52.5" />
							<Shimmer className="h-82.5" />
						</div>
					)}
					{pinnedTweet && (
						<section aria-label="置顶推文">
							<TweetCard tweet={pinnedTweet} pinned />
						</section>
					)}
					{data && !isError && tweets.length === 0 && !pinnedTweet && (
						<LakeNotice {...empty} />
					)}
					{tweets.map((tweet, index) => {
						const joined = tweets[index - 1]?.author.id === tweet.author.id;
						return (
							<div
								key={tweet.id}
								data-tweet={tweet.id}
								data-joined={joined || undefined}
							>
								<TweetCard tweet={tweet} joined={joined} />
							</div>
						);
					})}
					{isError && (
						<LakeNotice
							title={
								expired
									? "热门榜已更新"
									: isFetchNextPageError
										? "更多推文没加载出来"
										: "推文没加载出来"
							}
							description={
								expired
									? "读过的还在，重新加载可以看最新的热门榜。"
									: "可能是网断了一下。刚才选的都还在。"
							}
							action={
								<WaterButton
									loading={isFetching}
									onClick={() => {
										if (expired) {
											void restartHotTimeline();
										} else if (isFetchNextPageError) {
											void fetchNextPage();
										} else {
											void refetch();
										}
									}}
								>
									{expired ? "重新加载热门榜" : "再试一次"}
								</WaterButton>
							}
						/>
					)}
					{hasNextPage && !isError && (
						<div className={styles.more}>
							<WaterButton
								variant="soft"
								loading={isFetchingNextPage}
								onClick={() => void fetchNextPage()}
								disabled={isFetching && !isFetchingNextPage}
							>
								再往前翻
							</WaterButton>
						</div>
					)}
					{data && !hasNextPage && !isError && tweets.length > 0 && (
						<p className={styles.end}>{ending(tweets, sort, tag)}</p>
					)}
				</section>
				{!tag && <TweetFeedRails />}
			</div>
		</div>
	);
}

/** 按时间排的时间线翻到底，说明最早的一条是什么时候的；热门榜没有先后。 */
function ending(tweets: readonly Tweet[], sort: TweetTimelineSort, tag?: string) {
	const oldest = tweets.at(-1);
	if (!oldest || (!tag && sort === "hot")) return "到底了。";
	// 服务端和浏览器都按站点时区算，月初月末和跨年才不会对不上
	const dateOf = (value: string | number) =>
		formatDate(value, "iso-date", "", SITE_TIME_ZONE).split("-");
	const [year, month] = dateOf(oldest.created_at);
	const sameYear = year === dateOf(Date.now())[0];
	return `到底了，最早的一条是 ${sameYear ? "" : `${year} 年 `}${Number(month)} 月说的。`;
}

function SignInToTweet() {
	return (
		<div className={styles.out}>
			<p>登录以后也能在这里说话。</p>
			<WaterButton onClick={() => useLoginDialogStore.getState().open()}>登录</WaterButton>
		</div>
	);
}

export default TweetTimeline;
