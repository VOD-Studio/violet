/** 按服务端站点日期分桶。未授权读取评论时省略 comments，真实零值保留。 */
export interface OverviewDay {
	date: string;
	views: number;
	comments?: number;
	published: number;
	/** 当日公开发布物的标题摘录；总数以 published 为准。 */
	titles: string[];
}

/** 文章状态与同一累计浏览口径下的前三名；只对可读文章的会话返回。 */
export interface OverviewPostTotals {
	total: number;
	draft: number;
	scheduled: number;
	published: number;
	month_new: number;
	top: { id: string; slug: string; title: string; views: number }[];
}

/** 60 个连续自然日按时间升序排列，含今天及 30 天对比所需的完整前期。 */
export interface OverviewData {
	today: string;
	days: OverviewDay[];
	total_views: number;
	/** 未设置目标时不展示里程碑卡。 */
	view_goal?: number;
	posts?: OverviewPostTotals;
}

/** 当前 API 实例的 HTTP 完成请求；无样本为 null，有样本的零毫秒是有效读数。 */
export interface OverviewHttpStatus {
	version: string;
	deployedAt?: string;
	status: "ok" | "degraded" | "unknown";
	lastMs: number | null;
	p95Ms: number | null;
	samples: number;
	hourly: { at: string; p95Ms: number }[];
}
