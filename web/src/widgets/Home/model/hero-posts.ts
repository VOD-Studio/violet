import type { Post } from "@entities/post/model/types";

/** 首屏立在水边的封面数。 */
export const HERO_COUNT = 5;

/** 首屏放哪几篇：精选的在前，其次是有封面的，再按发布时间补足。`recent` 从新到旧。 */
export function pickHeroPosts(recent: readonly Post[], featured: readonly Post[]): Post[] {
	const recentIds = new Set(recent.map((post) => post.id));
	const posts = [...recent, ...featured.filter((post) => !recentIds.has(post.id))];
	const rank = (post: Post) => (post.is_featured ? 0 : post.cover_image ? 1 : 2);
	return posts
		.map((post, index) => ({ post, index }))
		.sort((a, b) => rank(a.post) - rank(b.post) || a.index - b.index)
		.slice(0, HERO_COUNT)
		.map(({ post }) => post);
}

/** 标题上面的一行小字：所属系列和第几篇，没有系列时用第一个标签。 */
export function heroKicker({ series, tags }: Pick<Post, "series" | "tags">): string {
	if (series) {
		return series.chapter_no ? `${series.title}，第 ${series.chapter_no} 篇` : series.title;
	}
	return tags[0] ?? "文章";
}

/** 标题在冒号和逗号后面换行，读起来不断词。 */
export const titleParts = (title: string): string[] => title.split(/(?<=[：，])/);
