import type { PageQuery } from "@shared/api/types";

/** 抓取频率 */
export const SUBSCRIPTION_INTERVALS = ["hourly", "every-6h", "daily", "weekly"] as const;
export type SubscriptionInterval = (typeof SUBSCRIPTION_INTERVALS)[number];

/** 订阅状态 */
export const SUBSCRIPTION_STATUSES = ["active", "paused"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/** 连续失败不等同于暂停：自动暂停的失败源和仍在重试的源均可命中。 */
export interface SubscriptionListQuery extends PageQuery {
	status?: string;
	failing?: boolean;
}

/** 订阅读模型 */
export interface SubscriptionDTO {
	id: string;
	user_id: string;
	feed_url: string;
	title: string;
	source_type: string;
	interval: SubscriptionInterval;
	auto_publish: boolean;
	canonical_override?: string;
	tags: string[];
	status: SubscriptionStatus;
	consecutive_failures: number;
	last_error?: string;
	last_fetched_at?: string;
	next_fetch_at?: string;
	retry_after_until?: string;
	created_at: string;
	updated_at: string;
}

/** 创建订阅请求 */
export interface CreateSubscriptionRequest {
	feed_url: string;
	title?: string;
	interval?: SubscriptionInterval;
	auto_publish?: boolean;
	canonical_override?: string;
	tags?: string[];
}

/** 更新订阅请求（nil 字段不修改） */
export interface UpdateSubscriptionRequest {
	title?: string;
	interval?: SubscriptionInterval;
	auto_publish?: boolean;
	canonical_override?: string;
	tags?: string[];
}

/** 抓取报告（POST /admin/subscriptions/{id}/fetch 返回） */
export interface FetchReportDTO {
	SubscriptionID: string;
	FeedEntryCount: number;
	NewEntries: number;
	Imported: number;
	Failed: number;
	Dead: number;
	Skipped: number;
	SubscriptionError: string;
}

/** interval 中文标签 */
export const intervalLabel = (i: SubscriptionInterval): string => {
	switch (i) {
		case "hourly":
			return "每小时";
		case "every-6h":
			return "每 6 小时";
		case "daily":
			return "每天";
		case "weekly":
			return "每周";
	}
};
