import { useNavigationSummary } from "@entities/admin-stats/api/navigation";
import { Button, Skeleton } from "@violet/ui";
import { useOverview } from "../api/queries";
import { OverviewMetrics } from "./OverviewMetrics";
import { OverviewQueues } from "./OverviewQueues";
import { OverviewSystem } from "./OverviewSystem";
import { OverviewTraffic } from "./OverviewTraffic";
import { OverviewWeek } from "./OverviewWeek";
import { PublicationScheduleTile } from "./PublicationScheduleTile";
import "./overview.css";

/** 会话与授权来自已通过路由守卫的用户；内容、队列、排期和系统各自处理读取失败。 */
export function OverviewBento({
	userId,
	permissions,
}: {
	userId: string;
	permissions: readonly string[];
}) {
	const overview = useOverview(userId, permissions);
	const navigation = useNavigationSummary("overview", userId, permissions);
	const can = (code: string) => permissions.includes("*") || permissions.includes(code);
	const counts = navigation.isError ? undefined : navigation.data?.counts;
	return (
		<div className="admin-overview">
			{overview.data ? (
				<>
					<OverviewMetrics data={overview.data} pending={counts?.["/admin/comments"]} />
					<OverviewTraffic data={overview.data} />
				</>
			) : overview.isError ? (
				<div role="alert" className="overview-card flex items-center justify-between gap-3">
					<p>内容统计暂不可用</p>
					<Button size="sm" variant="secondary" onClick={() => void overview.refetch()}>
						重试内容统计
					</Button>
				</div>
			) : (
				<div
					role="status"
					aria-busy="true"
					aria-label="正在读取内容统计"
					className="grid gap-4"
				>
					<Skeleton className="h-40" />
					<Skeleton className="h-80" />
				</div>
			)}
			<section className="overview-operations" aria-label="待办与运行">
				<OverviewQueues
					counts={counts}
					failed={navigation.isError}
					canSee={{
						comments: can("comment:view"),
						friends: can("friendlink:view"),
						feeds: can("subscription:manage"),
					}}
				/>
				{can("post:view") && (
					<PublicationScheduleTile canEdit={can("post:update")} currentUserId={userId} />
				)}
				{overview.data && <OverviewWeek days={overview.data.days} />}
				{can("system:view") && <OverviewSystem userId={userId} />}
			</section>
		</div>
	);
}
