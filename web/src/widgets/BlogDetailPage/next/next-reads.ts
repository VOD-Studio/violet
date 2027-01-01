import type { Post } from "@entities/post/model/types";
import type { ChapterContext, ChapterNav } from "@features/series/model/types";

/** 文末接着读的一篇。 */
export interface NextRead {
	slug: string;
	title: string;
	cover: string;
	/** 标题上面的一行小字。 */
	label: string;
}

const chapterRead = (chapter: ChapterNav, label: string): NextRead => ({
	slug: chapter.slug,
	title: chapter.title,
	cover: chapter.cover_image,
	label,
});

/** 文末放哪两篇：系列里的前后两章在前，缺的用最近写的补上。`recent` 从新到旧。 */
export function nextReads(
	slug: string,
	chapter: ChapterContext | null,
	recent: readonly Post[],
): NextRead[] {
	const previous = chapter?.prev_chapter;
	const next = chapter?.next_chapter;
	const used = new Set([slug, previous?.slug, next?.slug]);
	const others = recent.filter((post) => !used.has(post.slug));
	const fill = (label: string): NextRead[] => {
		const post = others.shift();
		return post ? [{ slug: post.slug, title: post.title, cover: post.cover_image, label }] : [];
	};
	return [
		...(previous ? [chapterRead(previous, "上一章")] : fill("最近写的")),
		...(next ? [chapterRead(next, "下一章")] : fill("接着看")),
	];
}
