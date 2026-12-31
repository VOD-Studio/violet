import { NOTE_TYPE_LABELS, type NoteType, PRIMARY_NOTE_TYPES } from "@entities/note/model/types";
import { useProjects } from "@entities/project/api/queries";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import {
	useConvertListedNoteToPostDraft,
	useDeleteNote,
	useTogglePitfallResolved,
} from "@features/admin-notes/api/mutations";
import {
	useAdminNotebooks,
	useAdminNoteCounts,
	useAdminNotes as useAdminNotesQuery,
} from "@features/admin-notes/api/queries";
import type { AdminNoteSummary } from "@features/admin-notes/model/types";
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
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
	SearchInput,
	Tabs,
	TabsContent,
	TabsCount,
	TabsList,
	TabsTrigger,
} from "@violet/ui";

import { CircleCheck, CircleDot, Ellipsis, FileText, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { NoteNotebooksPanel } from "./NoteNotebooksPanel";
import { NoteProgressList } from "./NoteProgressList";
import { NoteQuickCapture } from "./NoteQuickCapture";
import { NoteSheet } from "./NoteSheet";

/** 类型筛选：手写形态之外，提供笔记本管理与只读仓库进展视图。 */
type TypeFilter = "all" | NoteType | "notebooks" | "progress";

const LEGACY_NOTE_TYPES: readonly NoteType[] = ["unclassified", "idea", "excerpt"];

/** 无标题时用摘要开头兜底，摘要也为空时退回 ID 前缀。 */
function noteHeading(row: AdminNoteSummary): string {
	return row.title || (row.excerpt ? "" : `（无标题）${row.id.slice(0, 8)}`);
}

/**
 * 笔记管理：上方快记，下方按形态计数的筛选与清单，以及轻量笔记本管理。
 * 状态回答谁能读，踩坑的已解决／未解决回答问题是否处理，两者分列展示。
 */
export function NotesAdminListPage() {
	const canManage = useHasPermission("note:manage");
	const canCreatePost = useHasPermission("post:create");
	const [keyword, setKeyword] = useState("");
	const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
	const { data: counts } = useAdminNoteCounts();
	const notebooks = useAdminNotebooks();
	const projects = useProjects();
	const projectTitle = (id: string | null) =>
		id ? (projects.data?.find((project) => project.id === id)?.title ?? "已关联项目") : null;
	const notebookTitle = (id: string | null | undefined) =>
		id ? (notebooks.data?.find((book) => book.id === id)?.title ?? "已归入笔记本") : null;
	const [sheetOpen, setSheetOpen] = useState(false);
	const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
	// 当前行级待删除笔记对象
	const [deleting, setDeleting] = useState<AdminNoteSummary | null>(null);
	const [deleteOpen, setDeleteOpen] = useState(false);

	const isSpecialTab = typeFilter === "progress" || typeFilter === "notebooks";

	const { data, isLoading, error, refetch, pagination, setPage } = usePagedQuery(
		useAdminNotesQuery,
		{
			keyword: keyword || undefined,
			type: typeFilter === "all" || isSpecialTab ? undefined : typeFilter,
		},
		{ initialPageSize: 20 },
	);

	const visibleLegacyTypes = LEGACY_NOTE_TYPES.filter(
		(type) => (counts?.[type] ?? 0) > 0 || typeFilter === type,
	);
	const visibleTypes: readonly NoteType[] = [...PRIMARY_NOTE_TYPES, ...visibleLegacyTypes];

	const deleteNote = useDeleteNote(deleting?.id ?? "");
	const toggleResolved = useTogglePitfallResolved();
	const convert = useConvertListedNoteToPostDraft();

	const handleToggleResolved = (row: AdminNoteSummary) => {
		const resolving = !row.journal.pitfall?.resolved;
		toggleResolved.mutate(row.id, {
			onSuccess: () => toast.success(resolving ? "已标为解决" : "已标为未解决"),
			onError: (err) => toast.error(err.message || "保存失败"),
		});
	};
	const handleConvert = (row: AdminNoteSummary) => {
		convert.mutate(row.id, {
			onSuccess: (result) =>
				toast.success(
					result.created ? "已转成文章草稿，在「文章」里继续写" : "这条笔记早已转成文章",
				),
			onError: (err) => toast.error(err.message || "转换失败"),
		});
	};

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
			header: "形态",
			width: "136px",
			cell: (row) => (
				<div className="flex flex-wrap items-center gap-1">
					<Badge
						tone={
							row.journal.type === "pitfall"
								? "warning"
								: row.journal.type === "topic"
									? "accent"
									: "neutral"
						}
					>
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
			header: "归属",
			width: "160px",
			cell: (row) => {
				const book = notebookTitle(row.journal.notebook_id);
				const project = projectTitle(row.journal.project_id);
				if (!book && !project) {
					return <span className="text-sm text-muted-foreground">—</span>;
				}
				return (
					<div className="min-w-0 space-y-0.5">
						{book ? <span className="block truncate text-sm">{book}</span> : null}
						{project ? (
							<span className="block truncate text-xs text-muted-foreground">
								{project}
							</span>
						) : null}
					</div>
				);
			},
			exportValue: (row) =>
				[notebookTitle(row.journal.notebook_id), projectTitle(row.journal.project_id)]
					.filter(Boolean)
					.join(" / "),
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
			header: <span className="sr-only">更多操作</span>,
			sticky: "right",
			width: "56px",
			hideable: false,
			stopClickPropagation: true,
			cell: (row) => {
				const label = row.title || row.excerpt.slice(0, 20) || row.id.slice(0, 8);
				const pitfall = row.journal.type === "pitfall" ? row.journal.pitfall : null;
				return (
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button
								iconOnly
								size="sm"
								variant="ghost"
								aria-label={`更多操作：${label}`}
								title="更多操作"
							>
								<Ellipsis />
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							<DropdownMenuItem
								onClick={() => openEdit(row.id)}
								disabled={!canManage}
							>
								<Pencil />
								编辑
							</DropdownMenuItem>
							{pitfall ? (
								<DropdownMenuItem
									onClick={() => handleToggleResolved(row)}
									disabled={!canManage || toggleResolved.isPending}
								>
									{pitfall.resolved ? <CircleDot /> : <CircleCheck />}
									{pitfall.resolved ? "标为未解决" : "标为已解决"}
								</DropdownMenuItem>
							) : null}
							<DropdownMenuItem
								onClick={() => handleConvert(row)}
								disabled={!canCreatePost || convert.isPending}
							>
								<FileText />
								转成文章
							</DropdownMenuItem>
							<DropdownMenuSeparator />
							<DropdownMenuItem
								variant="destructive"
								onClick={() => {
									setDeleting(row);
									setDeleteOpen(true);
								}}
								disabled={!canManage}
							>
								<Trash2 />
								删除
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				);
			},
		},
	];

	return (
		<Tabs
			value={typeFilter}
			onValueChange={(value) => {
				setTypeFilter(value as TypeFilter);
				setPage(1);
			}}
			className="h-full min-w-0"
		>
			<PageShell
				title="笔记"
				sticky={
					<div className="flex flex-wrap items-center gap-3 pt-1">
						<TabsList aria-label="类型筛选" className="min-w-0 border-b-0">
							<TabsTrigger value="all">
								全部
								{counts ? <TabsCount>{counts.all}</TabsCount> : null}
							</TabsTrigger>
							{visibleTypes.map((type) => (
								<TabsTrigger key={type} value={type}>
									{NOTE_TYPE_LABELS[type]}
									{counts ? <TabsCount>{counts[type]}</TabsCount> : null}
								</TabsTrigger>
							))}
							<TabsTrigger value="notebooks">
								笔记本
								{notebooks.data ? (
									<TabsCount>{notebooks.data.length}</TabsCount>
								) : null}
							</TabsTrigger>
							<TabsTrigger value="progress" title="仓库活动的自动汇总，只读">
								仓库进展
							</TabsTrigger>
						</TabsList>
						{!isSpecialTab && (
							<div className="min-w-48 max-w-72 flex-1">
								<SearchInput
									controlSize="sm"
									aria-label="搜索笔记"
									defaultValue={keyword}
									placeholder="搜索笔记"
									onSearch={(value) => {
										setKeyword(value.trim());
										setPage(1);
									}}
								/>
							</div>
						)}
					</div>
				}
			>
				{canManage && !isSpecialTab ? (
					<NoteQuickCapture todayCount={counts?.today} onOpenFull={openCreate} />
				) : null}
				<TabsContent value={typeFilter} className="flex min-h-0 flex-1 flex-col">
					{typeFilter === "notebooks" ? (
						<NoteNotebooksPanel />
					) : typeFilter === "progress" ? (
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
	);
}
