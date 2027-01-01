import type { Post } from "@entities/post/model/types";
import { getDisplayName } from "@entities/user/model/display-name";
import { formatDate } from "@shared/lib/date";
import { BLOG_SCOPE, markSharedSource } from "@shared/lib/view-transition";
import { RackMirrors, SharedPicture, waterside } from "@shared/ui/waterside";
import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import { useMemo, useRef } from "react";
import styles from "./PostRacks.module.css";

/** 最大的一张显示宽度，窄的几张由浏览器按实际宽度挑小图。 */
const COVER_WIDTH = 700;
const MIRROR_DEPTH = 130;

export interface PostRacksProps {
	posts: readonly Post[];
	/** 第一页：精选的那篇提到最前，写上摘要。 */
	lead: boolean;
}

/** 一页文章，封面一排排立在水边，滚到哪排哪排升起来。 */
export function PostRacks({ posts, lead }: PostRacksProps) {
	const hostRef = useRef<HTMLDivElement>(null);
	const featured = lead ? posts.find((post) => post.is_featured) : undefined;
	const ordered = useMemo(
		() => (featured ? [featured, ...posts.filter((post) => post !== featured)] : posts),
		[posts, featured],
	);
	const covers = useMemo(
		() => ordered.map(({ slug, cover_image }) => ({ key: slug, image: cover_image })),
		[ordered],
	);
	return (
		<div ref={hostRef} data-lead={lead || undefined} className={styles.racks}>
			{ordered.map((post, index) => (
				<PostCard
					key={post.id}
					post={post}
					featured={post === featured}
					priority={index < 2}
				/>
			))}
			<RackMirrors hostRef={hostRef} covers={covers} depth={MIRROR_DEPTH} />
		</div>
	);
}

interface PostCardProps {
	post: Post;
	featured: boolean;
	priority: boolean;
}

function PostCard({ post, featured, priority }: PostCardProps) {
	return (
		<article data-featured={featured || undefined} className={styles.post}>
			<div className={styles.caption}>
				<p className={styles.meta}>
					{post.tags[0] && <span>{post.tags[0]}</span>}
					<time dateTime={post.published_at}>
						{formatDate(post.published_at, "long-date", "", "Asia/Shanghai")}
					</time>
					<span>{post.canonical_url ? "转载" : "原创"}</span>
					{featured && (
						<>
							{post.author && <span>{getDisplayName(post.author)}</span>}
							<span>{post.view_count} 次阅读</span>
							<span className={styles.badge}>精选</span>
						</>
					)}
				</p>
				<h2 className={styles.title}>
					<Link
						to="/blog/$slug"
						params={{ slug: post.slug }}
						onClick={() => markSharedSource("cover", post.slug, BLOG_SCOPE)}
					>
						{post.title}
					</Link>
				</h2>
				{featured && post.excerpt && <p className={styles.excerpt}>{post.excerpt}</p>}
			</div>
			<div data-cover={post.slug} className={cn(waterside.cover, styles.cover)}>
				<SharedPicture
					id={post.slug}
					title={featured ? "" : post.excerpt}
					src={post.cover_image}
					width={COVER_WIDTH}
					priority={priority}
				/>
			</div>
		</article>
	);
}
