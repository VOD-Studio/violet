/** 后台推文列表的分组：已隐藏的单独成组，其余分组都只含未隐藏的推文。 */
export type AdminTweetTab = "all" | "mine" | "others" | "hidden" | "external";

/** 各分组数量，遵循关键词。 */
export interface AdminTweetCounts {
	all: number;
	mine: number;
	others: number;
	hidden: number;
	external: number;
}

export interface AdminTweetQuery {
	tab: AdminTweetTab;
	keyword?: string;
}

/** 批量操作实际生效的条数。 */
export interface TweetBulkResult {
	affected: number;
}
