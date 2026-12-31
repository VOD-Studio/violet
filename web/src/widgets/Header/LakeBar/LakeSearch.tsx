import { searchGalleriesOptions, usePublishedGalleries } from "@entities/gallery/api/queries";
import { searchPostsOptions, usePosts } from "@features/posts/api/queries";
import { searchTweetsOptions, useTimeline } from "@features/tweets/api/queries";
import { formatDate, formatRelativeTime } from "@shared/lib/date";
import { contentImageUrl } from "@shared/lib/image-url";
import { EmojiText } from "@shared/ui/emoji-text";
import { CroppedImage } from "@shared/ui/image-cropper/CroppedImage";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Skeleton, WaterButton } from "@violet/ui";
import { cn } from "cn";
import { type ReactNode, useEffect, useState } from "react";
import styles from "./LakeBar.module.css";

const LIMITS = { posts: 5, tweets: 2, galleries: 4 };
/** 一个字能搜到的太多，等第二个字再搜。 */
const MIN_LENGTH = 2;
const DEBOUNCE = 180;
/** 命中处前面留几个字。 */
const LEAD_IN = 8;

/** 把命中的字标出来。 */
function Marked({ text, query }: { text: string; query: string }) {
	const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
	if (at < 0) return text;
	return (
		<>
			{text.slice(0, at)}
			<mark>{text.slice(at, at + query.length)}</mark>
			{text.slice(at + query.length)}
		</>
	);
}

/** 从命中处附近开始显示。 */
const excerptAround = (text: string, query: string) => {
	const at = text.toLowerCase().indexOf(query.toLowerCase());
	return query && at > LEAD_IN ? text.slice(at - LEAD_IN) : text;
};

function useDebounced(value: string) {
	const [settled, setSettled] = useState(value);
	useEffect(() => {
		const timer = window.setTimeout(() => setSettled(value), DEBOUNCE);
		return () => window.clearTimeout(timer);
	}, [value]);
	return settled;
}

export interface LakeSearchProps {
	query: string;
	onNavigate: () => void;
}

/** 搜索结果：文章、推文和图集一起搜，还没输入时是各自最新的几条。 */
export function LakeSearch({ query, onNavigate }: LakeSearchProps) {
	const typed = useDebounced(query.trim());
	const keyword = typed.length >= MIN_LENGTH ? typed : "";
	const searching = keyword !== "";
	const keep = { placeholderData: keepPreviousData };
	const recentPosts = usePosts({ limit: LIMITS.posts, sort: "latest" });
	const recentTweets = useTimeline(3);
	const recentGalleries = usePublishedGalleries({ limit: 5 });
	const foundPosts = useQuery({ ...searchPostsOptions(keyword), ...keep });
	const foundTweets = useQuery({ ...searchTweetsOptions(keyword, LIMITS.tweets), ...keep });
	const foundGalleries = useQuery({
		...searchGalleriesOptions(keyword, LIMITS.galleries),
		...keep,
	});

	const queries = searching
		? [foundPosts, foundTweets, foundGalleries]
		: [recentPosts, recentTweets, recentGalleries];
	const posts = (searching ? foundPosts.data?.data : recentPosts.data?.data)?.slice(
		0,
		LIMITS.posts,
	);
	const tweets = (
		searching
			? foundTweets.data?.data
			: recentTweets.data?.pages.flatMap((page) => page.data ?? [])
	)
		?.filter((tweet) => tweet.content)
		.slice(0, LIMITS.tweets);
	const galleries = (searching ? foundGalleries.data : recentGalleries.data?.data)
		?.filter((gallery) => gallery.items.length > 0)
		.slice(0, LIMITS.galleries);

	const failed = queries.some((item) => item.isError);
	const empty = !posts?.length && !tweets?.length && !galleries?.length;
	if (empty) {
		if (queries.some((item) => item.isPending)) {
			return (
				<div aria-busy="true" className={cn(styles.results, "space-y-3")}>
					<Skeleton className="h-11 rounded-2xl" />
					<Skeleton className="h-11 rounded-2xl" />
					<Skeleton className="h-11 rounded-2xl" />
				</div>
			);
		}
		return (
			<div role="status" className={cn(styles.results, styles.nothing)}>
				{failed ? (
					<>
						<p className="mb-3">没搜成。</p>
						<WaterButton
							variant="soft"
							size="sm"
							onClick={() => {
								for (const item of queries) if (item.isError) void item.refetch();
							}}
						>
							再试一次
						</WaterButton>
					</>
				) : searching ? (
					`没找到“${keyword}”，换个词试试`
				) : (
					"站里还没有内容。"
				)}
			</div>
		);
	}

	const side: ReactNode[] = [];
	if (tweets?.length) {
		side.push(
			<section key="tweets">
				<h3>推文</h3>
				{tweets.map((tweet) => {
					const text = excerptAround(tweet.content, keyword);
					return (
						<Link
							key={tweet.id}
							to="/tweets/$id"
							params={{ id: tweet.id }}
							data-result=""
							className={styles.tweet}
							onClick={onNavigate}
						>
							<span className="line-clamp-2">
								{searching ? (
									<Marked text={text} query={keyword} />
								) : (
									<EmojiText text={text} emote={tweet.emote} />
								)}
							</span>
							<small>{formatRelativeTime(tweet.created_at)}</small>
						</Link>
					);
				})}
			</section>,
		);
	}
	if (galleries?.length) {
		side.push(
			<section key="galleries">
				<h3>图集</h3>
				<div className={styles.albums}>
					{galleries.map((gallery) => (
						<Link
							key={gallery.id}
							to="/galleries/$slug"
							params={{ slug: gallery.slug }}
							data-result=""
							title={gallery.title}
							aria-label={gallery.title}
							onClick={onNavigate}
						>
							<img
								src={contentImageUrl(gallery.items[0].url, { width: 200 })}
								alt=""
							/>
						</Link>
					))}
				</div>
			</section>,
		);
	}

	return (
		<div className={cn(styles.results, posts?.length && side.length > 0 && styles.two)}>
			{posts && posts.length > 0 && (
				<section>
					<h3>{searching ? "文章" : "最近的文章"}</h3>
					{posts.map((post) => (
						<Link
							key={post.id}
							to="/blog/$slug"
							params={{ slug: post.slug }}
							data-result="post"
							className={styles.post}
							onClick={onNavigate}
						>
							{post.cover_image ? (
								<CroppedImage
									fillContainer
									src={post.cover_image}
									width={64}
									className={styles.cover}
								/>
							) : (
								<span className={styles.cover} />
							)}
							<span className="min-w-0 flex-1">
								<b>
									<Marked text={post.title} query={keyword} />
								</b>
								<small>
									{[
										post.tags[0],
										post.published_at &&
											formatDate(post.published_at, "long-month-day"),
									]
										.filter(Boolean)
										.join("，")}
								</small>
							</span>
						</Link>
					))}
				</section>
			)}
			{side.length > 0 && <div>{side}</div>}
		</div>
	);
}
