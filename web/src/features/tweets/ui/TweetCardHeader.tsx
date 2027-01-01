import type { TweetAuthor } from "@entities/tweet/model/types";
import { formatDateTime, formatRelativeTime, SITE_TIME_ZONE } from "@shared/lib/date";
import { avatarUrl } from "@shared/lib/image-url";
import {
	markSharedSource,
	TWEET_AUTHOR_SCOPE,
	useSharedElement,
} from "@shared/lib/view-transition";
import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import type { ReactNode } from "react";
import { BotBadge } from "./BotBadge";
import styles from "./TweetCard.module.css";

/** 本站作者、发布时间及可选管理菜单。 */
export interface TweetCardHeaderProps {
	/** 本站作者资料。 */
	author: TweetAuthor;
	/** 详情页的本站推文标识。 */
	tweetId: string;
	/** 推文创建时间。 */
	createdAt: string;
	/** 详情卡在底部展示完整时间。 */
	isDetail?: boolean;
	/** 缺省时不显示管理菜单，权限由调用方判定。 */
	actionsSlot?: ReactNode;
}

/** 复用推文包的作者布局，所有作者与时间链接留在本站。 */
export function TweetCardHeader({
	author,
	tweetId,
	createdAt,
	isDetail = false,
	actionsSlot,
}: TweetCardHeaderProps) {
	// 同一作者的多条推文各有头像，用推文 id 指定被点击的那一个。
	const shared = useSharedElement({ name: "avatar", id: author.id, instance: tweetId });
	return (
		<header className={cn("v-tweet__header", styles.header)}>
			<div className="v-tweet__identity">
				<Link
					to="/users/$username"
					params={{ username: author.username }}
					onClick={(event) => {
						event.stopPropagation();
						markSharedSource("avatar", author.id, TWEET_AUTHOR_SCOPE, tweetId);
					}}
					className="v-tweet__avatar-link"
					aria-label={`${author.username} 的个人主页`}
				>
					<img
						src={avatarUrl(author.avatar_url, author.username)}
						alt=""
						loading="lazy"
						className={cn("v-tweet__avatar", shared.className)}
						style={shared.style}
					/>
				</Link>
				<div className="v-tweet__author">
					<div className="v-tweet__name-row">
						<Link
							to="/users/$username"
							params={{ username: author.username }}
							onClick={(event) => event.stopPropagation()}
							className="v-tweet__name truncate"
						>
							{author.username}
						</Link>
						<BotBadge show={author.is_bot} />
					</div>
					{isDetail ? (
						<span className="v-tweet__handle">@{author.username}</span>
					) : (
						<Link
							to="/tweets/$id"
							params={{ id: tweetId }}
							onClick={(event) => event.stopPropagation()}
							className="v-tweet__handle"
						>
							<time
								dateTime={createdAt}
								title={formatDateTime(createdAt, "long", "", SITE_TIME_ZONE)}
								suppressHydrationWarning
							>
								{formatRelativeTime(new Date(createdAt))}
							</time>
						</Link>
					)}
				</div>
			</div>
			{actionsSlot}
		</header>
	);
}
