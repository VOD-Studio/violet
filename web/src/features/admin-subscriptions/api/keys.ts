import type { SubscriptionListQuery } from "../model/types";

/** subscriptionKeys - 订阅管理 query key 工厂 */
export const subscriptionKeys = {
	all: ["subscriptions"] as const,
	list: (query: SubscriptionListQuery) => [...subscriptionKeys.all, "list", query] as const,
	detail: (id: string) => [...subscriptionKeys.all, "detail", id] as const,
};
