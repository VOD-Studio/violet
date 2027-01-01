import { useTweetSidebar } from "@features/tweets/api/queries";
import { avatarUrl, contentImageUrl } from "@shared/lib/image-url";
import { Shimmer } from "@shared/ui/lake-page";
import { Link } from "@tanstack/react-router";
import { Avatar, WaterButton } from "@violet/ui";
import styles from "./TweetTimeline.module.css";

export const TWEET_DISCOVERY_ID = "tweet-discovery";

/** 发现侧栏使用独立的全站统计，不随当前筛选或分页变动。 */
export function TweetFeedRails() {
	const { data, isError, isFetching, refetch } = useTweetSidebar();
	return (
		<aside
			id={TWEET_DISCOVERY_ID}
			aria-labelledby={`${TWEET_DISCOVERY_ID}-heading`}
			tabIndex={-1}
			className={styles.rail}
		>
			<h2 id={`${TWEET_DISCOVERY_ID}-heading`} className="sr-only">
				发现推文
			</h2>
			{isError && (
				<div className="flex flex-wrap items-center justify-between gap-2">
					<p role="status" className={styles.quiet}>
						右边这些没加载出来。
					</p>
					<WaterButton size="sm" loading={isFetching} onClick={() => void refetch()}>
						再试一次
					</WaterButton>
				</div>
			)}
			{!data && !isError && (
				<div
					role="status"
					aria-label="正在加载发现内容"
					aria-busy="true"
					className="grid gap-9.5"
				>
					<Shimmer className="h-37.5" />
					<Shimmer className="h-22.5" />
					<Shimmer className="h-50" />
				</div>
			)}
			{data && (
				<>
					<section>
						<h3>最近在说话的</h3>
						{data.authors.length > 0 ? (
							<ul className={styles.people}>
								{data.authors.map((author) => {
									const name = author.display_name || author.username;
									return (
										<li key={author.id}>
											<Link
												to="/users/$username"
												params={{ username: author.username }}
												aria-label={`${name} ${author.count} 条`}
												className={styles.person}
											>
												<Avatar
													src={
														author.avatar_url
															? avatarUrl(author.avatar_url)
															: undefined
													}
													name={name}
													alt=""
													size={40}
													imgProps={{ loading: "lazy" }}
												/>
												<b>{name}</b>
												<small>{author.count} 条</small>
											</Link>
										</li>
									);
								})}
							</ul>
						) : (
							<p className={styles.quiet}>最近 30 天没有人发过。</p>
						)}
					</section>
					<section>
						<h3>话题</h3>
						{data.topics.length > 0 ? (
							<ul className={styles.topics}>
								{data.topics.map(({ tag, count }) => (
									<li key={tag} className="min-w-0">
										<Link
											to="/tweets/topics/$tag"
											params={{ tag }}
											aria-label={`#${tag}# ${count} 条`}
											className={styles.topic}
										>
											<span>#{tag}#</span>
											<small>{count}</small>
										</Link>
									</li>
								))}
							</ul>
						) : (
							<p className={styles.quiet}>最近 30 天没有话题。</p>
						)}
					</section>
					<section>
						<h3>最近的图</h3>
						{data.images.length > 0 ? (
							<ul className={styles.photos}>
								{data.images.map((photo) => (
									<li key={`${photo.tweet_id}:${photo.index}`}>
										<Link
											to="/tweets/$id"
											params={{ id: photo.tweet_id }}
											search={
												photo.index === 0 ? {} : { image: photo.index + 1 }
											}
											aria-label={`查看第 ${photo.index + 1} 张图片所在的推文`}
											className={styles.photo}
										>
											<img
												src={contentImageUrl(photo.url, { width: 320 })}
												alt=""
												width={photo.width ?? undefined}
												height={photo.height ?? undefined}
												loading="lazy"
											/>
										</Link>
									</li>
								))}
							</ul>
						) : (
							<p className={styles.quiet}>还没有图。</p>
						)}
					</section>
				</>
			)}
		</aside>
	);
}
