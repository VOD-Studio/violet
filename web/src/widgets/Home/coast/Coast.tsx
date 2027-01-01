import type { Post } from "@entities/post/model/types";
import type { Tweet } from "@entities/tweet/model/types";
import { BotBadge } from "@features/tweets/ui/BotBadge";
import type { PagedResponse } from "@shared/api/types";
import { formatRelativeTime } from "@shared/lib/date";
import { avatarUrl, contentImageUrl } from "@shared/lib/image-url";
import { BLOG_SCOPE, markSharedSource } from "@shared/lib/view-transition";
import { columnPath } from "@shared/lib/water/water-path";
import { EmojiText } from "@shared/ui/emoji-text";
import { Shore } from "@shared/ui/shore";
import { SharedPicture } from "@shared/ui/waterside";
import type { UseQueryResult } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Avatar, Skeleton, WaterButton } from "@violet/ui";
import { cn } from "cn";
import { useEffect, useLayoutEffect, useRef } from "react";
import { groupTweets, homeDate, tweetText } from "../model/display";
import { LoadFailed } from "../ui/LoadFailed";
import styles from "./Coast.module.css";

const RECENT_COUNT = 7;
/** 同一篇也会立在首屏，转场时认列表里的缩略图。 */
const SHARED_INSTANCE = "coast";
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export interface CoastProps {
	posts: UseQueryResult<PagedResponse<Post>>;
	tweets: Pick<UseQueryResult<Tweet[]>, "data" | "isError" | "isFetching"> & {
		refetch: () => Promise<unknown>;
	};
}

/** 岸上是最近写的文章，水里是随口说的话。 */
export function Coast({ posts, tweets }: CoastProps) {
	return (
		<div className={styles.coast}>
			<Recent posts={posts} />
			<Murmurs tweets={tweets} />
		</div>
	);
}

/** 岸上一行一篇，指到哪篇水就漫到哪篇。 */
function Recent({ posts }: Pick<CoastProps, "posts">) {
	const recent = posts.data?.data.slice(0, RECENT_COUNT);
	const total = posts.data?.pagination?.total ?? 0;

	return (
		<Shore
			aria-labelledby="home-recent"
			className={styles.shore}
			revision={recent?.map((post) => post.id).join()}
		>
			<h2 id="home-recent" className={styles.heading}>
				最近写的
			</h2>
			{posts.isError && !recent ? (
				<LoadFailed
					what="文章"
					retrying={posts.isFetching}
					onRetry={() => void posts.refetch()}
				/>
			) : !recent ? (
				<div aria-busy="true" className={styles.posts}>
					{Array.from({ length: RECENT_COUNT }, (_, index) => (
						<div key={index} className={styles.post}>
							<span className="flex-1 space-y-2.5">
								<Skeleton className="h-5 w-2/3" />
								<Skeleton className="h-4 w-1/2" />
							</span>
						</div>
					))}
				</div>
			) : recent.length === 0 ? (
				<p className="py-6 text-muted-foreground">还没有文章。</p>
			) : (
				<ul className={styles.posts}>
					{recent.map((post) => (
						<li key={post.id}>
							<Link
								to="/blog/$slug"
								params={{ slug: post.slug }}
								data-shore-row=""
								data-shore-cover={post.cover_image}
								className={styles.post}
								onClick={() =>
									markSharedSource(
										"cover",
										post.slug,
										BLOG_SCOPE,
										SHARED_INSTANCE,
									)
								}
							>
								<span className={styles.thumb}>
									<SharedPicture
										id={post.slug}
										instance={SHARED_INSTANCE}
										compact
										title={post.title}
										src={post.cover_image}
										width={96}
									/>
								</span>
								<span className="min-w-0 flex-1">
									<b className={styles.title}>{post.title}</b>
									{post.excerpt && (
										<span className={styles.excerpt}>{post.excerpt}</span>
									)}
								</span>
								<time dateTime={post.published_at} className={styles.date}>
									{homeDate(post.published_at)}
								</time>
							</Link>
						</li>
					))}
				</ul>
			)}
			{total > 0 && (
				<WaterButton asChild variant="soft">
					<Link to="/blog">全部 {total} 篇</Link>
				</WaterButton>
			)}
		</Shore>
	);
}

function Murmurs({ tweets }: Pick<CoastProps, "tweets">) {
	return (
		<section aria-labelledby="home-murmurs" className={styles.murmurs}>
			<h2 id="home-murmurs" className={cn(styles.heading, "mb-5")}>
				随口说的
			</h2>
			{tweets.isError && !tweets.data ? (
				<LoadFailed
					what="推文"
					retrying={tweets.isFetching}
					onRetry={() => void tweets.refetch()}
				/>
			) : !tweets.data ? (
				<div aria-busy="true" className="space-y-1.5 pl-13">
					<Skeleton className="h-28 rounded-[20px]" />
					<Skeleton className="h-28 rounded-[20px]" />
				</div>
			) : tweets.data.length === 0 ? (
				<p className="text-muted-foreground">还没说过什么。</p>
			) : (
				<div className="space-y-4">
					{groupTweets(tweets.data).map((group) => (
						<Talk key={group[0].id} tweets={group} />
					))}
				</div>
			)}
			<div className={styles.actions}>
				<WaterButton asChild>
					<Link to="/chat">去大厅聊聊</Link>
				</WaterButton>
				<WaterButton asChild variant="soft">
					<Link to="/tweets">更多推文</Link>
				</WaterButton>
			</div>
		</section>
	);
}

/** 同一个人连着说的几句，气泡融成一整块。 */
function Talk({ tweets }: { tweets: Tweet[] }) {
	const hostRef = useRef<HTMLDivElement>(null);
	const pathRef = useRef<SVGPathElement>(null);
	const { author } = tweets[0];

	useIsomorphicLayoutEffect(() => {
		const host = hostRef.current;
		if (!host) return;
		const draw = () => {
			const bubbles = [...host.querySelectorAll<HTMLElement>("[data-bubble]")];
			const radius = 20;
			pathRef.current?.setAttribute(
				"d",
				columnPath(
					bubbles.map((bubble, index) => ({
						x: bubble.offsetLeft,
						y: bubble.offsetTop,
						width: bubble.offsetWidth,
						height: bubble.offsetHeight,
						radius,
						// 挨着头像的一角尖一点
						corners:
							index === bubbles.length - 1 ? [radius, radius, radius, 5] : undefined,
					})),
					[2, 2],
				),
			);
			host.toggleAttribute("data-drawn", true);
		};
		draw();
		const resized = new ResizeObserver(draw);
		resized.observe(host);
		return () => resized.disconnect();
	}, []);

	return (
		<div ref={hostRef} className={styles.talk}>
			<svg aria-hidden="true" className={styles.skin}>
				<path ref={pathRef} />
			</svg>
			<Avatar
				alt=""
				name={author.username}
				src={avatarUrl(author.avatar_url, author.username)}
				className={styles.avatar}
			/>
			{tweets.map((tweet, index) => (
				<Link
					key={tweet.id}
					to="/tweets/$id"
					params={{ id: tweet.id }}
					data-bubble=""
					className={styles.bubble}
				>
					{index === 0 && (
						<span className="flex items-center gap-2 font-semibold text-primary text-sm leading-normal">
							{author.username}
							<BotBadge show={author.is_bot} />
						</span>
					)}
					<EmojiText
						text={tweetText(tweet)}
						emote={tweet.emote}
						className="line-clamp-6 whitespace-pre-wrap wrap-anywhere"
					/>
					{tweet.images.length > 0 && (
						<span className="mt-2 flex gap-1.5">
							{tweet.images.map((image) => (
								<img
									key={image.url}
									src={contentImageUrl(image.url, { width: 200 })}
									alt=""
									loading="lazy"
									className="h-18 min-w-0 flex-1 rounded-xl object-cover"
								/>
							))}
						</span>
					)}
					<time
						dateTime={tweet.created_at}
						suppressHydrationWarning
						className="mt-1 block text-[0.8125rem] text-muted-foreground"
					>
						{formatRelativeTime(tweet.created_at)}
					</time>
				</Link>
			))}
		</div>
	);
}
