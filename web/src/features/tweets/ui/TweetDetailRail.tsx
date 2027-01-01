import { formatDateTime, formatRelativeTime, SITE_TIME_ZONE } from "@shared/lib/date";
import { avatarUrl } from "@shared/lib/image-url";
import { Shimmer } from "@shared/ui/lake-page";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Avatar, WaterButton } from "@violet/ui";
import { cn } from "cn";
import { tweetDetailContextOptions } from "../api/detail-context";
import styles from "./TweetTimeline.module.css";

const formatCount = new Intl.NumberFormat("zh-CN");

/** 详情侧栏显示作者的公开推文统计，以及最近直接引用这条推文的公开记录。 */
export function TweetDetailRail({ tweetId, quoteCount }: { tweetId: string; quoteCount: number }) {
	const { data, isError, isFetching, refetch } = useQuery(tweetDetailContextOptions(tweetId));
	const author = data?.author;
	const authorName = author?.display_name.trim() || author?.username;
	const bio = author?.bio.trim();

	return (
		<section
			aria-label="作者与引用"
			// biome-ignore lint/a11y/noNoninteractiveTabindex: 内容比视口高时自己滚，键盘也要能滚
			tabIndex={0}
			className={cn(styles.rail, styles.detailRail)}
		>
			{isError && (
				<div className="flex flex-wrap items-center justify-between gap-2">
					<p role="status" className={styles.quiet}>
						作者和引用没加载出来。
					</p>
					<WaterButton size="sm" loading={isFetching} onClick={() => void refetch()}>
						再试一次
					</WaterButton>
				</div>
			)}
			{!data && !isError && (
				<>
					<p role="status" className="sr-only">
						正在加载推文相关信息
					</p>
					<div aria-busy="true" className="grid gap-9.5">
						<Shimmer className="h-47.5" />
						<Shimmer className="h-22.5" />
					</div>
				</>
			)}
			{author && (
				<section className={styles.author}>
					<Avatar
						src={author.avatar_url ? avatarUrl(author.avatar_url) : undefined}
						name={authorName}
						alt=""
						size={64}
					/>
					<h2>{authorName}</h2>
					<p className={styles.quiet}>@{author.username}</p>
					{bio && <p className="mt-3">{bio}</p>}
					<p className={styles.counts}>
						<span>
							<b>{formatCount.format(author.tweet_count)}</b> 条推文
						</span>
						<span>
							<b>{formatCount.format(author.received_like_count)}</b> 次喜欢
						</span>
					</p>
					<WaterButton asChild variant="soft">
						<Link to="/users/$username" params={{ username: author.username }}>
							看主页
						</Link>
					</WaterButton>
				</section>
			)}
			{data && (
				<section>
					<h3>引用了这条</h3>
					{data.quotes.length === 0 ? (
						<p className={styles.quiet}>还没有人引用。</p>
					) : (
						<ul className={styles.people}>
							{data.quotes.map(({ id, author, content, created_at }) => {
								const name = author.display_name.trim() || author.username;
								return (
									<li key={id}>
										<Link
											to="/tweets/$id"
											params={{ id }}
											className={styles.quote}
										>
											<Avatar
												src={
													author.avatar_url
														? avatarUrl(author.avatar_url)
														: undefined
												}
												name={name}
												alt=""
												size={32}
												imgProps={{ loading: "lazy" }}
											/>
											<span className="min-w-0 flex-1">
												<span className="flex flex-wrap items-baseline gap-x-2">
													<strong>{name}</strong>
													<time
														dateTime={created_at}
														title={formatDateTime(
															created_at,
															"long",
															"",
															SITE_TIME_ZONE,
														)}
														suppressHydrationWarning
														className={styles.quiet}
													>
														{formatRelativeTime(created_at)}
													</time>
												</span>
												<span className="line-clamp-2">
													{content.trim() || "引用推文"}
												</span>
											</span>
										</Link>
									</li>
								);
							})}
						</ul>
					)}
					{data.quotes.length > 0 && quoteCount > data.quotes.length && (
						<p className={cn(styles.quiet, "mt-2 text-sm")}>
							只列出最近 {data.quotes.length} 条，一共{" "}
							{formatCount.format(quoteCount)} 条。
						</p>
					)}
				</section>
			)}
		</section>
	);
}
