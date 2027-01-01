import type { PostDetail } from "@entities/post/model/types";
import { RevisionChip } from "@features/posts/ui/RevisionChip";
import type { ChapterContext } from "@features/series/model/types";
import { toAvatarItem } from "@shared/lib/avatar-user";
import { formatDate } from "@shared/lib/date";
import { BackLink } from "@shared/ui/back-link";
import { SharedPicture, useWaterside, waterside } from "@shared/ui/waterside";
import { Link } from "@tanstack/react-router";
import { AvatarGroup } from "@violet/ui";
import { cn } from "cn";
import { useRef } from "react";
import styles from "./ArticleTop.module.css";

const COVER_WIDTH = 860;
const COVER_WIDTHS = [480, 860, 1290, 1720, 2580];

export interface ArticleTopProps {
	post: PostDetail;
	viewCount: number;
	/** 所属系列和章序，不在系列里为 null。 */
	chapter: ChapterContext | null;
}

/** 文章页最上面：标题和作者在左，封面立在水边。 */
export function ArticleTop({ post, viewCount, chapter }: ArticleTopProps) {
	const rowRef = useRef<HTMLDivElement>(null);
	const mirrorRef = useRef<HTMLDivElement>(null);
	useWaterside({
		rowRef,
		mirrorRef,
		covers: [{ key: post.slug, image: post.cover_image }],
		arrangement: post.slug,
	});
	const people = post.author
		? [post.author, ...(post.collaborators ?? [])].map(toAvatarItem)
		: [];
	return (
		<header className={styles.stage}>
			<div className={styles.text}>
				<BackLink to="/blog" label="博客" className="mb-3" history />
				<p className={styles.kicker}>
					{chapter && (
						<Link to="/blog/series/$slug" params={{ slug: chapter.series.slug }}>
							《{chapter.series.title}》
							{chapter.chapter_no > 0 && `第 ${chapter.chapter_no} 章`}
						</Link>
					)}
					{post.tags.length > 0 && <span>{post.tags.join("，")}</span>}
				</p>
				<h1 className={styles.title}>{post.title}</h1>
				<div className={styles.meta}>
					{post.author && (
						<span className="inline-flex items-center gap-2.5">
							<AvatarGroup items={people} size={40} />
							<span className="font-semibold text-foreground">
								{post.author.username}
							</span>
						</span>
					)}
					{(post.published_at || post.edited_at) && (
						<span className="inline-flex items-center gap-1.5">
							{post.published_at &&
								formatDate(post.published_at, "long-date", "", "Asia/Shanghai")}
							{post.edited_at && (
								<RevisionChip post={post} standalone={!post.published_at} />
							)}
						</span>
					)}
					<span>{post.reading_minutes} 分钟读完</span>
					<span>{viewCount} 次阅读</span>
					{post.canonical_url && (
						<a
							href={post.canonical_url}
							target="_blank"
							rel="noopener noreferrer external"
							className="text-primary hover:underline"
						>
							转载自 {sourceHostname(post.canonical_url)}
						</a>
					)}
				</div>
			</div>
			<div ref={rowRef} className={cn(waterside.row, styles.row)}>
				<div
					data-cover={post.slug}
					data-slot={0}
					className={cn(waterside.cover, styles.cover)}
				>
					<SharedPicture
						id={post.slug}
						title={post.excerpt || post.title}
						src={post.cover_image}
						width={COVER_WIDTH}
						widths={COVER_WIDTHS}
						priority
					/>
				</div>
				<div ref={mirrorRef} aria-hidden="true" className={waterside.mirror} />
			</div>
		</header>
	);
}

function sourceHostname(canonicalUrl: string): string {
	try {
		return new URL(canonicalUrl).hostname || canonicalUrl;
	} catch {
		return canonicalUrl;
	}
}
