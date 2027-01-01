import { formatRelativeTime } from "@shared/lib/date";
import { WaterNeck } from "@shared/ui/water-neck";
import { Avatar } from "@violet/ui";
import { cn } from "cn";
import type { ReactNode } from "react";
import { siteHost } from "../lib/site-host";
import type { FriendLinkPublicDTO } from "../model/types";
import styles from "./Friends.module.css";

export interface FriendCardProps {
	link: Pick<
		FriendLinkPublicDTO,
		| "name"
		| "url"
		| "avatar_url"
		| "description"
		| "site_status"
		| "feed_status"
		| "latest_title"
		| "latest_url"
		| "latest_published_at"
	>;
	/** 朋友不多时的大卡。 */
	large?: boolean;
	/** 申请表旁边的样子，不能点。 */
	preview?: boolean;
}

/** 一位朋友：头像在左，右边一块说他是谁，下面融着一块最近写的。站点和文章是两个出口。 */
export function FriendCard({ link, large = false, preview = false }: FriendCardProps) {
	const down = link.site_status === "down";
	return (
		<article
			className={cn(styles.card, large && styles.large, down && styles.down)}
			inert={preview || undefined}
		>
			<Avatar
				src={link.avatar_url || undefined}
				name={link.name}
				alt=""
				size={96}
				className={styles.avatar}
				imgProps={{ loading: "lazy", referrerPolicy: "no-referrer" }}
			/>
			<div className={cn(styles.bubble, styles.who)}>
				<h2>
					<a href={link.url} target="_blank" rel="noopener noreferrer">
						{link.name}
					</a>
				</h2>
				<p className={styles.host}>{siteHost(link.url)}</p>
				<p className={styles.about}>{link.description || "这位朋友还没有填写简介。"}</p>
			</div>
			{link.latest_url && (
				<Below>
					<p className={styles.when}>
						{link.latest_published_at ? (
							<time
								dateTime={link.latest_published_at}
								title={link.latest_published_at}
								suppressHydrationWarning
							>
								{formatRelativeTime(link.latest_published_at)}写了
							</time>
						) : (
							"最近写了"
						)}
					</p>
					<a
						href={link.latest_url}
						target="_blank"
						rel="noopener noreferrer"
						title={link.latest_title}
						className={styles.latest}
					>
						{link.latest_title}
					</a>
				</Below>
			)}
			{down ? (
				<Below>
					<p className={styles.note}>现在打不开，隔天再敲敲门</p>
				</Below>
			) : (
				link.feed_status === "error" &&
				!link.latest_url && (
					<Below>
						<p className={styles.note}>订阅这会儿读不出来</p>
					</Below>
				)
			)}
		</article>
	);
}

/** 融在上一块下面的小气泡。 */
function Below({ children }: { children: ReactNode }) {
	return (
		<div className={cn(styles.bubble, styles.below)}>
			<WaterNeck radius={24} gap={5} className={styles.neck} />
			{children}
		</div>
	);
}
