import { useAdminAuditLogs } from "@features/admin-audit-logs/api/queries";
import { auditActionLabel, auditResourceLabel } from "@features/admin-audit-logs/model/labels";
import type { AuditEventDTO } from "@features/admin-audit-logs/model/types";
import { formatDateTime } from "@shared/lib/date";
import { Link } from "@tanstack/react-router";
import { Button, Skeleton, Tag } from "@violet/ui";

const RECENT_LIMIT = 20;

/** 操作日志页签：按时间、操作者、动作、对象列出最近记录，筛选与详情在完整日志页。 */
export function RecentAuditLogsTab() {
	const query = useAdminAuditLogs({ page: 1, limit: RECENT_LIMIT });
	const rows = query.data?.data ?? [];

	return (
		<div className="space-y-3 pt-5">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-muted-foreground text-xs">最近 {RECENT_LIMIT} 条后台操作</p>
				<Link to="/admin/logs" className="text-sm underline-offset-4 hover:underline">
					查看全部日志
				</Link>
			</div>
			{query.isLoading ? (
				<Skeleton className="h-48 rounded-lg" />
			) : query.error ? (
				<div className="border-destructive/40 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 text-sm">
					<span className="text-destructive">操作日志读取失败</span>
					<Button size="sm" variant="outline" onClick={() => void query.refetch()}>
						重试
					</Button>
				</div>
			) : rows.length === 0 ? (
				<p className="text-muted-foreground rounded-lg border py-10 text-center text-sm">
					暂无操作日志
				</p>
			) : (
				<div className="overflow-x-auto rounded-lg border">
					<table className="w-full min-w-[560px] text-sm">
						<caption className="sr-only">最近操作日志</caption>
						<thead className="text-muted-foreground text-left text-xs">
							<tr className="border-b">
								<th scope="col" className="px-4 py-2 font-medium">
									时间
								</th>
								<th scope="col" className="px-4 py-2 font-medium">
									操作者
								</th>
								<th scope="col" className="px-4 py-2 font-medium">
									动作
								</th>
								<th scope="col" className="px-4 py-2 font-medium">
									对象
								</th>
							</tr>
						</thead>
						<tbody className="divide-border divide-y">
							{rows.map((row) => (
								<AuditRow key={row.event_id} row={row} />
							))}
						</tbody>
					</table>
				</div>
			)}
		</div>
	);
}

function AuditRow({ row }: { row: AuditEventDTO }) {
	const actor = row.actor.user_name || row.actor.user_id || "匿名";
	const resource = auditResourceLabel(row.resource.type);
	return (
		<tr>
			<td className="text-muted-foreground px-4 py-2 whitespace-nowrap tabular-nums">
				{formatDateTime(row.occurred_at, "short-second")}
			</td>
			<td className="px-4 py-2">
				{actor}
				{row.actor.actor_type === "system" && (
					<Tag size="sm" className="ml-1">
						系统
					</Tag>
				)}
			</td>
			<td className="px-4 py-2">
				<Tag>{auditActionLabel(row.action)}</Tag>
			</td>
			<td className="px-4 py-2 break-all">
				{row.summary ||
					(row.resource.name ? `${resource} · ${row.resource.name}` : resource)}
			</td>
		</tr>
	);
}
