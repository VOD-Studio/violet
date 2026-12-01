import { useQuery } from "@tanstack/react-query";
import { getOverview, getOverviewHttpStatus } from "./client";

/** 权限参与缓存键，同一账号权限收窄时也不能暂显上一次的评论和文章。 */
export const useOverview = (userId: string, permissions: readonly string[]) =>
	useQuery({
		queryKey: ["admin-stats", "overview", userId, permissions],
		queryFn: ({ signal }) => getOverview(signal),
		staleTime: 60_000,
		meta: { sessionScoped: true, overviewStats: true },
	});

/** 与业务统计独立请求；访问控制由系统卡挂载条件和系统路由共同执行。 */
export const useOverviewHttpStatus = (userId: string) =>
	useQuery({
		queryKey: ["admin-stats", "http-overview", userId],
		queryFn: ({ signal }) => getOverviewHttpStatus(signal),
		staleTime: 30_000,
		refetchInterval: 60_000,
		meta: { sessionScoped: true },
	});
