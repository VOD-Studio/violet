import {
	useAdminReplyComment,
	useAllComments,
	useApproveComment,
	useBatchUpdateComments,
	useBlacklistCommentAuthor,
	useCommentCounts,
	useDeleteComment,
	useMarkCommentSpam,
} from "@features/admin-comments/api/queries";
import type {
	AdminComment,
	CommentStatus,
	CommentType,
} from "@features/admin-comments/model/types";
import { CommentModerationPane } from "@features/admin-comments/ui/CommentModerationPane";
import { CommentQueueItem } from "@features/admin-comments/ui/CommentQueueItem";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useMe } from "@features/auth/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
	Button,
	Checkbox,
	ConfirmDialog,
	Empty,
	iconProps,
	Kbd,
	Label,
	ListHighlight,
	ListHighlightItem,
	Pagination,
	Segmented,
	type SegmentedItem,
	Skeleton,
	Tabs,
	TabsCount,
	TabsList,
	TabsTrigger,
} from "@violet/ui";
import { cn } from "cn";
import { Ban, Check, SlidersHorizontal, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

type CommentTab = CommentStatus | "all";
type CommentTypeFilter = "all" | CommentType;

const PAGE_LIMIT = 10;

const STATUS_TABS: { value: CommentTab; label: string }[] = [
	{ value: "pending", label: "待审" },
	{ value: "approved", label: "已通过" },
	{ value: "spam", label: "垃圾" },
	{ value: "deleted", label: "已删除" },
	{ value: "all", label: "全部" },
];

const TYPE_SEGMENTS: SegmentedItem<CommentTypeFilter>[] = [
	{ value: "all", label: "全部" },
	{ value: "free", label: "自由评论" },
	{ value: "annotation", label: "批注" },
];

/** 判断焦点是否位于可编辑输入控件内，避免打字时误触发全局审核快捷键。 */
function isEditableTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	const tag = target.tagName;
	if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
	return target.isContentEditable || target.closest("[contenteditable='true']") !== null;
}

/**
 * /admin/comments - 评论审核与实名回复双栏工作台。
 *
 * 桌面端左队列右详情同屏操作；窄屏按「列表 ↔ 详情」切换并保留原选中位置。
 */
export function AdminCommentsWorkbench() {
	const [tab, setTab] = useState<CommentTab>("pending");
	const [typeFilter, setTypeFilter] = useState<CommentTypeFilter>("all");
	const [page, setPage] = useState(1);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [mobilePane, setMobilePane] = useState<"list" | "detail">("list");
	const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
	const [deletingComment, setDeletingComment] = useState<AdminComment | null>(null);

	const status: CommentStatus | undefined = tab === "all" ? undefined : tab;
	const type: CommentType | undefined = typeFilter === "all" ? undefined : typeFilter;

	const { data, isLoading, isError, error, refetch } = useAllComments({
		status,
		type,
		page,
		limit: PAGE_LIMIT,
	});
	const { data: counts } = useCommentCounts(type);
	const { data: me } = useMe();

	const approveMut = useApproveComment();
	const spamMut = useMarkCommentSpam();
	const deleteMut = useDeleteComment();
	const batchMut = useBatchUpdateComments();
	const replyMut = useAdminReplyComment();
	const blacklistMut = useBlacklistCommentAuthor();

	const canApprove = useHasPermission("comment:approve");
	const canDelete = useHasPermission("comment:delete");
	const canViewModeration = useHasPermission("moderation:view");
	const canManageModeration = useHasPermission("moderation:manage");
	const canViewSettings = useHasPermission("settings:view");

	const items = useMemo(() => data?.data ?? [], [data]);
	const total = data?.pagination.total ?? items.length;
	const totalPages = Math.max(1, data?.pagination.total_pages ?? Math.ceil(total / PAGE_LIMIT));

	const activeIndex = useMemo(() => {
		if (items.length === 0) return -1;
		if (!selectedId) return 0;
		const idx = items.findIndex((item) => item.id === selectedId);
		return idx >= 0 ? idx : 0;
	}, [items, selectedId]);

	const activeComment = activeIndex >= 0 ? items[activeIndex] : null;
	const isModerating = approveMut.isPending || spamMut.isPending || deleteMut.isPending;

	const checkedInPageCount = useMemo(
		() => items.reduce((acc, item) => (checkedIds.has(item.id) ? acc + 1 : acc), 0),
		[checkedIds, items],
	);
	const allCheckedInPage = items.length > 0 && checkedInPageCount === items.length;
	const someCheckedInPage = checkedInPageCount > 0 && checkedInPageCount < items.length;

	const selectedItems = useMemo(
		() => items.filter((item) => checkedIds.has(item.id)),
		[checkedIds, items],
	);
	// 仅展示会改变当前勾选条目状态的批量动作：已通过页签不重复显示「通过」，垃圾页签不重复显示「标垃圾」
	const showBulkApprove =
		tab !== "approved" &&
		(selectedItems.length === 0 || selectedItems.some((item) => item.status !== "approved"));
	const showBulkSpam =
		tab !== "spam" &&
		(selectedItems.length === 0 || selectedItems.some((item) => item.status !== "spam"));

	const toggleSelectAllInPage = () => {
		setCheckedIds((prev) => {
			const next = new Set(prev);
			if (allCheckedInPage) {
				for (const item of items) next.delete(item.id);
			} else {
				for (const item of items) next.add(item.id);
			}
			return next;
		});
	};

	const computeNextIdAfterRemoval = useCallback(
		(removedId: string): string | null => {
			const idx = items.findIndex((item) => item.id === removedId);
			if (idx < 0) return selectedId;
			return items[idx + 1]?.id ?? items[idx - 1]?.id ?? null;
		},
		[items, selectedId],
	);

	const switchTab = (next: CommentTab) => {
		setTab(next);
		setPage(1);
		setSelectedId(null);
		setCheckedIds(new Set());
		setMobilePane("list");
	};

	const switchType = (next: CommentTypeFilter) => {
		setTypeFilter(next);
		setPage(1);
		setSelectedId(null);
		setCheckedIds(new Set());
		setMobilePane("list");
	};

	const selectByIndex = useCallback(
		(nextIdx: number) => {
			if (nextIdx < 0 || nextIdx >= items.length) return;
			setSelectedId(items[nextIdx].id);
		},
		[items],
	);

	const handleApprove = useCallback(
		(target: AdminComment) => {
			if (!canApprove || target.status === "approved" || isModerating) return;
			const nextId = tab === "all" ? target.id : computeNextIdAfterRemoval(target.id);
			approveMut.mutate(target.id, {
				onSuccess: () => {
					setSelectedId(nextId);
					setCheckedIds((prev) => {
						if (!prev.has(target.id)) return prev;
						const next = new Set(prev);
						next.delete(target.id);
						return next;
					});
					if (tab !== "all" && !nextId) setMobilePane("list");
				},
			});
		},
		[approveMut, canApprove, computeNextIdAfterRemoval, isModerating, tab],
	);

	const handleMarkSpam = useCallback(
		(target: AdminComment) => {
			if (!canApprove || target.status === "spam" || isModerating) return;
			const nextId = tab === "all" ? target.id : computeNextIdAfterRemoval(target.id);
			spamMut.mutate(target.id, {
				onSuccess: () => {
					setSelectedId(nextId);
					setCheckedIds((prev) => {
						if (!prev.has(target.id)) return prev;
						const next = new Set(prev);
						next.delete(target.id);
						return next;
					});
					if (tab !== "all" && !nextId) setMobilePane("list");
				},
			});
		},
		[canApprove, computeNextIdAfterRemoval, isModerating, spamMut, tab],
	);

	const handleConfirmDelete = () => {
		if (!deletingComment) return;
		const target = deletingComment;
		const nextId = tab === "all" ? target.id : computeNextIdAfterRemoval(target.id);
		deleteMut.mutate(target.id, {
			onSuccess: () => {
				setDeletingComment(null);
				setSelectedId(nextId);
				if (tab !== "all" && !nextId) setMobilePane("list");
			},
		});
	};

	const handleReply = (body: string, approveParent: boolean, onSuccessClear: () => void) => {
		if (!activeComment) return;
		const target = activeComment;
		const leavesCurrentQueue = approveParent && tab !== "all" && tab !== "approved";
		const nextId = leavesCurrentQueue ? computeNextIdAfterRemoval(target.id) : target.id;
		replyMut.mutate(
			{ id: target.id, body: { body, approve_parent: approveParent } },
			{
				onSuccess: () => {
					onSuccessClear();
					if (leavesCurrentQueue) {
						setSelectedId(nextId);
						if (!nextId) setMobilePane("list");
					}
				},
			},
		);
	};

	const handleBatchStatus = (nextStatus: "approved" | "spam") => {
		if (checkedIds.size === 0 || !canApprove) return;
		batchMut.mutate(
			{ ids: [...checkedIds], status: nextStatus },
			{ onSuccess: () => setCheckedIds(new Set()) },
		);
	};

	// 全局连续审核快捷键：仅 J/K 切换、A 通过、S 标垃圾；刻意不绑定 R 静默删除。
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey) return;
			if (deletingComment) return;
			if (isEditableTarget(e.target)) return;
			if (items.length === 0) return;

			const key = e.key.toLowerCase();
			if (key === "j") {
				e.preventDefault();
				selectByIndex(Math.min(items.length - 1, activeIndex + 1));
			} else if (key === "k") {
				e.preventDefault();
				selectByIndex(Math.max(0, activeIndex - 1));
			} else if (key === "a" && activeComment && canApprove) {
				e.preventDefault();
				handleApprove(activeComment);
			} else if (key === "s" && activeComment && canApprove) {
				e.preventDefault();
				handleMarkSpam(activeComment);
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [
		activeComment,
		activeIndex,
		canApprove,
		deletingComment,
		handleApprove,
		handleMarkSpam,
		items.length,
		selectByIndex,
	]);

	const rulesDestination = canViewModeration
		? "/admin/moderation"
		: canViewSettings
			? "/admin/settings/general"
			: null;

	const operatorName = me?.username ?? "当前审核员";

	return (
		<Tabs
			value={tab}
			onValueChange={(next) => switchTab(next as CommentTab)}
			className="h-full"
		>
			<PageShell
				title="评论"
				action={
					rulesDestination ? (
						<Button asChild size="sm" variant="secondary">
							<Link to={rulesDestination}>
								<SlidersHorizontal {...iconProps(14)} />
								<span>审核规则</span>
							</Link>
						</Button>
					) : undefined
				}
				sticky={
					<div className="flex flex-wrap items-center justify-between gap-3 border-b border-edge-hairline">
						<TabsList aria-label="评论审核状态" className="-mb-px border-b-0">
							{STATUS_TABS.map(({ value, label }) => (
								<TabsTrigger key={value} value={value}>
									{label}
									{counts !== undefined ? (
										<TabsCount>{counts[value]}</TabsCount>
									) : null}
								</TabsTrigger>
							))}
						</TabsList>

						<div className="flex flex-wrap items-center gap-3 pb-1.5">
							<Segmented
								value={typeFilter}
								onValueChange={switchType}
								segments={TYPE_SEGMENTS}
								size="sm"
							/>
							<div className="hidden items-center gap-1.5 text-xs text-muted-foreground xl:flex">
								<Kbd size="sm">J</Kbd>
								<Kbd size="sm">K</Kbd>
								<span>切换</span>
								<Kbd size="sm" className="ml-1">
									A
								</Kbd>
								<span>通过</span>
								<Kbd size="sm" className="ml-1">
									S
								</Kbd>
								<span>垃圾</span>
							</div>
						</div>
					</div>
				}
			>
				{/* 主体工作台：桌面端锁定视口高度链，左右两栏各自独立滚动；窄屏自然单栏滚动 */}
				{isLoading ? (
					<div className="grid grid-cols-1 gap-6 pt-2 lg:grid-cols-[380px_minmax(0,1fr)]">
						<div className="space-y-2.5">
							<Skeleton className="h-24 w-full rounded-xl" />
							<Skeleton className="h-24 w-full rounded-xl" />
							<Skeleton className="h-24 w-full rounded-xl" />
						</div>
						<Skeleton className="hidden h-96 w-full rounded-xl lg:block" />
					</div>
				) : isError ? (
					<Empty
						title="评论队列加载失败"
						description={error instanceof Error ? error.message : "请稍后重试。"}
						action={
							<Button size="sm" variant="secondary" onClick={() => refetch()}>
								重试
							</Button>
						}
					/>
				) : items.length === 0 ? (
					<Empty
						title={tab === "pending" ? "待审队列已清空" : "暂无符合条件的评论"}
						description={
							tab === "pending"
								? "当前没有需要人工处理的评论或批注。"
								: "尝试切换状态页签或评论类型筛选。"
						}
					/>
				) : (
					<div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(320px,380px)_minmax(0,1fr)] lg:overflow-hidden">
						{/* 左栏：顶部全选条 + 中间独立滚动队列（含不占布局空间的悬浮批量栏）+ 底部固定分页条 */}
						<section
							aria-label="评论队列"
							className={cn(
								"flex min-h-0 flex-col lg:h-full lg:overflow-hidden lg:border-r lg:border-border lg:pr-4",
								mobilePane === "detail" && "hidden lg:flex",
							)}
						>
							{canApprove && (
								<div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-4 py-2">
									<div className="flex items-center gap-2.5">
										<Checkbox
											id="comments-select-all"
											checked={
												allCheckedInPage
													? true
													: someCheckedInPage
														? "indeterminate"
														: false
											}
											onCheckedChange={toggleSelectAllInPage}
											aria-label="全选当前页评论"
										/>
										<Label
											htmlFor="comments-select-all"
											className="cursor-pointer text-xs font-normal text-muted-foreground"
										>
											{checkedIds.size > 0
												? `已选 ${checkedIds.size} / ${items.length}`
												: "全选本页"}
										</Label>
									</div>
									<span className="text-xs text-muted-foreground tabular-nums">
										共 {total} 条
									</span>
								</div>
							)}

							<div className="relative flex min-h-0 flex-1 flex-col">
								<div className="min-h-0 flex-1 lg:overflow-y-auto lg:overscroll-contain">
									<ListHighlight mode="pointer">
										<div className="flex flex-col gap-1.5 px-1 pt-2 pb-4">
											{items.map((item) => (
												<ListHighlightItem
													key={item.id}
													selected={activeComment?.id === item.id}
												>
													<CommentQueueItem
														comment={item}
														selected={activeComment?.id === item.id}
														checked={checkedIds.has(item.id)}
														showStatusBadge={tab === "all"}
														canSelect={canApprove}
														onSelect={() => {
															setSelectedId(item.id);
															setMobilePane("detail");
														}}
														onToggleCheck={(checked) => {
															setCheckedIds((prev) => {
																const next = new Set(prev);
																if (checked) next.add(item.id);
																else next.delete(item.id);
																return next;
															});
														}}
													/>
												</ListHighlightItem>
											))}
										</div>
									</ListHighlight>
								</div>

								{canApprove &&
									checkedIds.size > 0 &&
									(showBulkApprove || showBulkSpam) && (
										<div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-3 lg:absolute lg:inset-x-0 lg:bottom-3 lg:z-20 lg:px-2">
											<div
												role="toolbar"
												aria-label="批量操作"
												className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-border bg-card/95 px-3 py-1.5 shadow-lg backdrop-blur-sm"
											>
												<span className="shrink-0 whitespace-nowrap text-xs font-medium text-foreground tabular-nums">
													已选 {checkedIds.size} 项
												</span>
												<div className="flex shrink-0 items-center gap-1 pl-1">
													{showBulkApprove && (
														<Button
															size="sm"
															variant="primary"
															disabled={batchMut.isPending}
															onClick={() =>
																handleBatchStatus("approved")
															}
														>
															<Check {...iconProps(14)} />
															<span>通过</span>
														</Button>
													)}
													{showBulkSpam && (
														<Button
															size="sm"
															variant="secondary"
															disabled={batchMut.isPending}
															onClick={() =>
																handleBatchStatus("spam")
															}
														>
															<Ban {...iconProps(14)} />
															<span>标垃圾</span>
														</Button>
													)}
													<Button
														iconOnly
														size="sm"
														variant="ghost"
														aria-label="清空勾选"
														onClick={() => setCheckedIds(new Set())}
													>
														<X {...iconProps(14)} />
													</Button>
												</div>
											</div>
										</div>
									)}
							</div>

							{totalPages > 1 && (
								<div className="flex shrink-0 justify-center border-t border-border/60 pt-3 pb-1">
									<Pagination
										page={page}
										totalPages={totalPages}
										onPageChange={(nextPage) => {
											setPage(nextPage);
											setSelectedId(null);
											setCheckedIds(new Set());
										}}
									/>
								</div>
							)}
						</section>

						{/* 右栏：桌面端独立滚动详情与实名回复 */}
						<section
							aria-label="评论详情"
							className={cn(
								"min-h-0 pt-2 pb-4 lg:h-full lg:overflow-y-auto lg:overscroll-contain",
								mobilePane === "list" && "hidden lg:block",
							)}
						>
							{activeComment && (
								<CommentModerationPane
									key={activeComment.id}
									comment={activeComment}
									position={activeIndex + 1}
									total={items.length}
									canApprove={canApprove}
									canDelete={canDelete}
									canManageModeration={canManageModeration}
									operatorName={operatorName}
									isModerating={isModerating}
									isReplying={replyMut.isPending}
									isBlacklisting={blacklistMut.isPending}
									onPrev={() => selectByIndex(activeIndex - 1)}
									onNext={() => selectByIndex(activeIndex + 1)}
									onApprove={() => handleApprove(activeComment)}
									onMarkSpam={() => handleMarkSpam(activeComment)}
									onRequestDelete={() => setDeletingComment(activeComment)}
									onReply={handleReply}
									onBlacklist={(kind) =>
										blacklistMut.mutate({
											id: activeComment.id,
											body: { kind },
										})
									}
									onBackToList={() => setMobilePane("list")}
								/>
							)}
						</section>
					</div>
				)}

				<ConfirmDialog
					open={!!deletingComment}
					onOpenChange={(open) => {
						if (!open) setDeletingComment(null);
					}}
					onConfirm={handleConfirmDelete}
					title="删除这条评论？"
					description="删除后该评论将无法在公开文章页显示，操作不可撤销。"
					confirmLabel="删除评论"
					destructive
					loading={deleteMut.isPending}
				/>
			</PageShell>
		</Tabs>
	);
}

export const Route = createFileRoute("/admin/comments")({
	component: AdminCommentsWorkbench,
});
