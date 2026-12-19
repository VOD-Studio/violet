import { PageShell } from "@features/admin-layout/ui/PageShell";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { formatDate, formatDateTime } from "@shared/lib/date";
import {
	Badge,
	type BadgeProps,
	Button,
	ConfirmDialog,
	DataTable,
	type DataTableColumn,
	iconProps,
	Segmented,
} from "@violet/ui";
import {
	Check,
	ExternalLink,
	EyeOff,
	Pencil,
	Plus,
	Radar,
	RotateCcw,
	Trash2,
	X,
} from "lucide-react";
import { useState } from "react";
import {
	useApproveFriendLink,
	useCreateFriendLink,
	useDeleteFriendLink,
	useDisableFriendLink,
	useFriendLinks,
	useProbeAllFriendLinks,
	useRejectFriendLink,
	useRestoreFriendLink,
	useUpdateFriendLink,
} from "../api/queries";
import type {
	FriendLinkAdminDTO,
	FriendLinkListQuery,
	FriendLinkManualRequest,
	FriendLinkSiteStatus,
} from "../model/types";
import { FriendLinkCell } from "./FriendLinkCell";
import { FriendLinkFormDialog } from "./FriendLinkFormDialog";

/** 视图：已收录、申请中、失联（已收录里首页不可达），以及下柜与拒绝的记录 */
type FriendLinkView = "approved" | "pending" | "down" | "disabled" | "rejected";

const VIEW_QUERY: Record<FriendLinkView, FriendLinkListQuery> = {
	approved: { status: "approved" },
	pending: { status: "pending" },
	down: { status: "approved", site: "down" },
	disabled: { status: "disabled" },
	rejected: { status: "rejected" },
};

const SITE_BADGE: Record<
	FriendLinkSiteStatus,
	{ label: string; tone: NonNullable<BadgeProps["tone"]> }
> = {
	up: { label: "可达", tone: "ok" },
	down: { label: "不可达", tone: "danger" },
	unchecked: { label: "尚未检查", tone: "neutral" },
};

/** 只取总数：limit 1 不拉整页 */
function useViewCount(view: FriendLinkView) {
	const { data } = useFriendLinks({ ...VIEW_QUERY[view], page: 1, limit: 1 });
	return data?.pagination?.total;
}

/** 回链：申请人填的回链页只是待核对的证据，给可打开的核对入口，不冒充已回链 */
function LinkbackCell({ row }: { row: FriendLinkAdminDTO }) {
	if (!row.linkback_url) return <span className="text-xs text-muted-foreground">未填写</span>;
	return (
		<a
			href={row.linkback_url}
			target="_blank"
			rel="noreferrer"
			title={row.linkback_url}
			className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
		>
			核对回链
			<ExternalLink {...iconProps(12, "shrink-0")} />
		</a>
	);
}

/** 可达：首页探测结果与检查时间；RSS 出错单独说明，不算首页失联 */
function ReachCell({ row }: { row: FriendLinkAdminDTO }) {
	const site = SITE_BADGE[row.site_status] ?? SITE_BADGE.unchecked;
	return (
		<div className="min-w-0 space-y-0.5">
			<Badge tone={site.tone}>{site.label}</Badge>
			<div className="truncate text-xs text-muted-foreground">
				{row.checked_at
					? `检查于 ${formatDateTime(row.checked_at, "short-minute")}`
					: "还没有检查记录"}
				{row.feed_status === "error" ? " · RSS 出错" : ""}
			</div>
		</div>
	);
}

/**
 * 后台友链：已收录／申请中／失联及数量，另保留已下柜与已拒绝用于恢复和改判。
 *
 * 「失联」是已收录站点里首页不可达的那部分，RSS 出错不算；「全部检测」只把已收录
 * 站点排进下一轮检测，结果写回各站快照。收录时间没有单独记录，所以列名用「添加」。
 */
export function FriendLinksAdminPage() {
	const [view, setView] = useState<FriendLinkView>("approved");
	const [createOpen, setCreateOpen] = useState(false);
	const [editing, setEditing] = useState<FriendLinkAdminDTO | null>(null);
	const [deleting, setDeleting] = useState<FriendLinkAdminDTO | null>(null);

	const { data, isLoading, error, refetch, pagination, setPage } = usePagedQuery(
		useFriendLinks,
		VIEW_QUERY[view],
	);
	const counts: Partial<Record<FriendLinkView, number | undefined>> = {
		approved: useViewCount("approved"),
		pending: useViewCount("pending"),
		down: useViewCount("down"),
	};

	const approveMut = useApproveFriendLink();
	const rejectMut = useRejectFriendLink();
	const disableMut = useDisableFriendLink();
	const restoreMut = useRestoreFriendLink();
	const createMut = useCreateFriendLink();
	const updateMut = useUpdateFriendLink();
	const deleteMut = useDeleteFriendLink();
	const probeMut = useProbeAllFriendLinks();

	const canManage = useHasPermission("friendlink:manage");

	const label = (text: string, key: FriendLinkView) =>
		counts[key] === undefined ? text : `${text} ${counts[key]}`;

	const siteColumn: DataTableColumn<FriendLinkAdminDTO> = {
		key: "name",
		header: "站点",
		hideable: false,
		cell: (row) => (
			<div className="min-w-0 space-y-1">
				<FriendLinkCell row={row} />
				{row.description ? (
					<p className="line-clamp-1 text-xs text-muted-foreground">{row.description}</p>
				) : null}
			</div>
		),
	};

	const applicantColumn: DataTableColumn<FriendLinkAdminDTO> = {
		key: "owner_name",
		header: "申请资料",
		cell: (row) => (
			<div className="min-w-0 text-xs">
				<div className="truncate text-sm">{row.owner_name || "未填写称呼"}</div>
				<div className="truncate text-muted-foreground">
					{row.contact_email || "未留邮箱"}
				</div>
				{row.rss_url ? (
					<div className="truncate font-mono text-muted-foreground" title={row.rss_url}>
						RSS {row.rss_url}
					</div>
				) : null}
			</div>
		),
	};

	const actionsColumn: DataTableColumn<FriendLinkAdminDTO> = {
		key: "_actions",
		header: "操作",
		hideable: false,
		sticky: "right",
		width: "168px",
		align: "center",
		cell: (row) =>
			canManage ? (
				<div className="flex justify-center gap-1">
					{row.status === "pending" || row.status === "rejected" ? (
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							aria-label={
								row.status === "rejected"
									? `改判通过 ${row.name}`
									: `批准 ${row.name}`
							}
							title={row.status === "rejected" ? "改判为通过" : "批准"}
							disabled={approveMut.isPending}
							onClick={() => approveMut.mutate(row.id)}
						>
							<Check {...iconProps(14)} />
						</Button>
					) : null}
					{row.status === "pending" ? (
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							aria-label={`拒绝 ${row.name}`}
							title="拒绝"
							disabled={rejectMut.isPending}
							onClick={() => rejectMut.mutate(row.id)}
						>
							<X {...iconProps(14)} />
						</Button>
					) : null}
					{row.status === "approved" ? (
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							aria-label={`下柜 ${row.name}`}
							title="下柜"
							disabled={disableMut.isPending}
							onClick={() => disableMut.mutate(row.id)}
						>
							<EyeOff {...iconProps(14)} />
						</Button>
					) : null}
					{row.status === "disabled" ? (
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							aria-label={`恢复 ${row.name}`}
							title="恢复"
							disabled={restoreMut.isPending}
							onClick={() => restoreMut.mutate(row.id)}
						>
							<RotateCcw {...iconProps(14)} />
						</Button>
					) : null}
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						aria-label={`编辑 ${row.name}`}
						title="编辑"
						onClick={() => setEditing(row)}
					>
						<Pencil {...iconProps(14)} />
					</Button>
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						aria-label={`删除 ${row.name}`}
						title="删除"
						className="hover:bg-destructive/10 hover:text-destructive"
						onClick={() => setDeleting(row)}
					>
						<Trash2 {...iconProps(14)} />
					</Button>
				</div>
			) : null,
	};

	const linkbackColumn: DataTableColumn<FriendLinkAdminDTO> = {
		key: "linkback_url",
		header: "回链",
		width: "110px",
		cell: (row) => <LinkbackCell row={row} />,
	};

	const columns: DataTableColumn<FriendLinkAdminDTO>[] =
		view === "pending"
			? [
					siteColumn,
					applicantColumn,
					linkbackColumn,
					{
						key: "created_at",
						header: "申请时间",
						width: "120px",
						cell: (row) => formatDateTime(row.created_at, "short-minute"),
					},
					actionsColumn,
				]
			: [
					siteColumn,
					{
						key: "site_status",
						header: "可达",
						width: "170px",
						cell: (row) => <ReachCell row={row} />,
					},
					{
						key: "created_at",
						header: "添加",
						width: "110px",
						cell: (row) => formatDate(row.created_at),
					},
					linkbackColumn,
					actionsColumn,
				];

	return (
		<PageShell
			title="友链"
			description="审核申请、维护已收录的站点；检测只看首页与 RSS 是否可达。"
			action={
				canManage ? (
					<div className="flex items-center gap-2">
						<Button
							size="sm"
							variant="outline"
							loading={probeMut.isPending}
							leftIcon={<Radar {...iconProps(14)} />}
							onClick={() => probeMut.mutate()}
						>
							全部检测
						</Button>
						<Button
							size="sm"
							leftIcon={<Plus {...iconProps(14)} />}
							onClick={() => setCreateOpen(true)}
						>
							添加
						</Button>
					</div>
				) : null
			}
			sticky={
				<div className="flex flex-wrap items-center gap-3 pt-1">
					<Segmented
						value={view}
						onValueChange={(value) => {
							setView(value as FriendLinkView);
							setPage(1);
						}}
						segments={[
							{ value: "approved", label: label("已收录", "approved") },
							{ value: "pending", label: label("申请中", "pending") },
							{
								value: "down",
								label: label("失联", "down"),
								title: "已收录站点里，最近一次检测首页不可达的；RSS 出错不算",
							},
							{ value: "disabled", label: "已下柜" },
							{ value: "rejected", label: "已拒绝" },
						]}
					/>
				</div>
			}
		>
			<DataTable<FriendLinkAdminDTO>
				data={data?.data ?? []}
				columns={columns}
				keyExtractor={(row) => row.id}
				pagination={pagination}
				loading={isLoading}
				error={error ? new Error(error.message) : null}
				onRetry={() => refetch()}
				storageKey={`admin-friend-links-${view === "pending" ? "pending" : "listed"}`}
				caption="友链列表"
				emptyTitle={view === "down" ? "没有失联的站点" : "这里还没有友链"}
				emptyDescription={
					view === "down"
						? "最近一次检测里，已收录站点的首页都能打开。"
						: "申请会先出现在「申请中」，批准后进入「已收录」。"
				}
			/>

			<FriendLinkFormDialog
				open={createOpen}
				onOpenChange={setCreateOpen}
				title="添加友链"
				loading={createMut.isPending}
				onSubmit={(body: FriendLinkManualRequest) => {
					createMut.mutate(body, { onSuccess: () => setCreateOpen(false) });
				}}
			/>

			<FriendLinkFormDialog
				open={!!editing}
				onOpenChange={(open) => {
					if (!open) setEditing(null);
				}}
				title="编辑友链"
				initial={editing ?? undefined}
				loading={updateMut.isPending}
				onSubmit={(body: FriendLinkManualRequest) => {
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
				title="删除友链"
				description={`确定要删除友链「${deleting?.name ?? ""}」吗？此操作不可恢复。只想暂时不展示的话，下柜就够了。`}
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
