import {
	SCHEDULE_REFRESH_MS,
	useAdminAnnouncementCounts,
	useAdminAnnouncements,
	useDeleteAnnouncement,
} from "@features/admin-announcements/api/queries";
import type {
	AnnouncementDisplay,
	AnnouncementDTO,
	AnnouncementState,
	AnnouncementType,
} from "@features/admin-announcements/model/types";
import { AnnouncementLivePreview } from "@features/admin-announcements/ui/AnnouncementLivePreview";
import { AnnouncementSheet } from "@features/admin-announcements/ui/AnnouncementSheet";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { formatDateTime } from "@shared/lib/date";
import { createFileRoute } from "@tanstack/react-router";
import {
	Button,
	ConfirmDialog,
	DataTable,
	type DataTableColumn,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
	iconProps,
	SearchInput,
	Tabs,
	TabsContent,
	TabsCount,
	TabsList,
	TabsTrigger,
	Tag,
} from "@violet/ui";
import { Ellipsis, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

/**
 * /admin/announcements - 公告排期
 *
 * 先核对「前台现在显示」，再按进行中 / 计划中 / 已结束 / 未启用管理排期；
 * 排期状态由服务端按启用开关与起止时间判定。
 */
export const Route = createFileRoute("/admin/announcements")({
	component: AdminAnnouncementsPage,
});

const STATE_OPTIONS: readonly { value: AnnouncementState; label: string }[] = [
	{ value: "live", label: "进行中" },
	{ value: "scheduled", label: "计划中" },
	{ value: "ended", label: "已结束" },
	{ value: "inactive", label: "未启用" },
];

const STATE_META: Record<AnnouncementState, { label: string; dot: string }> = {
	live: { label: "进行中", dot: "bg-success" },
	scheduled: { label: "计划中", dot: "bg-decoration" },
	ended: { label: "已结束", dot: "bg-muted-foreground/45" },
	inactive: { label: "未启用", dot: "border-[1.5px] border-muted-foreground/55 bg-transparent" },
};

const SEVERITY_LABEL: Record<AnnouncementType, string> = {
	info: "信息",
	warning: "警告",
	success: "成功",
	error: "错误",
};

const DISPLAY_LABEL: Record<AnnouncementDisplay, string> = {
	banner: "横幅",
	card: "卡片",
	article: "文章",
};

const EMPTY_DESCRIPTION: Record<AnnouncementState, string> = {
	live: "前台此刻没有生效的公告",
	scheduled: "没有排在未来开始的公告",
	ended: "没有已过结束时间的公告",
	inactive: "没有关闭启用开关的公告",
};

/** 排期列表与计数、预览同一间隔刷新，页面开着跨过开始或结束时间后表格也能跟上。 */
const useScheduledAnnouncements = (query: Parameters<typeof useAdminAnnouncements>[0]) =>
	useAdminAnnouncements(query, { refetchInterval: SCHEDULE_REFRESH_MS });

/** 未填开始即立即生效，未填结束即不限期。 */
function formatRange(row: AnnouncementDTO): string {
	const start = row.start_time ? formatDateTime(row.start_time, "short-minute") : "立即";
	const end = row.end_time ? formatDateTime(row.end_time, "short-minute") : "不限";
	return `${start} → ${end}`;
}

function AdminAnnouncementsPage() {
	const [state, setState] = useState<AnnouncementState>("live");
	const [keyword, setKeyword] = useState("");
	const baseQuery = useMemo(() => ({ state, keyword: keyword || undefined }), [state, keyword]);
	const {
		data: paged,
		isLoading,
		error,
		refetch,
		pagination,
		setPage,
	} = usePagedQuery(useScheduledAnnouncements, baseQuery);
	const { data: counts } = useAdminAnnouncementCounts(keyword);
	const announcements = paged?.data ?? [];
	const canManage = useHasPermission("announcement:manage");
	const deleteAnn = useDeleteAnnouncement();
	const [sheetOpen, setSheetOpen] = useState(false);
	const [editing, setEditing] = useState<AnnouncementDTO | null>(null);
	const [deleting, setDeleting] = useState<AnnouncementDTO | null>(null);

	const handleStateChange = (next: string) => {
		setState(next as AnnouncementState);
		setPage(1);
	};
	const handleSearch = (value: string) => {
		setKeyword(value.trim());
		setPage(1);
	};
	const openCreate = () => {
		setEditing(null);
		setSheetOpen(true);
	};
	const openEdit = (row: AnnouncementDTO) => {
		setEditing(row);
		setSheetOpen(true);
	};
	const confirmDelete = () => {
		if (!deleting) return;
		deleteAnn.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
	};

	const columns: DataTableColumn<AnnouncementDTO>[] = [
		{
			key: "title",
			header: "内容",
			hideable: false,
			cell: (row) => (
				<div className="flex min-w-0 flex-col gap-0.5 py-1">
					<span className="truncate">{row.title}</span>
					{row.link_url ? (
						<span className="truncate font-mono text-muted-foreground text-xs">
							{row.link_url}
						</span>
					) : null}
				</div>
			),
			exportValue: (row) => row.title,
		},
		{
			key: "severity",
			header: "级别",
			width: "80px",
			cell: (row) => <Tag>{SEVERITY_LABEL[row.severity]}</Tag>,
			exportValue: (row) => SEVERITY_LABEL[row.severity],
		},
		{
			key: "range",
			header: "时间",
			width: "220px",
			cell: (row) => (
				<span className="text-muted-foreground tabular-nums">{formatRange(row)}</span>
			),
			exportValue: (row) => formatRange(row),
		},
		{
			key: "state",
			header: "状态",
			width: "96px",
			cell: (row) => {
				const meta = row.state ? STATE_META[row.state] : null;
				if (!meta) return <span className="text-muted-foreground">—</span>;
				return (
					<span className="inline-flex items-center gap-2">
						<span
							aria-hidden="true"
							className={`size-1.5 shrink-0 rounded-full ${meta.dot}`}
						/>
						{meta.label}
					</span>
				);
			},
			exportValue: (row) => (row.state ? STATE_META[row.state].label : ""),
		},
		{
			key: "display",
			header: "展示形态",
			width: "88px",
			cell: (row) => DISPLAY_LABEL[row.display],
			exportValue: (row) => DISPLAY_LABEL[row.display],
		},
	];

	if (canManage) {
		columns.push({
			key: "actions_col",
			header: <span className="sr-only">操作</span>,
			sticky: "right",
			width: "56px",
			hideable: false,
			stopClickPropagation: true,
			cell: (row) => (
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							className="opacity-70 hover:opacity-100 focus-visible:opacity-100"
							aria-label={`更多操作：${row.title}`}
							title="更多操作"
						>
							<Ellipsis />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						<DropdownMenuItem onClick={() => openEdit(row)}>
							<Pencil />
							编辑排期与内容
						</DropdownMenuItem>
						<DropdownMenuItem variant="destructive" onClick={() => setDeleting(row)}>
							<Trash2 />
							删除
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			),
		});
	}

	return (
		<Tabs value={state} onValueChange={handleStateChange} className="h-full min-w-0">
			<PageShell
				title="公告"
				action={
					canManage ? (
						<Button variant="primary" size="sm" onClick={openCreate}>
							<Plus {...iconProps(14)} />
							新建公告
						</Button>
					) : null
				}
				sticky={
					<>
						<AnnouncementLivePreview />
						<div className="mt-4 border-b border-edge-hairline">
							<TabsList aria-label="公告排期" className="-mb-px border-b-0">
								{STATE_OPTIONS.map(({ value, label }) => (
									<TabsTrigger key={value} value={value}>
										{label}
										{counts !== undefined ? (
											<TabsCount>{counts[value]}</TabsCount>
										) : null}
									</TabsTrigger>
								))}
							</TabsList>
						</div>
						<div className="flex flex-wrap items-center gap-2 pt-3">
							<div className="min-w-50 max-w-70 flex-1">
								<SearchInput
									controlSize="sm"
									aria-label="搜索公告标题或正文"
									defaultValue=""
									placeholder="搜索公告"
									onSearch={handleSearch}
								/>
							</div>
						</div>
					</>
				}
			>
				<TabsContent value={state} className="flex min-h-0 flex-1 flex-col">
					<DataTable<AnnouncementDTO>
						data={announcements}
						columns={columns}
						pagination={pagination}
						keyExtractor={(row) => String(row.id)}
						selectable={false}
						loading={isLoading}
						error={error ? new Error(error.message) : null}
						onRetry={() => refetch()}
						storageKey="admin-announcements-schedule-columns"
						caption="公告排期"
						emptyTitle={keyword ? `没有找到「${keyword}」` : "没有符合条件的公告"}
						emptyDescription={EMPTY_DESCRIPTION[state]}
					/>
				</TabsContent>
				<AnnouncementSheet open={sheetOpen} onOpenChange={setSheetOpen} editing={editing} />
				<ConfirmDialog
					open={deleting !== null}
					onOpenChange={(open) => {
						if (!open) setDeleting(null);
					}}
					onConfirm={confirmDelete}
					title="删除公告"
					description={
						deleting?.state === "live"
							? `「${deleting.title}」正在前台显示，删除后立即撤下且无法恢复。只想暂时撤下可以在编辑里关闭启用。`
							: `确定删除「${deleting?.title ?? ""}」？删除后无法恢复。`
					}
					confirmLabel="删除"
					loading={deleteAnn.isPending}
				/>
			</PageShell>
		</Tabs>
	);
}
