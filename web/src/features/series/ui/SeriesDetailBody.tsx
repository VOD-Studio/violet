import { formatDate } from "@shared/lib/date";
import { BackLink } from "@shared/ui/back-link";
import { Shore, ShoreRow } from "@shared/ui/shore";
import { RackMirrors, waterside } from "@shared/ui/waterside";
import { Link } from "@tanstack/react-router";
import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import { useMemo, useRef } from "react";
import type { SeriesChapter, SeriesDetail } from "../model/types";
import { Book } from "./Book";
import styles from "./SeriesDetailBody.module.css";

const MIRROR_DEPTH = 128;

export interface SeriesDetailBodyProps {
	/** 完整目录，不随列表的筛选缩减。 */
	detail: SeriesDetail;
}

const day = (value: string) => formatDate(value, "long-date", "", "Asia/Shanghai");

/** 一个系列：书立在水里，下面的白岸上是一章一章。 */
export function SeriesDetailBody({ detail }: SeriesDetailBodyProps) {
	const heroRef = useRef<HTMLElement>(null);
	const covers = useMemo(
		() => [{ key: detail.slug, image: detail.cover_image }],
		[detail.slug, detail.cover_image],
	);
	const first =
		detail.root_chapters[0] ??
		detail.sections.find(({ chapters }) => chapters.length > 0)?.chapters[0];
	const sections = detail.sections.length;
	return (
		<>
			<BackLink to="/blog/series" label="全部系列" className={styles.back} />
			<header ref={heroRef} className={styles.hero}>
				<div data-cover={detail.slug} className={cn(waterside.cover, styles.cover)}>
					<Book book={detail} width={232} priority />
				</div>
				<div className={styles.text}>
					<small>
						{sections > 0 && `${sections} 卷，`}
						{detail.chapter_count} 篇
						{detail.latest_chapter_at && `，最近更新 ${day(detail.latest_chapter_at)}`}
					</small>
					<h1>{detail.title}</h1>
					{detail.description && <p>{detail.description}</p>}
					{first ? (
						<WaterButton asChild className={styles.start}>
							<Link to="/blog/$slug" params={{ slug: first.slug }}>
								从第一篇读
							</Link>
						</WaterButton>
					) : (
						<p>目录还在准备。</p>
					)}
				</div>
				<RackMirrors hostRef={heroRef} covers={covers} depth={MIRROR_DEPTH} />
			</header>
			{detail.chapter_count > 0 && (
				<Shore aria-label="目录" className={styles.chapters}>
					{detail.root_chapters.length > 0 && (
						<Chapters chapters={detail.root_chapters} />
					)}
					{detail.sections.map(({ section, chapters }) => (
						<div key={section.id}>
							<h2 className={styles.section}>
								{section.title}
								{chapters.length > 0 && <small>{chapters.length} 篇</small>}
							</h2>
							{chapters.length > 0 ? (
								<Chapters chapters={chapters} />
							) : (
								<p className="text-muted-foreground">这一卷还没有写。</p>
							)}
						</div>
					))}
				</Shore>
			)}
		</>
	);
}

function Chapters({ chapters }: { chapters: readonly SeriesChapter[] }) {
	return (
		<ol>
			{chapters.map((chapter) => (
				<ShoreRow
					key={chapter.post_id}
					cover={chapter.cover_image}
					lead={chapter.chapter_no}
					detail={
						<time dateTime={chapter.published_at}>{day(chapter.published_at)}</time>
					}
				>
					<Link to="/blog/$slug" params={{ slug: chapter.slug }}>
						{chapter.title}
					</Link>
				</ShoreRow>
			))}
		</ol>
	);
}
