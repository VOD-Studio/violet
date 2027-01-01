import { TweetCardImages } from "@features/tweets/ui/TweetCardImages";
import TweetContent from "@features/tweets/ui/TweetContent";
import { formatTime, SITE_TIME_ZONE } from "@shared/lib/date";
import { EmojiText } from "@shared/ui/emoji-text";
import { Link } from "@tanstack/react-router";
import type { ComponentProps } from "react";
import { dayLabel, groupByDay } from "../lib/activity-days";
import type { PublicActivity } from "../model/public-profile";
import styles from "./PublicProfile.module.css";

const VERBS: Record<PublicActivity["type"], string> = {
	post: "发表了文章",
	tweet: "发布了推文",
	comment: "评论了",
	annotation: "批注了",
	tweet_comment: "评论了推文",
};

function SourceLink({
	item,
	...props
}: { item: PublicActivity } & Omit<ComponentProps<"a">, "href" | "ref">) {
	const id = item.url.slice(item.url.lastIndexOf("/") + 1);
	return item.type === "tweet" || item.type === "tweet_comment" ? (
		<Link {...props} to="/tweets/$id" params={{ id }} />
	) : (
		<Link {...props} to="/blog/$slug" params={{ slug: id }} />
	);
}

/** 一天一段，每条说做了什么、写了什么，点开是原文。 */
export function PublicActivityFeed({ items }: { items: PublicActivity[] }) {
	return groupByDay(items).map(({ day, items }) => (
		<section key={day} className={styles.day}>
			<h2>
				<time dateTime={day} suppressHydrationWarning>
					{dayLabel(day)}
				</time>
			</h2>
			<ul>
				{items.map((item) => (
					<Entry key={`${item.type}:${item.id}`} item={item} />
				))}
			</ul>
		</section>
	));
}

function Entry({ item }: { item: PublicActivity }) {
	const { title, body, selected_text: quote, cover_image: cover, images } = item;
	const hasPreview = Boolean(quote || body || cover || images.length > 0);
	return (
		<li className={styles.entry}>
			<p className={styles.what}>
				<span>{VERBS[item.type]}</span>
				{/* 引用的推文已经看不到时，标题和正文都是空的，仍要有地方点进去 */}
				{(title || !hasPreview) && <SourceLink item={item}>{title || "看原文"}</SourceLink>}
				<time dateTime={item.created_at}>
					{formatTime(item.created_at, "minute", "", SITE_TIME_ZONE)}
				</time>
			</p>
			{hasPreview && (
				<div className={styles.said}>
					<div className={styles.words}>
						{quote && <blockquote>{quote}</blockquote>}
						{body && (
							<div className={styles.body}>
								{item.type === "tweet" ? (
									<TweetContent content={body} />
								) : (
									<EmojiText text={body} />
								)}
							</div>
						)}
						{images.length > 0 && <TweetCardImages images={images} />}
					</div>
					{cover && <img src={cover} alt="" loading="lazy" className={styles.cover} />}
					{/* 标题已经是链接时，这一块只给鼠标和手指点 */}
					<SourceLink
						item={item}
						aria-label={title ? undefined : "看原文"}
						aria-hidden={title ? true : undefined}
						tabIndex={title ? -1 : undefined}
						className={styles.open}
					/>
				</div>
			)}
		</li>
	);
}
