import type { Tweet } from "@entities/tweet/model/types";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import {
	useAdminTweetCounts,
	useAdminTweets,
	useDeleteTweets,
	usePinTweet,
	useSetTweetsHidden,
} from "@features/admin-tweets/api/queries";
import type { AdminTweetCounts, AdminTweetTab } from "@features/admin-tweets/model/types";
import { useMe } from "@features/auth/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { TweetComposer } from "@features/tweets/ui/TweetComposer";
import { toAvatarItem } from "@shared/lib/avatar-user";
import { formatDateTime, formatRelativeTime } from "@shared/lib/date";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
	Avatar,
	Badge,
	Button,
	ConfirmDialog,
	DataTable,
	type DataTableColumn,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
	iconProps,
	Modal,
	SearchInput,
	Tabs,
	TabsContent,
	TabsCount,
	TabsList,
	TabsTrigger,
} from "@violet/ui";
import { Ellipsis, ExternalLink, Eye, EyeOff, Pin, PinOff, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

/**
 * /admin/tweets - 推文管理
 *
 * 全站推文按分组浏览，置顶全站只留一条，隐藏后只有作者本人还能看到；
 * 发推文与前台规则相同。
 */
export const Route = createFileRoute("/admin/tweets")({
	component: AdminTweetsPage,
});

const TABS: readonly { value: AdminTweetTab; label: string }[] = [
	{ value: "all", label: "全部" },
	{ value: "mine", label: "我的" },
	{ value: "others", label: "读者的" },
	{ value: "hidden", label: "已隐藏" },
	{ value: "external", label: "外站收藏" },
];

const PAGE_SIZE = 30;

/** 正文为空（纯图或纯 X 转发）时给出可读的占位。 */
function tweetSummary(tweet: Tweet): string {
	if (tweet.content.trim()) return tweet.content;
	if (tweet.external_tweet) return "转发了一条 X 推文";
	if (tweet.images.length > 0) return `${tweet.images.length} 张图片`;
	if (tweet.quote_of) return "引用了一条推文";
	return "（无正文）";
}

export function AdminTweetsPage() {
	const [tab, setTab] = useState<AdminTweetTab>("all");
	const [keyword, setKeyword] = useState("");
	const baseQuery = useMemo(() => ({ tab, keyword: keyword || undefined }), [tab, keyword]);
	const {
		data: paged,
		isLoading,
		error,
		refetch,
		pagination,
		setPage,
	} = usePagedQuery(useAdminTweets, baseQuery, { initialPageSize: PAGE_SIZE });
	const { data: counts } = useAdminTweetCounts(keyword);
	const tweets = paged?.data ?? [];
	const { data: me } = useMe();

	const canPin = useHasPermission("tweet:pin");
	const canHide = useHasPermission("tweet:hide");
	const canDelete = useHasPermission("tweet:delete-any");
	const pinTweet = usePinTweet();
	const setHidden = useSetTweetsHidden();
	const deleteTweets = useDeleteTweets();
	const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
	const [deleting, setDeleting] = useState<string[] | null>(null);
	const [composerOpen, setComposerOpen] = useState(false);
	const busy = pinTweet.isPending || setHidden.isPending || deleteTweets.isPending;

	const handleTabChange = (next: string) => {
		setTab(next as AdminTweetTab);
		setSelectedIds(new Set());
		setPage(1);
	};
	const handleSearch = (value: string) => {
		setKeyword(value.trim());
		setSelectedIds(new Set());
		setPage(1);
	};
	const hide = (ids: string[], hidden: boolean) =>
		setHidden.mutate({ ids, hidden }, { onSuccess: () => setSelectedIds(new Set()) });
	const confirmDelete = () => {
		if (!deleting) return;
		deleteTweets.mutate(
			{ ids: deleting },
			{
				onSuccess: () => {
					setDeleting(null);
					setSelectedIds(new Set());
				},
			},
		);
	};

	const columns: DataTableColumn<Tweet>[] = [
		{
			key: "tweet",
			header: "推文",
			hideable: false,
			cell: (row) => (
				<div className="flex min-w-0 items-start gap-3 py-1">
					<Avatar size={32} {...toAvatarItem(row.author)} alt="" />
					<div className="min-w-0 flex-1">
						<div className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm">
							<span className="truncate font-medium">{row.author.username}</span>
							{row.pinned && (
								<Badge tone="accent" icon={<Pin aria-hidden="true" />}>
									置顶
								</Badge>
							)}
							{row.external_tweet && <Badge>外站</Badge>}
						</div>
						<p className="mt-0.5 line-clamp-2 text-sm wrap-anywhere text-muted-foreground">
							{tweetSummary(row)}
						</p>
					</div>
				</div>
			),
			exportValue: (row) => row.content,
		},
		{
			key: "interactions",
			header: "互动",
			width: "112px",
			cell: (row) => (
				<span
					className="text-sm text-muted-foreground tabular-nums"
					title={`${row.like_count} 个赞 · ${row.comment_count} 条评论`}
				>
					{row.like_count} 赞 · {row.comment_count} 评
				</span>
			),
			exportValue: (row) => `${row.like_count}/${row.comment_count}`,
		},
		{
			key: "status",
			header: "状态",
			width: "88px",
			cell: (row) =>
				row.hidden ? <Badge tone="off">已隐藏</Badge> : <Badge tone="ok">公开</Badge>,
			exportValue: (row) => (row.hidden ? "已隐藏" : "公开"),
		},
		{
			key: "created_at",
			header: "时间",
			width: "104px",
			cell: (row) => (
				<span
					className="text-sm text-muted-foreground tabular-nums"
					title={formatDateTime(row.created_at)}
				>
					{formatRelativeTime(row.created_at)}
				</span>
			),
			exportValue: (row) => row.created_at,
		},
		{
			key: "actions_col",
			header: <span className="sr-only">操作</span>,
			sticky: "right",
			width: "56px",
			hideable: false,
			stopClickPropagation: true,
			cell: (row) => {
				// 画板只给自己的推文留置顶入口；隐藏的推文要先恢复才能置顶。
				const showPin = canPin && !row.hidden && (row.pinned || row.author.id === me?.id);
				return (
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button
								iconOnly
								variant="ghost"
								size="sm"
								className="opacity-70 hover:opacity-100 focus-visible:opacity-100"
								aria-label={`更多操作：${tweetSummary(row).slice(0, 20)}`}
								title="更多操作"
							>
								<Ellipsis />
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							{!row.hidden && (
								<DropdownMenuItem asChild>
									<Link
										to="/tweets/$id"
										params={{ id: row.id }}
										target="_blank"
										rel="noreferrer"
									>
										<ExternalLink />
										在前台查看
									</Link>
								</DropdownMenuItem>
							)}
							{showPin && (
								<DropdownMenuItem
									disabled={busy}
									onClick={() =>
										pinTweet.mutate({ id: row.id, pinned: !!row.pinned })
									}
								>
									{row.pinned ? <PinOff /> : <Pin />}
									{row.pinned ? "取消置顶" : "置顶"}
								</DropdownMenuItem>
							)}
							{canHide && (
								<DropdownMenuItem
									disabled={busy}
									onClick={() => hide([row.id], !row.hidden)}
								>
									{row.hidden ? <Eye /> : <EyeOff />}
									{row.hidden ? "恢复显示" : "隐藏"}
								</DropdownMenuItem>
							)}
							{canDelete && (
								<DropdownMenuItem
									variant="destructive"
									onClick={() => setDeleting([row.id])}
								>
									<Trash2 />
									删除
								</DropdownMenuItem>
							)}
						</DropdownMenuContent>
					</DropdownMenu>
				);
			},
		},
	];

	const selected = [...selectedIds];

	return (
		<Tabs value={tab} onValueChange={handleTabChange} className="h-full min-w-0">
			<PageShell
				title="推文"
				action={
					<Button variant="primary" size="sm" onClick={() => setComposerOpen(true)}>
						<Plus {...iconProps(14)} />
						发推文
					</Button>
				}
				sticky={
					<>
						<div className="border-b border-edge-hairline">
							<TabsList aria-label="推文分组" className="-mb-px border-b-0">
								{TABS.map(({ value, label }) => (
									<TabsTrigger key={value} value={value}>
										{label}
										{counts !== undefined ? (
											<TabsCount>
												{counts[value as keyof AdminTweetCounts]}
											</TabsCount>
										) : null}
									</TabsTrigger>
								))}
							</TabsList>
						</div>
						<div className="flex flex-wrap items-center gap-2 pt-3">
							<div className="min-w-50 max-w-70 flex-1">
								<SearchInput
									controlSize="sm"
									aria-label="搜索正文或作者"
									defaultValue=""
									placeholder="搜索正文或作者"
									onSearch={handleSearch}
								/>
							</div>
						</div>
					</>
				}
			>
				<TabsContent value={tab} className="flex min-h-0 flex-1 flex-col">
					<DataTable<Tweet>
						data={tweets}
						columns={columns}
						pagination={pagination}
						keyExtractor={(row) => row.id}
						selectable={canHide || canDelete}
						selectedIds={selectedIds}
						onSelectionChange={setSelectedIds}
						bulkActions={
							<>
								{canHide && (
									<Button
										variant="outline"
										size="sm"
										disabled={busy}
										onClick={() => hide(selected, tab !== "hidden")}
									>
										{tab === "hidden" ? (
											<Eye {...iconProps(14)} />
										) : (
											<EyeOff {...iconProps(14)} />
										)}
										{tab === "hidden" ? "恢复显示" : "隐藏"}
									</Button>
								)}
								{canDelete && (
									<Button
										variant="destructive"
										size="sm"
										disabled={busy}
										onClick={() => setDeleting(selected)}
									>
										<Trash2 {...iconProps(14)} />
										删除
									</Button>
								)}
							</>
						}
						loading={isLoading}
						error={error ? new Error(error.message) : null}
						onRetry={() => refetch()}
						storageKey="admin-tweets-columns"
						caption="推文管理"
						emptyTitle={keyword ? `没有找到「${keyword}」` : "没有符合条件的内容"}
					/>
				</TabsContent>
				<Modal open={composerOpen} onOpenChange={setComposerOpen} title="发推文">
					<TweetComposer onSuccess={() => setComposerOpen(false)} />
				</Modal>
				<ConfirmDialog
					open={deleting !== null}
					onOpenChange={(open) => {
						if (!open) setDeleting(null);
					}}
					onConfirm={confirmDelete}
					title="删除推文"
					description={
						deleting && deleting.length > 1
							? `删除选中的 ${deleting.length} 条推文？删除后点赞和评论一起清除，不能恢复。只想让别人看不到可以改用隐藏。`
							: "删除这条推文？删除后点赞和评论一起清除，不能恢复。只想让别人看不到可以改用隐藏。"
					}
					confirmLabel="删除"
					loading={deleteTweets.isPending}
				/>
			</PageShell>
		</Tabs>
	);
}
