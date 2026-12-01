/** 服务端以分区为单位返回授权后的读数。 */
export type AdminSectionId = "overview" | "content" | "interaction" | "resources" | "management";

/** 仅包含当前会话可见的指标。缺键表示不可用，不能作为零处理。 */
export interface NavigationMetrics {
	counts: Partial<Record<string, number>>;
	pending: Partial<Record<AdminSectionId, number>>;
	draft?: { id: string; title: string };
}

/** 延迟是浏览器到本站导航接口最近一次成功请求的往返时间。 */
export interface AdminNavigationSummary extends NavigationMetrics {
	latencyMs: number;
}
