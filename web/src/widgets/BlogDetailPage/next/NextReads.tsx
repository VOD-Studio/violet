import { usePosts } from "@features/posts/api/queries";
import type { ChapterContext } from "@features/series/model/types";
import { BLOG_SCOPE, markSharedSource } from "@shared/lib/view-transition";
import { SharedPicture, useWaterside, waterside } from "@shared/ui/waterside";
import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import { useMemo, useRef } from "react";
import styles from "./NextReads.module.css";
import { type NextRead, nextReads } from "./next-reads";

/** 自己和前后两章都占掉以后，还够补两篇。 */
const RECENT = { page: 1, limit: 5 };

export interface NextReadsProps {
	slug: string;
	/** 所属系列和章序，不在系列里为 null；还没取到是 undefined，先不排。 */
	chapter: ChapterContext | null | undefined;
}

/** 文末接着读的两篇，立在水边，滚到了才升起来。 */
export function NextReads({ slug, chapter }: NextReadsProps) {
	const recent = usePosts(RECENT);
	const reads = useMemo(
		() =>
			chapter === undefined || recent.isPending
				? []
				: nextReads(slug, chapter, recent.data?.data ?? []),
		[slug, chapter, recent.isPending, recent.data],
	);
	// 版面先留着，取到以后不会把页脚顶下去
	if (reads.length === 0 && !recent.isPending && chapter !== undefined) return null;
	return (
		<nav aria-label={chapter ? "章节导航" : "接着读"} className={styles.next}>
			{reads.length > 0 && <Shelf key={slug} reads={reads} />}
		</nav>
	);
}

function Shelf({ reads }: { reads: NextRead[] }) {
	const rowRef = useRef<HTMLDivElement>(null);
	const mirrorRef = useRef<HTMLDivElement>(null);
	useWaterside({
		rowRef,
		mirrorRef,
		covers: reads.map(({ slug, cover }) => ({ key: slug, image: cover })),
		arrangement: reads.map(({ slug }) => slug).join(),
		riseOnReach: true,
	});
	return (
		<div ref={rowRef} className={cn(waterside.row, styles.row)}>
			{reads.map((read, index) => (
				<Link
					key={read.slug}
					to="/blog/$slug"
					params={{ slug: read.slug }}
					data-slot={index}
					className={styles.read}
					onClick={() => markSharedSource("cover", read.slug, BLOG_SCOPE)}
				>
					<span className={styles.caption}>
						<small>{read.label}</small>
						<b>{read.title}</b>
					</span>
				</Link>
			))}
			{reads.map((read, index) => (
				<div
					key={read.slug}
					data-cover={read.slug}
					data-slot={index}
					className={cn(waterside.cover, styles.cover)}
				>
					<SharedPicture id={read.slug} title={read.title} src={read.cover} width={600} />
				</div>
			))}
			<div ref={mirrorRef} aria-hidden="true" className={waterside.mirror} />
		</div>
	);
}
