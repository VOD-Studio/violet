import {
	type AdminPostListItem,
	type AdminPostSortKey,
	type AdminPostStatusCounts,
	useAdminPostCounts,
	useAdminPosts,
} from "@entities/post/api/admin-list";
import type { PostSource } from "@entities/post/model/types";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import {
	useBatchAction,
	useDeletePost,
	useHardDeletePost,
	useReorderPosts,
	useRestorePost,
	useSetFeatured,
	useUpdatePostStatus,
} from "@features/admin-posts/api/mutations";
import type { PostBatchAction } from "@features/admin-posts/model/types";
import { PostMarkdownImport } from "@features/admin-posts/ui/PostMarkdownImport";
import { PostPreviewDialog } from "@features/admin-posts/ui/PostPreviewDialog";
import { PostScheduleDialog } from "@features/admin-posts/ui/PostScheduleDialog";
import { PostViewsDialog } from "@features/admin-posts/ui/PostViewsDialog";
import { useAdminSeries } from "@features/admin-series/api/queries";
import type { AdminSeriesListItem } from "@features/admin-series/model/types";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import { useMe } from "@features/auth/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useTags } from "@features/tags/api/queries";
import { formatDate, formatDateTime } from "@shared/lib/date";
import { imageUrl } from "@shared/lib/image-url";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
	Button,
	Checkbox,
	ConfirmDialog,
	DataTable,
	type DataTableColumn,
	type DataTableSort,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
	Empty,
	Input,
	iconProps,
	Popover,
	PopoverContent,
	PopoverTrigger,
	SearchInput,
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
	Tag,
} from "@violet/ui";
import {
	Archive,
	CalendarClock,
	ChevronDown,
	Ellipsis,
	Eye,
	FileEdit,
	FileText,
	FolderKanban,
	Link2,
	Pencil,
	Pin,
	Plus,
	RotateCcw,
	Rss,
	Send,
	Star,
	StarOff,
	Tag as TagIcon,
	Trash2,
	Undo2,
	X,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { Tag as TagEntity } from "@/entities/tag/model/types";

/**
 * /admin/posts - 文章清单页
 *
 * 状态页签（带计数）+ 系列管理入口、多维度筛选（关键词 / 标签 / 系列 / 来源）、
 * 服务端分页与排序；保持 PageShell → DataTable 内部滚动高度链。
 */
export const Route = createFileRoute("/admin/posts/")({
	component: AdminPostsPage,
	validateSearch: ({ status }: Record<string, unknown>): { status?: string } =>
		STATUS_OPTIONS.some((option) => option.value !== "all" && option.value === status)
			? { status: String(status) }
			: {},
});

const STATUS_META: Record<string, { label: string; dot: string }> = {
	draft: { label: "草稿", dot: "border-[1.5px] border-muted-foreground/55 bg-transparent" },
	scheduled: { label: "定时", dot: "bg-decoration" },
	published: { label: "已发布", dot: "bg-emerald-500" },
	archived: { label: "已归档", dot: "bg-muted-foreground/45" },
};

const STATUS_OPTIONS: readonly {
	value: keyof AdminPostStatusCounts;
	label: string;
}[] = [
	{ value: "all", label: "全部" },
	{ value: "published", label: "已发布" },
	{ value: "draft", label: "草稿" },
	{ value: "scheduled", label: "定时" },
	{ value: "archived", label: "已归档" },
	{ value: "trashed", label: "回收站" },
];

const PAGE_SIZE = 20;

const SORTABLE_KEYS = new Set<AdminPostSortKey>(["view_count", "comment_count", "updated_at"]);

/** 批量操作 -> 中文动词，用于确认文案与 toast */
const BATCH_ACTION_LABEL: Record<PostBatchAction, string> = {
	delete: "删除",
	hard_delete: "彻底删除",
	publish: "发布",
	archive: "归档",
	feature: "置顶",
	unfeature: "取消置顶",
	restore: "恢复",
};

function AdminPostsPage() {
	const navigate = useNavigate();
	const { status = "all" } = Route.useSearch();
	const activeTab = useRef<HTMLButtonElement>(null);
	const [scheduleTarget, setScheduleTarget] = useState<{
		post: AdminPostListItem;
		opener: HTMLButtonElement | null;
	} | null>(null);
	const schedulePost = useUpdatePostStatus();

	const [keyword, setKeyword] = useState("");
	const [searchKey, setSearchKey] = useState(0);
	const [selectedTags, setSelectedTags] = useState<string[]>([]);
	const [selectedSeries, setSelectedSeries] = useState<string>("all");
	const [selectedSource, setSelectedSource] = useState<"all" | PostSource>("all");
	const [sort, setSort] = useState<DataTableSort | null>(null);
	const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
	const deselect = (id: string) => {
		setSelectedIds((current) => {
			if (!current.has(id)) return current;
			const next = new Set(current);
			next.delete(id);
			return next;
		});
	};

	const [deleteOpen, setDeleteOpen] = useState(false);
	const [deleting, setDeleting] = useState<AdminPostListItem | null>(null);
	const [viewingPost, setViewingPost] = useState<AdminPostListItem | null>(null);
	// 需二次确认的批量操作（delete / hard_delete）；其余操作直接执行
	const [pendingBulk, setPendingBulk] = useState<PostBatchAction | null>(null);
	const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
	const [bulkDeleteIds, setBulkDeleteIds] = useState<string[]>([]);

	const canCreate = useHasPermission("post:create");
	const canReorder = useHasPermission("post:publish");
	const canView = useHasPermission("post:view");
	const canViewSeries = useHasPermission("series:view");
	const { data: me } = useMe({ enabled: true });
	const { data: tags = [] } = useTags();
	const { data: statusCounts } = useAdminPostCounts();
	const { data: seriesList } = useAdminSeries(
		{ page: 1, limit: 100 },
		{ enabled: canViewSeries },
	);

	const sortKey =
		sort && SORTABLE_KEYS.has(sort.key as AdminPostSortKey)
			? (sort.key as AdminPostSortKey)
			: undefined;

	const { data, isLoading, error, refetch, pagination, setPage } = usePagedQuery(
		useAdminPosts,
		{
			status: status === "all" ? undefined : status,
			keyword: keyword || undefined,
			tags: selectedTags.length > 0 ? selectedTags : undefined,
			series_id: selectedSeries === "all" ? undefined : selectedSeries,
			source: selectedSource === "all" ? undefined : selectedSource,
			sort: sortKey,
			order: sortKey ? sort?.order : undefined,
		},
		{ initialPageSize: PAGE_SIZE },
	);

	// 浏览器前进、后退和侧栏深链同样改变数据集，不能保留上一个标签的跨页勾选。
	const [previousStatus, setPreviousStatus] = useState(status);
	if (previousStatus !== status) {
		setPreviousStatus(status);
		setPage(1);
		setSelectedIds(new Set());
	}
	const deletePost = useDeletePost(deleting?.id ?? "");
	const hardDeletePost = useHardDeletePost(deleting?.id ?? "");
	const batchMut = useBatchAction();
	const reorderPosts = useReorderPosts();
	const reorderLock = useRef(false);
	const [optimisticPosts, setOptimisticPosts] = useState<AdminPostListItem[] | null>(null);

	const posts = data?.data ?? [];
	const seriesItems = seriesList?.data ?? [];
	const totalSeries = seriesList?.pagination?.total;
	const hasActiveFilters =
		keyword.trim().length > 0 ||
		selectedTags.length > 0 ||
		selectedSeries !== "all" ||
		selectedSource !== "all";

	const handleReorder = async (ordered: AdminPostListItem[], expected: AdminPostListItem[]) => {
		if (
			reorderLock.current ||
			!canReorder ||
			status === "trashed" ||
			status === "scheduled" ||
			sortKey !== undefined
		)
			return;
		reorderLock.current = true;
		const movedIds = new Set(expected.map((post) => post.id));
		let index = 0;
		setOptimisticPosts(posts.map((post) => (movedIds.has(post.id) ? ordered[index++] : post)));
		try {
			await reorderPosts.mutateAsync({
				expected_ids: expected.map((post) => post.id),
				ids: ordered.map((post) => post.id),
			});
			toast.success("文章顺序已保存");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "保存文章顺序失败");
			throw err;
		} finally {
			setOptimisticPosts(null);
			reorderLock.current = false;
		}
	};

	const handleStatusChange = (v: string) => {
		void navigate({ to: "/admin/posts", search: v === "all" ? {} : { status: v } });
	};

	// 任意筛选或排序改变时重置分页与选中（数据集已变）
	const resetViewSelection = () => {
		setPage(1);
		setSelectedIds(new Set());
	};

	const handleSearch = (v: string) => {
		setKeyword(v);
		resetViewSelection();
	};

	const handleTagsChange = (slugs: string[]) => {
		setSelectedTags(slugs);
		resetViewSelection();
	};

	const handleSeriesChange = (next: string) => {
		setSelectedSeries(next);
		resetViewSelection();
	};

	const handleSourceChange = (next: string) => {
		setSelectedSource(next === "original" || next === "repost" ? next : "all");
		resetViewSelection();
	};

	const handleSortChange = (next: DataTableSort) => {
		// 降序 → 升序 → 恢复默认手动顺序，便于随时切回拖拽排布。
		if (!sort || sort.key !== next.key) {
			setSort({ key: next.key, order: "desc" });
		} else if (sort.order === "desc") {
			setSort({ key: next.key, order: "asc" });
		} else {
			setSort(null);
		}
		setPage(1);
	};

	const clearFilters = () => {
		setKeyword("");
		setSearchKey((k) => k + 1);
		setSelectedTags([]);
		setSelectedSeries("all");
		setSelectedSource("all");
		resetViewSelection();
	};

	const confirmDelete = () => {
		if (!deleting?.id) return;
		const mutation = status === "trashed" ? hardDeletePost : deletePost;
		mutation.mutate(undefined, {
			onSuccess: () => {
				toast.success(status === "trashed" ? "文章已彻底删除" : "文章已移至回收站");
				deselect(deleting.id);
				setDeleteOpen(false);
			},
			onError: (err) => toast.error(err.message),
		});
	};

	// 直接执行的批量操作（无需二次确认）
	const runBulk = (action: PostBatchAction) => {
		if (selectedIds.size === 0) return;
		batchMut.mutate(
			{ ids: [...selectedIds], action },
			{
				onSuccess: (res) => {
					toast.success(`已${BATCH_ACTION_LABEL[action]} ${res.affected} 篇文章`);
					setSelectedIds(new Set());
				},
				onError: (err) => toast.error(err.message),
			},
		);
	};

	// 二次确认后执行的批量删除 / 彻底删除
	const confirmBulk = () => {
		if (!pendingBulk || bulkDeleteIds.length === 0) return;
		batchMut.mutate(
			{ ids: bulkDeleteIds, action: pendingBulk },
			{
				onSuccess: (res) => {
					toast.success(`已${BATCH_ACTION_LABEL[pendingBulk]} ${res.affected} 篇文章`);
					setSelectedIds(new Set());
					setBulkDeleteOpen(false);
				},
				onError: (err) => toast.error(err.message),
			},
		);
	};

	const columns: DataTableColumn<AdminPostListItem>[] = [
		{
			key: "title",
			header: "标题",
			hideable: false,
			width: "260px",
			cell: (row) => (
				<div className="flex min-w-0 items-center gap-3 py-1">
					{row.cover_image ? (
						<img
							src={imageUrl(row.cover_image, { w: 96, format: "webp" })}
							alt=""
							loading="lazy"
							className="h-8 w-12 shrink-0 rounded-md object-cover"
						/>
					) : (
						<span
							aria-hidden="true"
							className="flex h-8 w-12 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
						>
							<FileText {...iconProps(14)} />
						</span>
					)}
					<div className="min-w-0 flex-1">
						<div className="flex min-w-0 items-center gap-1.5">
							<button
								type="button"
								onClick={() =>
									navigate({
										to: "/admin/posts/$id",
										params: { id: row.id },
										state: { post: row } as Record<string, unknown>,
									})
								}
								className="truncate text-left font-medium text-foreground hover:text-primary hover:underline focus-visible:rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
								title={row.title}
							>
								{row.title}
							</button>
							{row.is_featured ? (
								<Tag
									size="xs"
									icon={<Pin />}
									className="shrink-0"
									aria-label="精选置顶"
								>
									置顶
								</Tag>
							) : null}
						</div>
						<div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
							<span className="truncate font-mono">/blog/{row.slug}</span>
							{row.canonical_url ? (
								<span className="shrink-0 rounded-full bg-muted px-1.5 py-0 text-[11px] leading-4.5 text-muted-foreground">
									转载
								</span>
							) : null}
						</div>
					</div>
				</div>
			),
		},
		{
			key: "status",
			header: "状态",
			width: "120px",
			cell: (row) => {
				if (status === "trashed") {
					return (
						<span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
							<span
								aria-hidden="true"
								className="size-1.5 shrink-0 rounded-full bg-destructive"
							/>
							已删除
						</span>
					);
				}
				const meta = STATUS_META[row.status] ?? {
					label: row.status,
					dot: "bg-muted-foreground/45",
				};
				return (
					<div className="flex flex-col items-start gap-0.5">
						<span className="inline-flex items-center gap-2 text-xs text-foreground">
							<span
								aria-hidden="true"
								className={`size-1.5 shrink-0 rounded-full ${meta.dot}`}
							/>
							{meta.label}
						</span>
						{row.status === "scheduled" && row.scheduled_at ? (
							<time
								dateTime={row.scheduled_at}
								title={formatDateTime(row.scheduled_at)}
								className="whitespace-nowrap pl-3.5 text-[11px] text-muted-foreground tabular-nums"
							>
								{formatDateTime(row.scheduled_at)}
							</time>
						) : null}
					</div>
				);
			},
		},
		{
			key: "series",
			header: "系列",
			width: "112px",
			ellipsis: true,
			cell: (row) =>
				row.series ? (
					<span
						className="block truncate text-xs text-muted-foreground"
						title={
							row.series.chapter_no
								? `${row.series.title} · 第 ${row.series.chapter_no} 章`
								: row.series.title
						}
					>
						{row.series.title}
					</span>
				) : (
					<span className="text-xs text-muted-foreground">—</span>
				),
		},
		{
			key: "tags",
			header: "标签",
			width: "128px",
			cell: (row) =>
				row.tags.length > 0 ? (
					<div className="flex flex-wrap items-center gap-1">
						{row.tags.slice(0, 2).map((t) => (
							<Tag key={t} size="xs">
								{t}
							</Tag>
						))}
						{row.tags.length > 2 ? (
							<span className="text-xs text-muted-foreground tabular-nums">
								+{row.tags.length - 2}
							</span>
						) : null}
					</div>
				) : (
					<span className="text-xs text-muted-foreground">—</span>
				),
		},
		{
			key: "view_count",
			header: "浏览",
			width: "64px",
			align: "right",
			sortable: true,
			stopClickPropagation: true,
			cell: (row) => {
				const showZeroAsDash =
					row.view_count === 0 && (row.status === "draft" || row.status === "scheduled");
				return (
					<Button
						variant="ghost"
						size="sm"
						className="h-7 px-1.5 text-xs tabular-nums"
						disabled={!canView}
						aria-label={`查看「${row.title}」的浏览记录，累计 ${row.view_count} 次`}
						onClick={() => setViewingPost(row)}
					>
						{showZeroAsDash ? "—" : row.view_count.toLocaleString()}
					</Button>
				);
			},
		},
		{
			key: "comment_count",
			header: "评论",
			width: "54px",
			align: "right",
			sortable: true,
			cell: (row) => {
				const count = row.comment_count ?? 0;
				const showZeroAsDash =
					count === 0 && (row.status === "draft" || row.status === "scheduled");
				return (
					<span className="text-xs text-muted-foreground tabular-nums">
						{showZeroAsDash ? "—" : count.toLocaleString()}
					</span>
				);
			},
		},
		{
			key: "updated_at",
			header: "更新",
			width: "76px",
			sortable: true,
			cell: (row) =>
				row.updated_at ? (
					<time
						dateTime={row.updated_at}
						title={formatDateTime(row.updated_at)}
						className="whitespace-nowrap font-mono text-xs text-muted-foreground tabular-nums"
					>
						{formatDate(row.updated_at, "month-day")}
					</time>
				) : (
					<span className="text-xs text-muted-foreground">—</span>
				),
		},
		{
			key: "actions_col",
			header: "操作",
			sticky: "right",
			hideable: false,
			stopClickPropagation: true,
			width: "72px",
			cell: (row) => (
				<RowActions
					row={row}
					viewStatus={status}
					currentUserId={me?.id}
					onSchedule={(post, opener) => setScheduleTarget({ post, opener })}
					onStatusChanged={(id, opener) => {
						deselect(id);
						if (!opener?.isConnected && document.activeElement === document.body)
							activeTab.current?.focus();
					}}
					onDelete={(p) => {
						setDeleting(p);
						setDeleteOpen(true);
					}}
				/>
			),
		},
	];

	return (
		<Tabs value={status} onValueChange={handleStatusChange} className="h-full min-w-0">
			<PageShell
				title="文章"
				action={
					canCreate ? (
						<div className="flex flex-wrap justify-end gap-2">
							<PostMarkdownImport />
							<Button
								variant="primary"
								size="sm"
								onClick={() => navigate({ to: "/admin/posts/new" })}
							>
								<Plus {...iconProps(14)} />
								写文章
							</Button>
						</div>
					) : null
				}
				sticky={
					<>
						<div
							className="flex flex-wrap items-center gap-3 border-b border-edge-hairline"
							inert={reorderPosts.isPending}
						>
							<TabsList aria-label="文章状态" className="-mb-px border-b-0">
								{STATUS_OPTIONS.map(({ value, label }) => (
									<TabsTrigger
										key={value}
										value={value}
										ref={status === value ? activeTab : undefined}
									>
										{label}
										{statusCounts !== undefined ? (
											<TabsCount>{statusCounts[value]}</TabsCount>
										) : null}
									</TabsTrigger>
								))}
							</TabsList>
							{canViewSeries ? (
								<>
									<span
										aria-hidden="true"
										className="hidden h-4 w-px bg-border sm:inline-block"
									/>
									<Link
										to="/admin/series"
										className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
									>
										<span>系列</span>
										{totalSeries !== undefined ? (
											<span className="text-xs tabular-nums">
												{totalSeries}
											</span>
										) : null}
									</Link>
								</>
							) : null}
						</div>
						<div
							className="flex flex-wrap items-center gap-2 pt-3"
							inert={reorderPosts.isPending}
						>
							<div className="min-w-50 max-w-70 flex-1">
								<SearchInput
									key={searchKey}
									controlSize="sm"
									aria-label="搜索文章标题或正文"
									defaultValue=""
									placeholder="搜索标题或正文..."
									onSearch={handleSearch}
								/>
							</div>
							<TagFilter
								tags={tags}
								selected={selectedTags}
								onChange={handleTagsChange}
							/>
							{canViewSeries ? (
								<SeriesFilter
									series={seriesItems}
									value={selectedSeries}
									onChange={handleSeriesChange}
								/>
							) : null}
							<Select value={selectedSource} onValueChange={handleSourceChange}>
								<SelectTrigger
									controlSize="sm"
									aria-label="按来源筛选"
									className="w-auto min-w-26 gap-1.5"
								>
									<Rss {...iconProps(14, "text-muted-foreground")} />
									<SelectValue placeholder="来源" />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="all">全部来源</SelectItem>
									<SelectItem value="original">原创</SelectItem>
									<SelectItem value="repost">转载</SelectItem>
								</SelectContent>
							</Select>
							{hasActiveFilters ? (
								<Button variant="ghost" size="sm" onClick={clearFilters}>
									<X {...iconProps(14)} />
									清除筛选
								</Button>
							) : null}
							<span className="ml-auto text-sm text-muted-foreground">
								共{" "}
								<strong className="font-medium text-foreground tabular-nums">
									{pagination.total}
								</strong>{" "}
								篇
							</span>
						</div>
					</>
				}
			>
				<TabsContent
					value={status}
					className="flex min-h-0 flex-1 flex-col"
					inert={reorderPosts.isPending}
				>
					<DataTable<AdminPostListItem>
						data={optimisticPosts ?? posts}
						sort={sort}
						onSortChange={handleSortChange}
						rowReorder={
							canReorder &&
							status !== "trashed" &&
							status !== "scheduled" &&
							sortKey === undefined
								? {
										getLabel: (post) => post.title,
										getGroup: (post) =>
											post.is_featured ? "featured" : "regular",
										disabled: reorderPosts.isPending || batchMut.isPending,
										onReorder: (ordered, expected) =>
											void handleReorder(ordered, expected),
									}
								: undefined
						}
						columns={columns}
						keyExtractor={(row) => row.id}
						pagination={pagination}
						selectable={canCreate}
						selectedIds={selectedIds}
						onSelectionChange={setSelectedIds}
						bulkActions={
							status === "trashed" ? (
								<>
									<Button
										variant="outline"
										size="sm"
										onClick={() => runBulk("restore")}
										disabled={batchMut.isPending}
									>
										<RotateCcw {...iconProps(14)} />
										恢复
									</Button>
									<Button
										variant="destructive"
										size="sm"
										onClick={() => {
											setPendingBulk("hard_delete");
											setBulkDeleteIds([...selectedIds]);
											setBulkDeleteOpen(true);
										}}
										disabled={batchMut.isPending}
									>
										<Trash2 {...iconProps(14)} />
										彻底删除
									</Button>
								</>
							) : (
								<>
									<Button
										variant="outline"
										size="sm"
										onClick={() => runBulk("publish")}
										disabled={batchMut.isPending}
									>
										<Send {...iconProps(14)} />
										发布
									</Button>
									<Button
										variant="outline"
										size="sm"
										onClick={() => runBulk("archive")}
										disabled={batchMut.isPending}
									>
										<Archive {...iconProps(14)} />
										归档
									</Button>
									{canCreate && canReorder ? (
										<>
											<Button
												variant="outline"
												size="sm"
												onClick={() => runBulk("feature")}
												disabled={batchMut.isPending}
											>
												<Star {...iconProps(14)} />
												置顶
											</Button>
											<Button
												variant="outline"
												size="sm"
												onClick={() => runBulk("unfeature")}
												disabled={batchMut.isPending}
											>
												<StarOff {...iconProps(14)} />
												取消置顶
											</Button>
										</>
									) : null}
									<Button
										variant="destructive"
										size="sm"
										onClick={() => {
											setPendingBulk("delete");
											setBulkDeleteIds([...selectedIds]);
											setBulkDeleteOpen(true);
										}}
										disabled={batchMut.isPending}
									>
										<Trash2 {...iconProps(14)} />
										移到回收站
									</Button>
								</>
							)
						}
						loading={isLoading}
						error={error ? new Error(error.message) : null}
						onRetry={() => refetch()}
						filtered={hasActiveFilters}
						filteredAction={
							hasActiveFilters ? (
								<Button variant="outline" size="sm" onClick={clearFilters}>
									清除筛选
								</Button>
							) : undefined
						}
						rowClassName={(row) => (row.is_featured ? "bg-primary/5" : "")}
						storageKey="admin-posts-columns-v2"
						caption="文章列表"
						emptyTitle="暂无文章"
						emptyDescription={
							status === "scheduled"
								? "还没有定时发布的文章"
								: status === "trashed"
									? "回收站里没有文章"
									: "还没有任何文章"
						}
						emptyAction={
							canCreate && status !== "trashed" ? (
								<Button
									size="sm"
									onClick={() => navigate({ to: "/admin/posts/new" })}
								>
									<Plus {...iconProps(14)} />
									写文章
								</Button>
							) : undefined
						}
					/>
				</TabsContent>
				{scheduleTarget && (
					<PostScheduleDialog
						scheduledAt={scheduleTarget.post.scheduled_at}
						onClose={() => setScheduleTarget(null)}
						restoreFocus={() =>
							(scheduleTarget.opener?.isConnected
								? scheduleTarget.opener
								: activeTab.current
							)?.focus()
						}
						onConfirm={async (instant) => {
							await schedulePost.mutateAsync({
								id: scheduleTarget.post.id,
								status: "scheduled",
								scheduled_at: instant,
							});
							deselect(scheduleTarget.post.id);
							toast.success("定时发布计划已保存");
						}}
					/>
				)}
				{viewingPost && canView ? (
					<PostViewsDialog post={viewingPost} onClose={() => setViewingPost(null)} />
				) : null}
				<ConfirmDialog
					open={deleteOpen}
					onOpenChange={setDeleteOpen}
					onConfirm={confirmDelete}
					title={status === "trashed" ? "确认彻底删除文章" : "移到回收站"}
					description={
						status === "trashed"
							? `确定要彻底删除文章「${deleting?.title}」吗？此操作无法恢复！`
							: `确定要将文章「${deleting?.title}」移至回收站吗？后续可从回收站恢复。`
					}
					confirmLabel={status === "trashed" ? "彻底删除" : "移到回收站"}
					loading={status === "trashed" ? hardDeletePost.isPending : deletePost.isPending}
				/>
				<ConfirmDialog
					open={bulkDeleteOpen}
					onOpenChange={setBulkDeleteOpen}
					onConfirm={confirmBulk}
					title={pendingBulk === "hard_delete" ? "确认彻底删除" : "批量移到回收站"}
					description={
						pendingBulk === "hard_delete"
							? `确定要彻底删除选中的 ${bulkDeleteIds.length} 篇文章吗？此操作无法恢复！`
							: `确定要将选中的 ${bulkDeleteIds.length} 篇文章移至回收站吗？后续可恢复。`
					}
					confirmLabel={pendingBulk === "hard_delete" ? "彻底删除" : "移到回收站"}
					loading={batchMut.isPending}
				/>
			</PageShell>
		</Tabs>
	);
}

interface RowActionsProps {
	row: AdminPostListItem;
	viewStatus: string;
	currentUserId?: string;
	onDelete: (post: AdminPostListItem) => void;
	onSchedule: (post: AdminPostListItem, opener: HTMLButtonElement | null) => void;
	onStatusChanged: (id: string, opener: HTMLButtonElement | null) => void;
}

/** 提供公开浏览、非公开预览、复制链接与受权限保护的文章操作。 */
function RowActions({
	row,
	viewStatus,
	currentUserId,
	onDelete,
	onSchedule,
	onStatusChanged,
}: RowActionsProps) {
	const navigate = useNavigate();
	const updateStatus = useUpdatePostStatus();
	const menuButton = useRef<HTMLButtonElement>(null);
	const openingSchedule = useRef(false);
	const setFeatured = useSetFeatured(row.id);
	const restorePost = useRestorePost(row.id);

	const [previewOpen, setPreviewOpen] = useState(false);
	const canView = useHasPermission("post:view");
	const isOwner = !!row.author_id && row.author_id === currentUserId;
	const hasUpdate = useHasPermission("post:update");
	const hasPublish = useHasPermission("post:publish");
	const hasDelete = useHasPermission("post:delete");

	const canEdit = isOwner || hasUpdate;
	const canPublish = isOwner || hasPublish;
	const canDelete = isOwner || hasDelete;
	const canFeature = hasPublish;
	const canHardDelete = hasDelete;

	const changeStatus = async (status: "draft" | "published" | "archived") => {
		const opener = menuButton.current;
		try {
			await updateStatus.mutateAsync({ id: row.id, status });
			toast.success("状态已更新");
			onStatusChanged(row.id, opener);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "更新状态失败");
		}
	};

	const toggleFeatured = () => {
		setFeatured.mutate(
			{ is_featured: !row.is_featured },
			{
				onSuccess: () => toast.success(row.is_featured ? "已取消置顶" : "已置顶"),
				onError: (err) => toast.error(err.message),
			},
		);
	};

	const handleRestore = () => {
		restorePost.mutate(undefined, {
			onSuccess: () => toast.success("文章已恢复"),
			onError: (err) => toast.error(err.message),
		});
	};

	const copyLink = async () => {
		const url = `${window.location.origin}/blog/${encodeURIComponent(row.slug)}`;
		try {
			await navigator.clipboard.writeText(url);
			toast.success("已复制文章链接");
		} catch {
			toast.error("复制链接失败");
		}
	};

	if (viewStatus === "trashed") {
		return (
			<div className="flex items-center justify-end gap-0.5 text-muted-foreground">
				{canDelete ? (
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						aria-label={`恢复 ${row.title}`}
						title="恢复"
						onClick={handleRestore}
						disabled={restorePost.isPending}
					>
						<Undo2 {...iconProps(14)} />
					</Button>
				) : null}
				{canHardDelete ? (
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						aria-label={`彻底删除 ${row.title}`}
						title="彻底删除"
						className="hover:bg-destructive/10 hover:text-destructive"
						onClick={() => onDelete(row)}
					>
						<Trash2 {...iconProps(14)} />
					</Button>
				) : null}
			</div>
		);
	}

	return (
		<div className="flex items-center justify-end gap-0.5 text-muted-foreground">
			{canView ? (
				row.status === "published" ? (
					<Button
						asChild
						iconOnly
						variant="ghost"
						size="sm"
						className="opacity-70 hover:opacity-100 focus-visible:opacity-100"
						aria-label={`浏览 ${row.title}`}
					>
						<a
							href={`/blog/${encodeURIComponent(row.slug)}`}
							target="_blank"
							rel="noopener noreferrer"
						>
							<Eye {...iconProps(14)} />
						</a>
					</Button>
				) : (
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						className="opacity-70 hover:opacity-100 focus-visible:opacity-100"
						aria-label={`预览 ${row.title}`}
						onClick={() => setPreviewOpen(true)}
					>
						<Eye {...iconProps(14)} />
					</Button>
				)
			) : null}
			{previewOpen ? (
				<PostPreviewDialog postId={row.id} onClose={() => setPreviewOpen(false)} />
			) : null}
			{canEdit || canPublish || canDelete || canFeature ? (
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button
							ref={menuButton}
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
					<DropdownMenuContent
						align="end"
						onCloseAutoFocus={(event) => {
							if (openingSchedule.current) {
								event.preventDefault();
								openingSchedule.current = false;
							}
						}}
					>
						{canEdit ? (
							<DropdownMenuItem
								onClick={() =>
									navigate({
										to: "/admin/posts/$id",
										params: { id: row.id },
										state: { post: row } as Record<string, unknown>,
									})
								}
							>
								<Pencil />
								编辑
							</DropdownMenuItem>
						) : null}
						<DropdownMenuItem onClick={() => void copyLink()}>
							<Link2 />
							复制链接
						</DropdownMenuItem>
						{canPublish ? (
							<>
								<DropdownMenuSeparator />
								{(row.status === "draft" || row.status === "scheduled") && (
									<DropdownMenuItem
										disabled={updateStatus.isPending}
										onSelect={() => {
											openingSchedule.current = true;
											onSchedule(row, menuButton.current);
										}}
									>
										<CalendarClock />
										{row.status === "scheduled" ? "修改定时时间" : "定时发布"}
									</DropdownMenuItem>
								)}
								{row.status !== "published" ? (
									<DropdownMenuItem
										disabled={updateStatus.isPending}
										onClick={() => changeStatus("published")}
									>
										<Send />
										{row.status === "scheduled" ? "立即发布" : "发布"}
									</DropdownMenuItem>
								) : null}
								{row.status !== "draft" ? (
									<DropdownMenuItem
										disabled={updateStatus.isPending}
										onClick={() => changeStatus("draft")}
									>
										<FileEdit />
										{row.status === "scheduled"
											? "取消定时（回到草稿）"
											: "移至草稿"}
									</DropdownMenuItem>
								) : null}
								{row.status !== "archived" ? (
									<DropdownMenuItem onClick={() => changeStatus("archived")}>
										<Archive />
										归档
									</DropdownMenuItem>
								) : null}
							</>
						) : null}
						{canFeature ? (
							<>
								<DropdownMenuSeparator />
								<DropdownMenuItem
									onClick={toggleFeatured}
									disabled={setFeatured.isPending}
								>
									<Pin />
									{row.is_featured ? "取消置顶" : "置顶"}
								</DropdownMenuItem>
							</>
						) : null}
						{canDelete ? (
							<>
								<DropdownMenuSeparator />
								<DropdownMenuItem
									variant="destructive"
									onClick={() => onDelete(row)}
								>
									<Trash2 />
									移到回收站
								</DropdownMenuItem>
							</>
						) : null}
					</DropdownMenuContent>
				</DropdownMenu>
			) : null}
		</div>
	);
}

/** 按系列筛选文章（含「全部系列」「未归属系列」及各系列）。 */
function SeriesFilter({
	series,
	value,
	onChange,
}: {
	series: AdminSeriesListItem[];
	value: string;
	onChange: (next: string) => void;
}) {
	return (
		<Select value={value} onValueChange={onChange}>
			<SelectTrigger
				controlSize="sm"
				aria-label="按系列筛选"
				className="w-auto min-w-28 max-w-48 gap-1.5"
			>
				<FolderKanban {...iconProps(14, "shrink-0 text-muted-foreground")} />
				<SelectValue placeholder="系列" />
			</SelectTrigger>
			<SelectContent>
				<SelectItem value="all">全部系列</SelectItem>
				<SelectItem value="none">未归属系列</SelectItem>
				{series.map((s) => (
					<SelectItem key={s.id} value={s.id}>
						{s.title}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

/**
 * TagFilter - 标签多选筛选器（值为标签 slug 列表，AND 关系由后端过滤）。
 */
function TagFilter({
	tags,
	selected,
	onChange,
}: {
	tags: TagEntity[];
	selected: string[];
	onChange: (slugs: string[]) => void;
}) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");

	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q) return tags;
		return tags.filter(
			(t) => t.name.toLowerCase().includes(q) || t.slug.toLowerCase().includes(q),
		);
	}, [tags, query]);

	const toggle = (slug: string) => {
		onChange(
			selected.includes(slug) ? selected.filter((s) => s !== slug) : [...selected, slug],
		);
	};

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<Button variant="outline" size="sm" className="h-8 gap-1.5">
					<TagIcon {...iconProps(14)} />
					<span>标签</span>
					{selected.length > 0 ? (
						<span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-medium text-primary-foreground tabular-nums">
							{selected.length}
						</span>
					) : null}
					<ChevronDown {...iconProps(12, "opacity-50")} />
				</Button>
			</PopoverTrigger>
			<PopoverContent className="w-60 p-0" align="start">
				<div className="border-b p-2">
					<Input
						type="search"
						variant="plain"
						aria-label="搜索标签"
						placeholder="搜索标签..."
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						controlSize="sm"
					/>
				</div>
				<div className="max-h-60 overflow-y-auto p-1">
					{filtered.length === 0 ? (
						<Empty variant="compact" title="没有匹配的标签" />
					) : (
						filtered.map((t) => {
							const checked = selected.includes(t.slug);
							return (
								<button
									key={t.id}
									type="button"
									className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
									onClick={() => toggle(t.slug)}
								>
									<Checkbox
										checked={checked}
										tabIndex={-1}
										className="pointer-events-none"
									/>
									<span className="flex-1 truncate">{t.name}</span>
									<span className="shrink-0 text-xs text-muted-foreground">
										{t.slug}
									</span>
								</button>
							);
						})
					)}
				</div>
				<div className="flex items-center justify-between border-t p-2">
					<Button
						variant="ghost"
						size="sm"
						disabled={selected.length === 0}
						onClick={() => onChange([])}
					>
						清除
					</Button>
					<Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
						完成
					</Button>
				</div>
			</PopoverContent>
		</Popover>
	);
}
