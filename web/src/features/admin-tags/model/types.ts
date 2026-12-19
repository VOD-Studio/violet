import type { Tag } from "@entities/tag/model/types";

/** 用量视图：使用中指至少关联一篇已发布文章或一则已发布手记。 */
export type TagUsageView = "all" | "in_use" | "idle";

/** 后台标签行。计数只含公开内容，与前台按标签筛选的结果一致。 */
export interface TagUsage extends Tag {
	post_count: number;
	note_count: number;
	/** 话题文本与标签名（小写）相同的公开推文数；同名话题不是标签关联。 */
	topic_tweet_count: number;
	in_use: boolean;
	/** 关联文章与手记中最近一次发布时间。 */
	last_published_at: string | null;
}

export interface TagUsageCounts {
	all: number;
	in_use: number;
	idle: number;
}

export interface TagUsageQuery {
	keyword?: string;
	usage?: TagUsageView;
}
