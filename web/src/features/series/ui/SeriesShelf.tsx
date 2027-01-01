import { formatDate } from "@shared/lib/date";
import { markSharedSource, SERIES_SCOPE } from "@shared/lib/view-transition";
import { RackMirrors, waterside } from "@shared/ui/waterside";
import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import { useMemo, useRef } from "react";
import type { SeriesSummary } from "../model/types";
import { Book } from "./Book";
import styles from "./SeriesShelf.module.css";

const MIRROR_DEPTH = 122;

export interface SeriesShelfProps {
	/** 当前页的系列；篇数是全书的，不随筛选变。 */
	books: readonly SeriesSummary[];
}

/** 一页系列，每本是立在水边的一本书。 */
export function SeriesShelf({ books }: SeriesShelfProps) {
	const hostRef = useRef<HTMLDivElement>(null);
	const covers = useMemo(
		() => books.map(({ slug, cover_image }) => ({ key: slug, image: cover_image })),
		[books],
	);
	return (
		<div ref={hostRef} className={styles.shelf}>
			{books.map((book, index) => (
				<article key={book.id} className={styles.book}>
					<div data-cover={book.slug} className={cn(waterside.cover, styles.cover)}>
						<Book book={book} width={196} priority={index < 2} />
					</div>
					<div className={styles.text}>
						<small>
							{book.chapter_count > 0 ? `${book.chapter_count} 篇` : "还没有章节"}
							{book.latest_chapter_at &&
								`，最近 ${formatDate(book.latest_chapter_at, "long-date", "", "Asia/Shanghai")}`}
						</small>
						<h2>
							<Link
								to="/blog/series/$slug"
								params={{ slug: book.slug }}
								onClick={() => markSharedSource("cover", book.slug, SERIES_SCOPE)}
							>
								{book.title}
							</Link>
						</h2>
						{book.description && <p>{book.description}</p>}
					</div>
				</article>
			))}
			<RackMirrors hostRef={hostRef} covers={covers} depth={MIRROR_DEPTH} />
		</div>
	);
}
