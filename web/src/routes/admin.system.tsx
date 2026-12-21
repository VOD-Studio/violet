import {
	SYSTEM_TABS,
	SystemPanelPage,
	type SystemTab,
} from "@features/admin-system/ui/SystemPanelPage";
import { createFileRoute, useNavigate } from "@tanstack/react-router";

interface SystemSearch {
	tab?: SystemTab;
}

/** 系统页：?tab= 记住当前页签，旧的 /admin/logs 书签跳到 ?tab=logs。 */
export const Route = createFileRoute("/admin/system")({
	validateSearch: (search: Record<string, unknown>): SystemSearch => {
		const tab = search.tab;
		return typeof tab === "string" && (SYSTEM_TABS as readonly string[]).includes(tab)
			? { tab: tab as SystemTab }
			: {};
	},
	component: SystemRoute,
});

function SystemRoute() {
	const { tab } = Route.useSearch();
	const navigate = useNavigate({ from: "/admin/system" });
	return (
		<SystemPanelPage
			tab={tab}
			onTabChange={(next) =>
				void navigate({
					search: { tab: next === "overview" ? undefined : next },
					replace: true,
				})
			}
		/>
	);
}
