import { useAdminAuditLogs } from "@features/admin-audit-logs/api/queries";
import type { AuditEventDTO } from "@features/admin-audit-logs/model/types";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { Badge, DataTable, type DataTableColumn, Empty } from "@violet/ui";
import { useMemo, useState } from "react";

type AuditFilterKey = "all" | "unpublish" | "update_config" | "update";

const AUDIT_FILTER_PILLS: ReadonlyArray<{ key: AuditFilterKey; label: string }> = [
	{ key: "all", label: "全部" },
	{ key: "unpublish", label: "下架" },
	{ key: "update_config", label: "配置" },
	{ key: "update", label: "渲染服务" },
];

/**
 * 后台简历治理「审计记录」标签页（对齐 UED `AdminResumesAudit`）。
 *
 * 直接复用全站 append-only 操作日志接口 `GET /admin/logs?resource_type=resume`，
 * 按需校验 `log:view` 权限。
 */
export function AdminAuditTab() {
	const canViewLogs = useHasPermission("log:view");

	if (!canViewLogs) {
		return (
			<Empty
				title="暂无操作日志查看权限"
				description="查看简历治理审计记录需要 log:view 权限。"
			/>
		);
	}

	return <AdminAuditTabContent />;
}

function AdminAuditTabContent() {
	const [filter, setFilter] = useState<AuditFilterKey>("all");

	const baseQuery = useMemo(
		() => ({
			resource_type: "resume",
			action: filter === "all" ? undefined : filter,
		}),
		[filter],
	);

	const {
		data: paged,
		isLoading,
		error,
		refetch,
		pagination,
		setPage,
	} = usePagedQuery(useAdminAuditLogs, baseQuery, { initialPageSize: 20 });

	const columns = useMemo<DataTableColumn<AuditEventDTO>[]>(
		() => [
			{
				key: "occurred_at",
				header: "时间",
				width: "148px",
				hideable: false,
				cell: (row) => (
					<span className="font-mono text-xs text-muted-foreground tabular-nums">
						{formatAuditTime(row.occurred_at)}
					</span>
				),
			},
			{
				key: "actor",
				header: "操作人",
				width: "160px",
				cell: (row) => (
					<span className="truncate font-medium text-sm text-foreground">
						{row.actor.user_name || "系统"}
					</span>
				),
			},
			{
				key: "action",
				header: "操作",
				width: "112px",
				cell: (row) => renderActionBadge(row.action),
			},
			{
				key: "resource",
				header: "对象",
				width: "210px",
				ellipsis: true,
				cell: (row) => (
					<span className="truncate font-medium text-sm text-foreground">
						{row.resource.name || row.resource.id || "简历模块"}
					</span>
				),
			},
			{
				key: "summary",
				header: "原因与说明",
				ellipsis: true,
				cell: (row) => (
					<span className="text-xs text-muted-foreground">
						{row.summary || String(row.metadata?.reason ?? "—")}
					</span>
				),
			},
		],
		[],
	);

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<DataTable
				caption="简历治理审计记录"
				columns={columns}
				data={paged?.data ?? []}
				keyExtractor={(row) => row.event_id}
				loading={isLoading}
				error={error instanceof Error ? error : null}
				onRetry={() => void refetch()}
				pagination={pagination}
				filtered={filter !== "all"}
				emptyTitle="暂无简历治理审计记录"
				emptyDescription="resume:manage 下的配置变更、公开简历下架与渲染服务平滑重启均会自动记录于此，不可删除。"
				filteredTitle="该分类下暂无记录"
				filteredDescription="切换其他操作类型查看全部审计记录。"
				toolbar={
					<div className="flex w-full flex-col gap-3">
						<div className="flex flex-wrap items-baseline gap-2">
							<h2 className="font-semibold text-base text-foreground">审计记录</h2>
							<span className="text-xs text-muted-foreground">
								resume:manage 的每次操作都会留下记录，不能删除
							</span>
						</div>
						<div className="flex flex-wrap items-center gap-1.5">
							{AUDIT_FILTER_PILLS.map((pill) => {
								const active = filter === pill.key;
								return (
									<button
										key={pill.key}
										type="button"
										aria-pressed={active}
										onClick={() => {
											setFilter(pill.key);
											setPage(1);
										}}
										className={`h-7 rounded-full px-3 text-xs font-medium transition-colors ${
											active
												? "bg-foreground text-background"
												: "bg-muted text-muted-foreground hover:text-foreground"
										}`}
									>
										{pill.label}
									</button>
								);
							})}
						</div>
					</div>
				}
			/>
		</div>
	);
}

function renderActionBadge(action: string) {
	switch (action) {
		case "unpublish":
			return <Badge tone="danger">下架</Badge>;
		case "update_config":
			return <Badge tone="accent">更新配置</Badge>;
		case "update":
			return <Badge tone="neutral">重启渲染</Badge>;
		default:
			return <Badge tone="neutral">{action}</Badge>;
	}
}

function formatAuditTime(iso: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "—";
	const m = String(d.getMonth() + 1).padStart(2, "0");
	const day = String(d.getDate()).padStart(2, "0");
	const h = String(d.getHours()).padStart(2, "0");
	const min = String(d.getMinutes()).padStart(2, "0");
	return `${m}.${day} ${h}:${min}`;
}
