import { SubscriptionsAdminPage } from "@features/admin-subscriptions/ui/SubscriptionsAdminPage";
import { createFileRoute } from "@tanstack/react-router";

/** 筛选：正常、出错、已暂停；旧链接里的 active 视同正常 */
type SubscriptionFilter = "ok" | "failing" | "paused";

/** /admin/subscriptions - 转载订阅：站点从哪些 RSS／Atom 源抓文章。页面主体在 features/admin-subscriptions。 */
export const Route = createFileRoute("/admin/subscriptions")({
	validateSearch: ({ filter }: Record<string, unknown>): { filter?: SubscriptionFilter } => {
		if (filter === "active") return { filter: "ok" };
		return filter === "ok" || filter === "failing" || filter === "paused" ? { filter } : {};
	},
	component: AdminSubscriptionsRoute,
});

function AdminSubscriptionsRoute() {
	const { filter } = Route.useSearch();
	const navigate = Route.useNavigate();
	return (
		<SubscriptionsAdminPage
			filter={filter}
			onFilterChange={(next) => {
				void navigate({ search: next ? { filter: next } : {}, replace: true });
			}}
		/>
	);
}
