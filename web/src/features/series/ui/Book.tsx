import { SharedPicture } from "@shared/ui/waterside";
import type { SeriesSummary } from "../model/types";
import styles from "./Book.module.css";

export interface BookProps {
	book: Pick<SeriesSummary, "slug" | "title" | "cover_image" | "chapter_count">;
	/** 书封显示多宽，像素。 */
	width: number;
	priority?: boolean;
}

/** 一本书的封面，书名和篇数印在上面。放在带 `data-cover` 的元素里、作为第一个子元素。 */
export function Book({ book, width, priority }: BookProps) {
	return (
		<SharedPicture
			id={book.slug}
			compact
			title={book.title}
			src={book.cover_image}
			width={width}
			priority={priority}
		>
			{/* 旁边的标题已经读过一遍 */}
			<span
				aria-hidden="true"
				data-photo={book.cover_image ? "" : undefined}
				className={styles.jacket}
			>
				<b>{book.title}</b>
				<small>{book.chapter_count} 篇</small>
			</span>
		</SharedPicture>
	);
}
