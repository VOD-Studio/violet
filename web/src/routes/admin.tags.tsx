import { PageShell } from "@features/admin-layout/ui/PageShell";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import { useAdminTagUsage, useAdminTagUsageCounts } from "@features/admin-tags/api/queries";
import type { TagUsage, TagUsageCounts, TagUsageView } from "@features/admin-tags/model/types";
import { TagDialog } from "@features/admin-tags/ui/TagDialog";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useDeleteTag } from "@features/tags/api/mutations";
import { formatDate } from "@shared/lib/date";
import { createFileRoute, Link } from "@tanstack/react-router";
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
} from "@violet/ui";
import { Ellipsis, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

/**
 * /admin/tags - 标签使用清单
 *
 * 一行一个标签，按已发布文章、手记的真实关联判断使用中与闲置；
 * 同名话题推文单列，只作参考，不算标签的使用。
 */
export const Route = createFileRoute("/admin/tags")({
	component: AdminTagsPage,
});

const VIEW_OPTIONS: readonly {
	value: TagUsageView;
	label: string;
	countKey: keyof TagUsageCounts;
}[] = [
	{ value: "all", label: "全部", countKey: "all" },
	{ value: "in_use", label: "使用中", countKey: "in_use" },
	{ value: "idle", label: "闲置", countKey: "idle" },
];

const PAGE_SIZE = 50;

/** 今年的发布日只显示月日，往年显示年月，与画板一致。 */
function formatLastPublished(value: string | null): string {
	if (!value) return "—";
	const sameYear = formatDate(value, "year") === formatDate(new Date(), "year");
	return sameYear ? formatDate(value, "month-day") : formatDate(value, "year-month");
}

/** 用量计数单元格的链接目标。 */
interface CountLinkProps {
	count: number;
	to: "/blog" | "/journal" | "/tweets/topics/$tag";
	search?: { tag: string };
	params?: { tag: string };
	/** 读屏与悬停提示，说明数字指什么、链接去哪 */
	label: string;
}

/** 计数为零时不给链接，避免把人带到空的筛选页。 */
function CountLink({ count, to, search, params, label }: CountLinkProps) {
	if (count === 0) {
		return <span className="text-muted-foreground tabular-nums">0</span>;
	}
	return (
		<Link
			to={to}
			search={search}
			params={params}
			target="_blank"
			rel="noreferrer"
			aria-label={label}
			title={label}
			className="rounded-sm tabular-nums underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
		>
			{count}
		</Link>
	);
}

function AdminTagsPage() {
	const [view, setView] = useState<TagUsageView>("all");
	const [keyword, setKeyword] = useState("");
	const baseQuery = useMemo(
		() => ({ usage: view, keyword: keyword || undefined }),
		[view, keyword],
	);
	const {
		data: paged,
		isLoading,
		error,
		refetch,
		pagination,
		setPage,
	} = usePagedQuery(useAdminTagUsage, baseQuery, { initialPageSize: PAGE_SIZE });
	const { data: counts } = useAdminTagUsageCounts(keyword);
	const tags = paged?.data ?? [];

	const canCreate = useHasPermission("tag:create");
	const canUpdate = useHasPermission("tag:update");
	const canDelete = useHasPermission("tag:delete");
	const deleteTag = useDeleteTag();
	const [dialogOpen, setDialogOpen] = useState(false);
	const [editing, setEditing] = useState<TagUsage | null>(null);
	const [deleting, setDeleting] = useState<TagUsage | null>(null);

	const handleViewChange = (next: string) => {
		setView(next as TagUsageView);
		setPage(1);
	};
	const handleSearch = (value: string) => {
		setKeyword(value.trim());
		setPage(1);
	};
	const openCreate = () => {
		setEditing(null);
		setDialogOpen(true);
	};
	const openRename = (tag: TagUsage) => {
		setEditing(tag);
		setDialogOpen(true);
	};
	const confirmDelete = () => {
		if (!deleting) return;
		deleteTag.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
	};

	const columns: DataTableColumn<TagUsage>[] = [
		{
			key: "name",
			header: "标签",
			hideable: false,
			ellipsis: true,
			width: "200px",
			cell: (row) => (
				<span className="inline-flex min-w-0 items-center gap-2.5">
					<span
						aria-hidden="true"
						className={`size-1.5 shrink-0 rounded-full ${row.in_use ? "bg-success" : "bg-muted-foreground/45"}`}
					/>
					<span className="truncate font-medium">{row.name}</span>
					<span className="sr-only">{row.in_use ? "使用中" : "闲置"}</span>
				</span>
			),
			exportValue: (row) => row.name,
		},
		{
			key: "slug",
			header: "Slug",
			ellipsis: true,
			cell: (row) => (
				<code className="font-mono text-muted-foreground text-xs">{row.slug}</code>
			),
			exportValue: (row) => row.slug,
		},
		{
			key: "post_count",
			header: "文章",
			align: "right",
			width: "72px",
			cell: (row) => (
				<CountLink
					count={row.post_count}
					to="/blog"
					search={{ tag: row.slug }}
					label={`在前台查看 ${row.post_count} 篇带「${row.name}」的已发布文章`}
				/>
			),
			exportValue: (row) => row.post_count,
		},
		{
			key: "note_count",
			header: "手记",
			align: "right",
			width: "72px",
			cell: (row) => (
				<CountLink
					count={row.note_count}
					to="/journal"
					search={{ tag: row.slug }}
					label={`在前台查看 ${row.note_count} 则带「${row.name}」的已发布手记`}
				/>
			),
			exportValue: (row) => row.note_count,
		},
		{
			key: "topic_tweet_count",
			header: (
				<span title="话题文本与标签名相同的公开推文，不是标签关联，改名不影响推文">
					同名话题
				</span>
			),
			align: "right",
			width: "96px",
			cell: (row) => (
				<CountLink
					count={row.topic_tweet_count}
					to="/tweets/topics/$tag"
					params={{ tag: row.name.toLowerCase() }}
					label={`在前台查看 ${row.topic_tweet_count} 条话题为「${row.name}」的推文`}
				/>
			),
			exportValue: (row) => row.topic_tweet_count,
		},
		{
			key: "last_published_at",
			header: "最近发布",
			width: "104px",
			cell: (row) => (
				<span
					className="text-muted-foreground tabular-nums"
					title={
						row.last_published_at
							? `关联文章或手记最近一次发布于 ${formatDate(row.last_published_at, "iso-date")}`
							: "没有已发布的关联文章或手记"
					}
				>
					{formatLastPublished(row.last_published_at)}
				</span>
			),
			exportValue: (row) => row.last_published_at,
		},
	];

	if (canUpdate || canDelete) {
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
							aria-label={`更多操作：${row.name}`}
							title="更多操作"
						>
							<Ellipsis />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						{canUpdate ? (
							<DropdownMenuItem onClick={() => openRename(row)}>
								<Pencil />
								改名
							</DropdownMenuItem>
						) : null}
						{canDelete ? (
							<DropdownMenuItem
								variant="destructive"
								onClick={() => setDeleting(row)}
							>
								<Trash2 />
								删除
							</DropdownMenuItem>
						) : null}
					</DropdownMenuContent>
				</DropdownMenu>
			),
		});
	}

	const deleteDescription = deleting
		? deleting.in_use
			? `「${deleting.name}」正用于 ${deleting.post_count} 篇已发布文章、${deleting.note_count} 则已发布手记。删除后这些内容和草稿上的该标签都会移除，同名话题推文不受影响。`
			: `「${deleting.name}」没有已发布的文章或手记在用，草稿上的该标签也会一并移除。`
		: "";

	return (
		<Tabs value={view} onValueChange={handleViewChange} className="h-full min-w-0">
			<PageShell
				title="标签"
				action={
					canCreate ? (
						<Button variant="primary" size="sm" onClick={openCreate}>
							<Plus {...iconProps(14)} />
							新建标签
						</Button>
					) : null
				}
				sticky={
					<>
						<div className="border-b border-edge-hairline">
							<TabsList aria-label="标签用量" className="-mb-px border-b-0">
								{VIEW_OPTIONS.map(({ value, label, countKey }) => (
									<TabsTrigger key={value} value={value}>
										{label}
										{counts !== undefined ? (
											<TabsCount>{counts[countKey]}</TabsCount>
										) : null}
									</TabsTrigger>
								))}
							</TabsList>
						</div>
						<div className="flex flex-wrap items-center gap-2 pt-3">
							<div className="min-w-50 max-w-70 flex-1">
								<SearchInput
									controlSize="sm"
									aria-label="搜索标签名称或 slug"
									defaultValue=""
									placeholder="搜索标签"
									onSearch={handleSearch}
								/>
							</div>
							<span className="ml-auto text-sm text-muted-foreground">
								文章与手记只计已发布内容
							</span>
						</div>
					</>
				}
			>
				<TabsContent value={view} className="flex min-h-0 flex-1 flex-col">
					<DataTable<TagUsage>
						data={tags}
						columns={columns}
						pagination={pagination}
						keyExtractor={(row) => String(row.id)}
						selectable={false}
						loading={isLoading}
						error={error ? new Error(error.message) : null}
						onRetry={() => refetch()}
						storageKey="admin-tags-usage-columns"
						caption="标签使用清单"
						emptyTitle={keyword ? `没有找到「${keyword}」` : "没有符合条件的标签"}
						emptyDescription={
							view === "idle"
								? "所有标签都有已发布的文章或手记在用"
								: view === "in_use"
									? "还没有标签被已发布的文章或手记使用"
									: "还没有创建任何标签"
						}
					/>
				</TabsContent>
				<TagDialog open={dialogOpen} onOpenChange={setDialogOpen} editing={editing} />
				<ConfirmDialog
					open={deleting !== null}
					onOpenChange={(open) => {
						if (!open) setDeleting(null);
					}}
					onConfirm={confirmDelete}
					title="删除标签"
					description={deleteDescription}
					confirmLabel="删除"
					loading={deleteTag.isPending}
				/>
			</PageShell>
		</Tabs>
	);
}
