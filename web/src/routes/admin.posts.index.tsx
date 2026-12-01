import {
	type AdminPostListItem,
	adminPostsRootKey,
	useAdminPosts,
} from "@entities/post/api/admin-list";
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
import { adminSeriesKeys } from "@features/admin-series/api/keys";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import { useMe } from "@features/auth/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useTags } from "@features/tags/api/queries";
import { formatDateTime } from "@shared/lib/date";
import { imageUrl } from "@shared/lib/image-url";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
	Badge,
	Button,
	Checkbox,
	ConfirmDialog,
	DataTable,
	type DataTableColumn,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
	Input,
	iconProps,
	Popover,
	PopoverContent,
	PopoverTrigger,
	SearchInput,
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
	Pencil,
	Pin,
	Plus,
	RotateCcw,
	Send,
	Star,
	StarOff,
	Tag as TagIcon,
	Trash2,
	Undo2,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { Tag as TagEntity } from "@/entities/tag/model/types";

/**
 * /admin/posts - 文章管理列表页
 *
 * 复用 PageShell + DataTable：标题 / 状态 Badge / 浏览量 / 标签 / 发布时间 / 操作。
 * 顶部「新建文章」跳转编辑器全屏页；状态筛选 + 服务端分页。
 */
export const Route = createFileRoute("/admin/posts/")({
	component: AdminPostsPage,
	validateSearch: ({ status }: Record<string, unknown>): { status?: string } =>
		STATUS_OPTIONS.some((option) => option.value !== "all" && option.value === status)
			? { status: String(status) }
			: {},
});

const STATUS_META: Record<string, { label: string; tone: "neutral" | "ok" | "off" }> = {
	draft: { label: "草稿", tone: "neutral" },
	scheduled: { label: "定时", tone: "neutral" },
	published: { label: "已发布", tone: "ok" },
	archived: { label: "已归档", tone: "off" },
};

const STATUS_OPTIONS = [
	{ value: "all", label: "全部" },
	{ value: "published", label: "已发布" },
	{ value: "draft", label: "草稿" },
	{ value: "scheduled", label: "定时" },
	{ value: "archived", label: "已归档" },
	{ value: "trashed", label: "回收站" },
];

const PAGE_SIZE = 50;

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
	const queryClient = useQueryClient();
	const { status = "all" } = Route.useSearch();
	const activeTab = useRef<HTMLButtonElement>(null);
	const [scheduleTarget, setScheduleTarget] = useState<{
		post: AdminPostListItem;
		opener: HTMLButtonElement | null;
	} | null>(null);
	const schedulePost = useUpdatePostStatus();

	const [keyword, setKeyword] = useState("");
	const [selectedTags, setSelectedTags] = useState<string[]>([]);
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
	const { data: me } = useMe({ enabled: true });
	const { data: tags = [] } = useTags();
	const { data, isLoading, error, refetch, pagination, setPage } = usePagedQuery(
		useAdminPosts,
		{
			status: status === "all" ? undefined : status,
			keyword: keyword || undefined,
			tags: selectedTags.length > 0 ? selectedTags : undefined,
		},
		{ initialPageSize: PAGE_SIZE },
	);
	const { data: scheduledCount } = useAdminPosts({ status: "scheduled", page: 1, limit: 1 });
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

	const handleReorder = async (ordered: AdminPostListItem[], expected: AdminPostListItem[]) => {
		if (reorderLock.current || !canReorder || status === "trashed" || status === "scheduled")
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

	// 搜索 / 标签筛选改变时重置分页与选中（数据集已变）
	const handleSearch = (v: string) => {
		setKeyword(v);
		setPage(1);
		setSelectedIds(new Set());
	};
	const handleTagsChange = (slugs: string[]) => {
		setSelectedTags(slugs);
		setPage(1);
		setSelectedIds(new Set());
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
			key: "cover_image",
			header: "封面",
			width: "80px",
			fitContent: true,
			cell: (row) =>
				row.cover_image ? (
					<img
						src={imageUrl(row.cover_image, { w: 112, format: "webp" })}
						alt=""
						loading="lazy"
						className="h-8 w-14 rounded object-cover"
					/>
				) : (
					<span className="text-xs text-muted-foreground">—</span>
				),
		},
		{
			key: "title",
			header: "标题",
			hideable: false,
			sortable: false,
			ellipsis: true,
			cell: (row) => (
				<button
					type="button"
					onClick={() =>
						navigate({
							to: "/admin/posts/$id",
							params: { id: row.id },
							state: { post: row } as Record<string, unknown>,
						})
					}
					className="font-medium text-left hover:text-primary hover:underline"
				>
					{row.title}
				</button>
			),
		},
		{
			key: "status",
			header: "状态",
			width: "100px",
			cell: (row) => {
				if (status === "trashed") {
					return <Badge tone="danger">已删除</Badge>;
				}
				const meta = STATUS_META[row.status] ?? {
					label: row.status,
					tone: "off" as const,
				};
				return <Badge tone={meta.tone}>{meta.label}</Badge>;
			},
		},
		{
			key: "is_featured",
			header: "置顶",
			width: "80px",
			align: "center",
			cell: (row) =>
				row.is_featured ? (
					<Tag icon={<Pin />}>置顶</Tag>
				) : (
					<span className="text-xs text-muted-foreground">—</span>
				),
		},
		{
			key: "tags",
			header: "标签",
			cell: (row) =>
				row.tags.length > 0 ? (
					<div className="flex flex-wrap gap-1">
						{row.tags.slice(0, 3).map((t) => (
							<Tag key={t} size="xs">
								{t}
							</Tag>
						))}
						{row.tags.length > 3 ? (
							<span className="text-xs text-muted-foreground">
								+{row.tags.length - 3}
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
			width: "80px",
			align: "right",
			stopClickPropagation: true,
			cell: (row) => (
				<Button
					variant="ghost"
					size="sm"
					className="tabular-nums"
					disabled={!canView}
					aria-label={`查看「${row.title}」的浏览记录，累计 ${row.view_count} 次`}
					onClick={() => setViewingPost(row)}
				>
					{row.view_count}
				</Button>
			),
		},
		{
			key: "published_at",
			header: status === "scheduled" ? "计划发布时间" : "发布时间",
			width: "160px",
			cell: (row) => {
				if (row.status === "scheduled" && row.scheduled_at)
					return (
						<time className="text-xs" dateTime={row.scheduled_at}>
							{status !== "scheduled" && "计划 "}
							{formatDateTime(row.scheduled_at)}
						</time>
					);
				if (!row.published_at)
					return <span className="text-xs text-muted-foreground">未发布</span>;
				return (
					<span className="text-xs text-muted-foreground">
						{row.published_at ? formatDateTime(row.published_at) : "—"}
					</span>
				);
			},
		},
		{
			key: "actions_col",
			header: "操作",
			sticky: "right",
			hideable: false,
			stopClickPropagation: true,
			width: "120px",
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
				title="文章管理"
				description="撰写、发布与管理博客文章"
				action={
					canCreate ? (
						<div className="flex flex-wrap justify-end gap-2">
							<PostMarkdownImport
								onImported={async (inSeries) => {
									await Promise.all([
										queryClient.invalidateQueries({
											queryKey: adminPostsRootKey,
										}),
										inSeries &&
											queryClient.invalidateQueries({
												queryKey: adminSeriesKeys.all,
											}),
									]);
								}}
							/>
							<Button size="sm" onClick={() => navigate({ to: "/admin/posts/new" })}>
								<Plus {...iconProps(14)} />
								新建文章
							</Button>
						</div>
					) : null
				}
				sticky={
					<>
						<TabsList aria-label="文章状态" inert={reorderPosts.isPending}>
							{STATUS_OPTIONS.map(({ value, label }) => (
								<TabsTrigger
									key={value}
									value={value}
									ref={status === value ? activeTab : undefined}
								>
									{label}
									{value === "scheduled" && scheduledCount?.pagination && (
										<TabsCount>{scheduledCount.pagination.total}</TabsCount>
									)}
								</TabsTrigger>
							))}
						</TabsList>
						<div
							className="flex flex-wrap items-center gap-3 pt-1"
							inert={reorderPosts.isPending}
						>
							<div className="min-w-50 max-w-80 flex-1">
								<SearchInput
									controlSize="sm"
									aria-label="搜索文章标题或正文"
									defaultValue=""
									placeholder="搜索标题 / 正文..."
									onSearch={handleSearch}
								/>
							</div>
							<TagFilter
								tags={tags}
								selected={selectedTags}
								onChange={handleTagsChange}
							/>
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
						rowReorder={
							canReorder && status !== "trashed" && status !== "scheduled"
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
										删除
									</Button>
								</>
							)
						}
						loading={isLoading}
						error={error ? new Error(error.message) : null}
						onRetry={() => refetch()}
						filtered={keyword.trim().length > 0 || selectedTags.length > 0}
						rowClassName={(row) => (row.is_featured ? "bg-primary/5" : "")}
						storageKey="admin-posts-columns"
						caption="文章列表"
						emptyTitle="暂无文章"
						emptyDescription={
							status === "scheduled" ? "还没有定时发布的文章" : "还没有发布任何文章"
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
					title="确认删除文章"
					description={
						status === "trashed"
							? `确定要彻底删除文章「${deleting?.title}」吗？此操作无法恢复！`
							: `确定要删除文章「${deleting?.title}」吗？文章将移至回收站，后续可恢复。`
					}
					confirmLabel={status === "trashed" ? "彻底删除" : "删除"}
					loading={status === "trashed" ? hardDeletePost.isPending : deletePost.isPending}
				/>
				<ConfirmDialog
					open={bulkDeleteOpen}
					onOpenChange={setBulkDeleteOpen}
					onConfirm={confirmBulk}
					title={pendingBulk === "hard_delete" ? "确认彻底删除" : "确认删除"}
					description={
						pendingBulk === "hard_delete"
							? `确定要彻底删除选中的 ${bulkDeleteIds.length} 篇文章吗？此操作无法恢复！`
							: `确定要删除选中的 ${bulkDeleteIds.length} 篇文章吗？文章将移至回收站，后续可恢复。`
					}
					confirmLabel={pendingBulk === "hard_delete" ? "彻底删除" : "删除"}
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

/** 提供公开浏览、非公开预览与受权限保护的文章操作。 */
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
	// 所有权：自己的文章可以编辑/删除/发布（后端应用层放行）
	const isOwner = !!row.author_id && row.author_id === currentUserId;
	// 权限码：操作他人的文章需要对应权限
	const hasUpdate = useHasPermission("post:update");
	const hasPublish = useHasPermission("post:publish");
	const hasDelete = useHasPermission("post:delete");

	// 实际可用 = 所有权放行 OR 权限码放行（加精/硬删仅权限码，不含所有权）
	const canEdit = isOwner || hasUpdate;
	const canPublish = isOwner || hasPublish;
	const canDelete = isOwner || hasDelete;
	// 加精是运营动作，仅权限码
	const canFeature = hasPublish;
	// 硬删不可恢复，仅权限码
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

	if (viewStatus === "trashed") {
		return (
			<div className="v-table__row-actions items-center justify-end gap-1">
				{canDelete ? (
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						aria-label="恢复"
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
						aria-label="彻底删除"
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
		<div className="v-table__row-actions items-center justify-end">
			{canView ? (
				row.status === "published" ? (
					<Button
						asChild
						iconOnly
						variant="ghost"
						size="sm"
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
							aria-label="更多操作"
							title="更多操作"
							className="w-auto min-w-8 px-1.5"
						>
							<Ellipsis />
							<ChevronDown {...iconProps(12, "opacity-50")} />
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
									删除
								</DropdownMenuItem>
							</>
						) : null}
					</DropdownMenuContent>
				</DropdownMenu>
			) : null}
		</div>
	);
}

/**
 * TagFilter - 标签多选筛选器
 *
 * Popover + 复选框列表实现（项目无现成 Combobox）。
 * 值为标签 slug 列表，AND 关系由后端过滤。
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
				<Button variant="outline" size="sm" className="h-9">
					<TagIcon {...iconProps(14)} />
					{selected.length > 0 ? `标签 (${selected.length})` : "标签筛选"}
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
						<p className="text-muted-foreground px-3 py-4 text-center text-sm">
							无匹配标签
						</p>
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
									<span className="text-muted-foreground shrink-0 text-xs">
										{t.slug}
									</span>
								</button>
							);
						})
					)}
				</div>
				{selected.length > 0 ? (
					<div className="border-t p-2">
						<Button
							variant="ghost"
							size="sm"
							className="w-full"
							onClick={() => onChange([])}
						>
							清除全部
						</Button>
					</div>
				) : null}
			</PopoverContent>
		</Popover>
	);
}
