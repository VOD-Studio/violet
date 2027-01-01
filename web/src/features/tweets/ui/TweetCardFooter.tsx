import type { Tweet } from "@entities/tweet/model/types";
import { formatDateTime, SITE_TIME_ZONE } from "@shared/lib/date";
import { AffectionHeart } from "@shared/ui/affection-heart";
import { Link } from "@tanstack/react-router";
import { Eye, MessageCircle, Repeat2, Share } from "lucide-react";
import type { MouseEventHandler } from "react";
import styles from "./TweetCard.module.css";

/** 仅提供本站互动，不包含 X 原站操作。 */
export interface TweetCardFooterProps {
	/** 本站推文及互动计数。 */
	tweet: Tweet;
	/** 详情卡先展示发布时间与浏览次数，再展示互动入口。 */
	isDetail: boolean;
	/** 点赞请求未完成时禁止重复操作。 */
	isLikePending: boolean;
	/** 只有服务端确认点赞后才播放成功反馈。 */
	likeFeedback: boolean;
	/** 本站点赞操作。 */
	onLike: MouseEventHandler<HTMLButtonElement>;
	/** 打开引用编辑器。 */
	onQuote: MouseEventHandler<HTMLButtonElement>;
	/** 打开聊天分享入口。 */
	onShare: MouseEventHandler<HTMLButtonElement>;
}

/** 只执行本站互动，不生成 X 意图链接。 */
export function TweetCardFooter({
	tweet,
	isDetail,
	isLikePending,
	likeFeedback,
	onLike,
	onQuote,
	onShare,
}: TweetCardFooterProps) {
	return (
		<>
			{isDetail && (
				<p className={styles.stamp}>
					<time dateTime={tweet.created_at}>
						{formatDateTime(tweet.created_at, "long", "", SITE_TIME_ZONE)}
					</time>
					<span>{tweet.view_count} 次浏览</span>
				</p>
			)}
			<footer className={styles.actions}>
				<Link
					to="/tweets/$id"
					params={{ id: tweet.id }}
					search={isDetail ? true : undefined}
					hash="comments"
					hashScrollIntoView={{ block: "nearest" }}
					aria-label={`查看评论（${tweet.comment_count}）`}
					onClick={(event) => event.stopPropagation()}
					className={styles.action}
				>
					<MessageCircle aria-hidden="true" />
					{tweet.comment_count}
				</Link>
				<button
					type="button"
					data-testid="quote-button"
					aria-label={`引用推文（${tweet.quote_count}）`}
					onClick={onQuote}
					className={styles.action}
				>
					<Repeat2 aria-hidden="true" />
					{tweet.quote_count}
				</button>
				<button
					type="button"
					data-testid="like-button"
					aria-label={`${tweet.is_liked ? "取消点赞" : "点赞推文"}（${tweet.like_count}）`}
					aria-pressed={tweet.is_liked}
					aria-busy={isLikePending || undefined}
					onClick={isLikePending ? undefined : onLike}
					className={styles.action}
				>
					<AffectionHeart
						selected={tweet.is_liked}
						feedback={likeFeedback ? 1 : 0}
						pulse={false}
					/>
					{tweet.like_count}
				</button>
				{!isDetail && (
					<span className={styles.action}>
						<Eye aria-hidden="true" />
						<span className="sr-only">浏览 </span>
						{tweet.view_count}
					</span>
				)}
				<button
					type="button"
					data-testid="share-button"
					aria-label="分享推文"
					onClick={onShare}
					className={styles.action}
				>
					<Share aria-hidden="true" />
				</button>
			</footer>
		</>
	);
}
