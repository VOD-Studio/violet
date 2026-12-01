import { apiGet } from "@shared/api/request";
import { useQuery } from "@tanstack/react-query";
import type {
	AdminNavigationSummary,
	AdminSectionId,
	NavigationMetrics,
} from "../model/navigation";

/** 审核、排期和订阅变更都会影响导航的分区读数。 */
export const adminNavigationRootKey = ["admin-navigation"] as const;

export function useNavigationSummary(
	section: AdminSectionId,
	userId: string,
	permissions: readonly string[],
) {
	return useQuery({
		queryKey: [...adminNavigationRootKey, userId, permissions, section],
		queryFn: async ({ signal }): Promise<AdminNavigationSummary> => {
			const start = performance.now();
			const metrics = await apiGet<NavigationMetrics>("/admin/stats/navigation", {
				params: { section },
				signal,
			});
			return { ...metrics, latencyMs: Math.round(performance.now() - start) };
		},
		enabled: !!userId && (permissions.includes("*") || permissions.includes("admin:access")),
		staleTime: 30_000,
		refetchInterval: 60_000,
		meta: { sessionScoped: true },
	});
}
