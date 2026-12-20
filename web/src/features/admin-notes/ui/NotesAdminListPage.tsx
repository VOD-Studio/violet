import { NOTE_TYPE_LABELS, NOTE_TYPES, type NoteType } from "@entities/note/model/types";
import { useProjects } from "@entities/project/api/queries";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useDeleteNote } from "@features/admin-notes/api/mutations";
import {
	useAdminNoteCounts,
	useAdminNotes as useAdminNotesQuery,
} from "@features/admin-notes/api/queries";
import type { AdminNoteSummary, NoteStatus } from "@features/admin-notes/model/types";
import { NOTE_STATUS_LABELS } from "@features/admin-notes/model/types";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { formatDateTime } from "@shared/lib/date";
import {
	Badge,
	Button,
	ConfirmDialog,
	DataTable,
	type DataTableColumn,
	iconProps,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Tabs,
	TabsContent,
	TabsCount,
	TabsList,
	TabsTrigger,
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@violet/ui";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { NoteProgressList } from "./NoteProgressList";
import { NoteQuickCapture } from "./NoteQuickCapture";
import { NoteSheet } from "./NoteSheet";

/** 类型筛选：四种手写类型之外，「仓库进展」是只读的自动汇总视图。 */
type TypeFilter = "all" | NoteType | "progress";

const STATUS_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
	{ value: "all", label: "全部状态" },
	...Object.entries(NOTE_STATUS_LABELS).map(([value, label]) => ({
		value,
		label,
	})),
];

/** 无标题时用摘要开头兜底，摘要也为空时退回 ID 前缀。 */
function noteHeading(row: AdminNoteSummary): string {
	return row.title || (row.excerpt ? "" : `（无标题）${row.id.slice(0, 8)}`);
}

/**
 * 手记管理：上方快记，下方按类型计数的筛选与清单。
 * 状态回答谁能读，踩坑的已解决／未解决回答问题是否处理，两者分列展示。
 */
export function NotesAdminListPage() {
	const canManage = useHasPermission("note:manage");
	const [status, setStatus] = useState("all");
	const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
	const statusFilter = status === "all" ? undefined : (status as NoteStatus);
	const { data: counts } = useAdminNoteCounts(statusFilter);
	const projects = useProjects();
	const projectTitle = (id: string | null) =>
		id ? (projects.data?.find((project) => project.id === id)?.title ?? "已关联项目") : null;
	const [sheetOpen, setSheetOpen] = useState(false);
	const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
	// 当前行级待删除笔记对象
	const [deleting, setDeleting] = useState<AdminNoteSummary | null>(null);
	const [deleteOpen, setDeleteOpen] = useState(false);

	const { data, isLoading, error, refetch, pagination, setPage } = usePagedQuery(
		useAdminNotesQuery,
		{
			status: statusFilter,
			type: typeFilter === "all" || typeFilter === "progress" ? undefined : typeFilter,
		},
		{ initialPageSize: 20 },
	);

	const deleteNote = useDeleteNote(deleting?.id ?? "");

	const openCreate = () => {
		setActiveNoteId(null);
		setSheetOpen(true);
	};
	const openEdit = (id: string) => {
		setActiveNoteId(id);
		setSheetOpen(true);
	};

	const handleConfirmDelete = async () => {
		if (!deleting) return;
		try {
			await deleteNote.mutateAsync();
			toast.success("笔记已删除");
			setDeleteOpen(false);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "删除失败");
		}
	};

	const columns: DataTableColumn<AdminNoteSummary>[] = [
		{
			key: "title",
			header: "内容",
			hideable: false,
			ellipsis: true,
			cell: (row) => (
				<div className="min-w-0">
					<button
						type="button"
						className="block max-w-full text-left hover:text-primary hover:underline"
						onClick={() => openEdit(row.id)}
						aria-label={row.title || undefined}
					>
						{noteHeading(row) ? (
							<span className="block truncate font-medium">{noteHeading(row)}</span>
						) : null}
						{row.excerpt ? (
							<span
								className={
									row.title
										? "mt-0.5 line-clamp-1 text-xs text-muted-foreground"
										: "line-clamp-2 text-sm"
								}
							>
								{row.excerpt}
							</span>
						) : null}
					</button>
					{row.tags.length > 0 ? (
						<p className="text-muted-foreground/70 mt-0.5 truncate font-mono text-[11px]">
							{row.tags.join(" / ")}
						</p>
					) : null}
				</div>
			),
		},
		{
			key: "type",
			header: "类型",
			width: "128px",
			cell: (row) => (
				<div className="flex flex-wrap items-center gap-1">
					<Badge tone={row.journal.type === "pitfall" ? "warning" : "neutral"}>
						{NOTE_TYPE_LABELS[row.journal.type]}
					</Badge>
					{row.journal.type === "pitfall" && row.journal.pitfall ? (
						<Badge tone={row.journal.pitfall.resolved ? "ok" : "off"}>
							{row.journal.pitfall.resolved ? "已解决" : "未解决"}
						</Badge>
					) : null}
				</div>
			),
			exportValue: (row) => NOTE_TYPE_LABELS[row.journal.type],
		},
		{
			key: "status",
			header: "状态",
			width: "96px",
			cell: (row) => (
				<Badge tone={row.status === "published" ? "ok" : "neutral"}>
					{NOTE_STATUS_LABELS[row.status]}
				</Badge>
			),
		},
		{
			key: "project",
			header: "关联",
			width: "140px",
			cell: (row) => {
				const title = projectTitle(row.journal.project_id);
				return title ? (
					<span className="block truncate text-sm">{title}</span>
				) : (
					<span className="text-sm text-muted-foreground">—</span>
				);
			},
			exportValue: (row) => projectTitle(row.journal.project_id) ?? "",
		},
		{
			key: "time",
			header: "日期",
			width: "170px",
			cell: (row) => (
				<div>
					<p className="text-muted-foreground tabular-nums text-xs">
						{formatDateTime(row.published_at ?? row.created_at)}
					</p>
					<p className="text-muted-foreground/50 mt-0.5 font-mono text-[10px]">
						{row.published_at ? "published" : "created"}
					</p>
				</div>
			),
		},
		{
			key: "actions",
			header: "操作",
			sticky: "right",
			cell: (row) => (
				<div className="v-table__row-actions items-center gap-2">
					<Tooltip>
						<TooltipTrigger asChild>
							<span>
								<Button
									iconOnly
									size="sm"
									variant="ghost"
									onClick={() => openEdit(row.id)}
									disabled={!canManage}
									aria-label={`编辑笔记 ${row.title || row.excerpt.slice(0, 20) || row.id.slice(0, 8)}`}
								>
									<Pencil {...iconProps(14)} />
								</Button>
							</span>
						</TooltipTrigger>
						<TooltipContent>编辑</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger asChild>
							<span>
								<Button
									iconOnly
									size="sm"
									variant="ghost"
									className="text-destructive hover:bg-destructive/10 hover:text-destructive"
									onClick={() => {
										setDeleting(row);
										setDeleteOpen(true);
									}}
									disabled={!canManage}
									aria-label={`删除笔记 ${row.title || row.excerpt.slice(0, 20) || row.id.slice(0, 8)}`}
								>
									<Trash2 {...iconProps(14)} />
								</Button>
							</span>
						</TooltipTrigger>
						<TooltipContent>删除</TooltipContent>
					</Tooltip>
				</div>
			),
		},
	];

	return (
		<TooltipProvider>
			<Tabs
				value={typeFilter}
				onValueChange={(value) => {
					setTypeFilter(value as TypeFilter);
					setPage(1);
				}}
				className="h-full min-w-0"
			>
				<PageShell
					title="手记"
					description="快记一条，或打开完整编辑补标题、标签与踩坑细节"
					action={
						canManage ? (
							<Button size="sm" variant="outline" onClick={openCreate}>
								<Plus className="size-4" />
								新建笔记
							</Button>
						) : null
					}
					sticky={
						<div className="flex flex-wrap items-center gap-3 pt-1">
							<TabsList aria-label="类型筛选" className="min-w-0 border-b-0">
								<TabsTrigger value="all">
									全部
									{counts ? <TabsCount>{counts.all}</TabsCount> : null}
								</TabsTrigger>
								{NOTE_TYPES.map((type) => (
									<TabsTrigger key={type} value={type}>
										{NOTE_TYPE_LABELS[type]}
										{counts ? <TabsCount>{counts[type]}</TabsCount> : null}
									</TabsTrigger>
								))}
								<TabsTrigger value="progress" title="仓库活动的自动汇总，只读">
									仓库进展
								</TabsTrigger>
							</TabsList>
							{typeFilter !== "progress" && (
								<Select
									value={status}
									onValueChange={(value) => {
										setStatus(value);
										setPage(1);
									}}
								>
									<SelectTrigger className="h-9 w-36" aria-label="状态筛选">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{STATUS_FILTER_OPTIONS.map((option) => (
											<SelectItem key={option.value} value={option.value}>
												{option.label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							)}
						</div>
					}
				>
					{canManage ? <NoteQuickCapture /> : null}
					<TabsContent value={typeFilter} className="flex min-h-0 flex-1 flex-col">
						{typeFilter === "progress" ? (
							<NoteProgressList />
						) : (
							<DataTable<AdminNoteSummary>
								data={data?.data ?? []}
								columns={columns}
								keyExtractor={(row) => row.id}
								pagination={pagination}
								loading={isLoading}
								error={error}
								onRetry={() => void refetch()}
								storageKey="admin-notes"
								caption="笔记管理列表"
								emptyTitle="还没有笔记"
								emptyDescription="在上方快记一条，或等 AI 会话沉淀进来"
							/>
						)}
					</TabsContent>

					{/* 新建与快速编辑侧滑抽屉 */}
					<NoteSheet open={sheetOpen} onOpenChange={setSheetOpen} noteId={activeNoteId} />

					{/* 列表行级直接删除二次确认 */}
					<ConfirmDialog
						open={deleteOpen}
						onOpenChange={setDeleteOpen}
						onConfirm={() => void handleConfirmDelete()}
						title="删除笔记"
						description={`确定要删除笔记「${deleting?.title || deleting?.id.slice(0, 8) || ""}」吗？此操作物理删除且不可恢复。`}
						confirmLabel="删除"
						loading={deleteNote.isPending}
					/>
				</PageShell>
			</Tabs>
		</TooltipProvider>
	);
}
