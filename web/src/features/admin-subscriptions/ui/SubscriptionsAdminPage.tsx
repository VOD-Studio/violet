import { PageShell } from "@features/admin-layout/ui/PageShell";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { PermissionGuard } from "@features/auth/ui/PermissionGuard";
import { formatDateTime } from "@shared/lib/date";
import { Link } from "@tanstack/react-router";
import type { DataTableColumn } from "@violet/ui";
import { Badge, Button, ConfirmDialog, DataTable, iconProps, Segmented } from "@violet/ui";
import { Pause, Pencil, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import * as React from "react";
import {
	useCreateSubscription,
	useDeleteSubscription,
	usePauseSubscription,
	useResumeSubscription,
	useSubscriptions,
	useUpdateSubscription,
} from "../api/queries";
import { triggerSubscriptionFetch, useSubscriptionFetchingStore } from "../model/fetching-store";
import {
	type CreateSubscriptionRequest,
	intervalLabel,
	type SubscriptionDTO,
	type SubscriptionListQuery,
} from "../model/types";
import { SubscriptionFormDialog } from "./SubscriptionFormDialog";

type SubscriptionFilter = "ok" | "failing" | "paused";

const FILTER_QUERY: Record<"all" | SubscriptionFilter, SubscriptionListQuery> = {
	all: {},
	ok: { healthy: true },
	failing: { failing: true },
	paused: { status: "paused" },
};

/** 只取总数：limit 1 不拉整页 */
function useFilterCount(key: "all" | SubscriptionFilter) {
	const { data } = useSubscriptions({ ...FILTER_QUERY[key], page: 1, limit: 1 });
	return data?.pagination?.total;
}

interface SubscriptionsAdminPageProps {
	filter?: SubscriptionFilter;
	onFilterChange: (filter?: SubscriptionFilter) => void;
}

/**
 * 转载订阅：站点从哪些 RSS／Atom 源抓文章，不是读者订阅本站。
 *
 * 正常／出错是抓取结果，已暂停是调度状态：自动暂停的源仍显示最后错误；从未抓取不算成功。
 * 出错行在状态旁给出原因、连续次数与「重试」；新内容来自本源的导入记录与文章状态，
 * 关闭自动发布的源会建转载草稿，可以直接打开最新那篇。
 */
export function SubscriptionsAdminPage({ filter, onFilterChange }: SubscriptionsAdminPageProps) {
	const { data, isLoading, error, refetch, pagination, setPage } = usePagedQuery(
		useSubscriptions,
		FILTER_QUERY[filter ?? "all"],
	);
	const counts = {
		all: useFilterCount("all"),
		ok: useFilterCount("ok"),
		failing: useFilterCount("failing"),
		paused: useFilterCount("paused"),
	};
	const createMut = useCreateSubscription();
	const updateMut = useUpdateSubscription();
	const pauseMut = usePauseSubscription();
	const resumeMut = useResumeSubscription();
	const deleteMut = useDeleteSubscription();

	// 抓取进行态在 store（模块单例）而非组件：切菜单卸载路由后 spin 不丢、轮询不中断
	const fetchingIds = useSubscriptionFetchingStore((s) => s.fetchingIds);

	const [createOpen, setCreateOpen] = React.useState(false);
	const [editing, setEditing] = React.useState<SubscriptionDTO | null>(null);
	const [deleting, setDeleting] = React.useState<SubscriptionDTO | null>(null);

	const handleFetch = (row: SubscriptionDTO) => {
		triggerSubscriptionFetch(row.id, row.last_fetched_at ?? null);
	};

	const label = (text: string, count: number | undefined) =>
		count === undefined ? text : `${text} ${count}`;

	// 文章编辑页要 post:view，没有就只给计数，不放一个点开 403 的链接。
	const canViewPosts = useHasPermission("post:view");
	const columns: DataTableColumn<SubscriptionDTO>[] = [
		{
			key: "title",
			header: "来源",
			hideable: false,
			cell: (row) => (
				<div className="min-w-0">
					<div className="truncate font-medium">{row.title || row.feed_url}</div>
					<div
						className="truncate font-mono text-xs text-muted-foreground"
						title={row.feed_url}
					>
						{row.feed_url}
					</div>
				</div>
			),
		},
		{
			key: "status",
			header: "状态",
			width: "240px",
			cell: (row) => {
				const paused = row.status === "paused";
				const failing = row.consecutive_failures > 0;
				const fetching = fetchingIds.has(row.id);
				let badge: React.ReactNode;
				if (paused) badge = <Badge tone="off">已暂停</Badge>;
				else if (failing) badge = <Badge tone="danger">出错</Badge>;
				else if (!row.last_fetched_at) badge = <Badge tone="neutral">尚未抓取</Badge>;
				else badge = <Badge tone="ok">正常</Badge>;
				return (
					<div className="min-w-0 space-y-1">
						<div className="flex flex-wrap items-center gap-2">
							{badge}
							{failing && !paused ? (
								<Button
									variant="ghost"
									size="sm"
									className="h-6 px-2"
									disabled={fetching}
									onClick={() => handleFetch(row)}
								>
									{fetching ? "重试中…" : "重试"}
								</Button>
							) : null}
						</div>
						{row.last_error ? (
							<p
								className="line-clamp-2 text-xs text-destructive"
								title={row.last_error}
							>
								{failing ? `连续 ${row.consecutive_failures} 次：` : "最后错误："}
								{row.last_error}
							</p>
						) : null}
					</div>
				);
			},
		},
		{
			key: "interval",
			header: "频率",
			width: "90px",
			cell: (row) => intervalLabel(row.interval),
		},
		{
			key: "last_fetched_at",
			header: "上次抓取",
			width: "130px",
			cell: (row) =>
				row.last_fetched_at ? (
					formatDateTime(row.last_fetched_at, "short-minute")
				) : (
					<span className="text-muted-foreground">从未</span>
				),
		},
		{
			key: "imports",
			header: "新内容",
			width: "180px",
			cell: (row) => {
				const stats = row.imports;
				const mode = row.auto_publish ? "自动发布" : "导入为草稿";
				if (!stats || stats.drafts + stats.published === 0) {
					return (
						<div className="text-xs text-muted-foreground">
							<div>还没有导入</div>
							<div>{mode}</div>
						</div>
					);
				}
				return (
					<div className="min-w-0 space-y-0.5 text-xs">
						<div>
							草稿 {stats.drafts} · 已发布 {stats.published}
						</div>
						{stats.latest_draft_id && canViewPosts ? (
							<Link
								to="/admin/posts/$id"
								params={{ id: stats.latest_draft_id }}
								className="block truncate text-primary hover:underline"
								title={stats.latest_draft_title}
							>
								打开最新草稿
							</Link>
						) : null}
						<div className="text-muted-foreground">{mode}</div>
					</div>
				);
			},
		},
		{
			key: "actions",
			header: "操作",
			hideable: false,
			sticky: "right",
			width: "156px",
			align: "center",
			cell: (row) => {
				const paused = row.status === "paused";
				const name = row.title || row.feed_url;
				return (
					<div className="flex justify-center gap-1">
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							aria-label={`立即抓取 ${name}`}
							title="立即抓取"
							disabled={fetchingIds.has(row.id)}
							onClick={() => handleFetch(row)}
						>
							<RefreshCw
								{...iconProps(14, fetchingIds.has(row.id) ? "animate-spin" : "")}
							/>
						</Button>
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							aria-label={paused ? `恢复 ${name}` : `暂停 ${name}`}
							title={paused ? "恢复（清零失败计数）" : "暂停"}
							onClick={() => (paused ? resumeMut : pauseMut).mutate(row.id)}
						>
							{paused ? <Play {...iconProps(14)} /> : <Pause {...iconProps(14)} />}
						</Button>
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							aria-label={`编辑 ${name}`}
							title="编辑"
							onClick={() => setEditing(row)}
						>
							<Pencil {...iconProps(14)} />
						</Button>
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							aria-label={`删除 ${name}`}
							title="删除"
							className="hover:bg-destructive/10 hover:text-destructive"
							onClick={() => setDeleting(row)}
						>
							<Trash2 {...iconProps(14)} />
						</Button>
					</div>
				);
			},
		},
	];

	return (
		<PageShell
			title="转载订阅"
			description="站点从这些 RSS／Atom 源抓取文章；关闭自动发布的源会先建成转载草稿。"
			action={
				<Button
					size="sm"
					leftIcon={<Plus {...iconProps(14)} />}
					onClick={() => setCreateOpen(true)}
				>
					添加订阅
				</Button>
			}
			sticky={
				<div className="flex flex-wrap items-center gap-3 pt-1">
					<Segmented
						value={filter ?? "all"}
						onValueChange={(value) => {
							onFilterChange(
								value === "all" ? undefined : (value as SubscriptionFilter),
							);
							setPage(1);
						}}
						segments={[
							{ value: "all", label: label("全部", counts.all) },
							{
								value: "ok",
								label: label("正常", counts.ok),
								title: "参与调度且没有连续失败，含尚未抓取过的",
							},
							{
								value: "failing",
								label: label("出错", counts.failing),
								title: "最近抓取连续失败，含因失败自动暂停的",
							},
							{ value: "paused", label: label("已暂停", counts.paused) },
						]}
					/>
				</div>
			}
		>
			<PermissionGuard permission="subscription:manage">
				<DataTable
					columns={columns}
					data={data?.data ?? []}
					keyExtractor={(row) => row.id}
					pagination={pagination}
					loading={isLoading}
					error={error}
					onRetry={refetch}
					caption="转载订阅"
					emptyTitle={filter === "failing" ? "没有出错的订阅" : "还没有订阅"}
					emptyDescription={
						filter === "failing"
							? "最近的抓取都成功了。"
							: "添加一个 RSS／Atom 源，站点会按频率抓取新文章。"
					}
				/>
			</PermissionGuard>

			<SubscriptionFormDialog
				open={createOpen}
				onOpenChange={setCreateOpen}
				title="添加订阅"
				loading={createMut.isPending}
				onSubmit={(body) => {
					createMut.mutate(body, { onSuccess: () => setCreateOpen(false) });
				}}
			/>

			<SubscriptionFormDialog
				open={!!editing}
				onOpenChange={(open) => {
					if (!open) setEditing(null);
				}}
				title="编辑订阅"
				initial={editing ?? undefined}
				loading={updateMut.isPending}
				onSubmit={(body: CreateSubscriptionRequest) => {
					if (!editing) return;
					updateMut.mutate(
						{ id: editing.id, body },
						{ onSuccess: () => setEditing(null) },
					);
				}}
			/>

			<ConfirmDialog
				open={deleting !== null}
				onOpenChange={(open: boolean) => {
					if (!open) setDeleting(null);
				}}
				title="删除订阅"
				description={`确定删除订阅「${deleting?.title || deleting?.feed_url || ""}」？抓取记录会一并删除，已导入的文章保留。只想停一阵的话，暂停就够了。`}
				confirmLabel="删除"
				loading={deleteMut.isPending}
				onConfirm={() => {
					if (!deleting) return;
					deleteMut.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
				}}
			/>
		</PageShell>
	);
}
