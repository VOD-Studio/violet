import type { ExternalTweet, Tweet } from "@entities/tweet/model/types";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import {
	useAdminTweetCounts,
	useAdminTweets,
	useDeleteOwnTweet,
	useDeleteTweets,
	usePinTweet,
	useSetTweetsHidden,
	useWithdrawExternalTweet,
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
import {
	Ellipsis,
	ExternalLink,
	Eye,
	EyeOff,
	Pin,
	PinOff,
	Plus,
	ShieldOff,
	Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";

/**
 * /admin/tweets - 推文管理
 *
 * 全站推文按分组浏览，置顶全站只留一条，隐藏后只有作者本人还能看到；
 * 发推文与前台规则相同。外站转发分清本站转发者与 X 原作者，互动数只算本站。
 * 作者可以删除自己的推文；删除他人推文与下架共享原文需要 tweet:delete-any。
 */
export const Route = createFileRoute("/admin/tweets")({
	component: AdminTweetsPage,
});

const TABS: readonly { value: AdminTweetTab; label: string }[] = [
	{ value: "all", label: "全部" },
	{ value: "mine", label: "我的" },
	{ value: "others", label: "读者的" },
	{ value: "hidden", label: "已隐藏" },
	{ value: "external", label: "含外站转发" },
];

/** 分组口径说明，窄屏也能看到，不依赖悬停。 */
const TAB_HINTS: Partial<Record<AdminTweetTab, string>> = {
	mine: "当前账号发的推文，含你转发的 X 推文。",
	others: "其他账号发的本站推文，含 Bot 发布的，不含外站转发。",
	hidden: "隐藏后只有作者本人还能看到，可以恢复显示。",
	external: "本站用户转发的 X 推文。互动数只算本站，不归原作者。",
};

/** 待确认的删除：自己的推文走作者删除，其余走后台批量删除。 */
interface PendingDelete {
	ids: string[];
	own: boolean;
}

const PAGE_SIZE = 30;

/** 正文为空（纯图或纯 X 转发）时给出可读的占位。 */
function tweetSummary(tweet: Tweet): string {
	if (tweet.content.trim()) return tweet.content;
	if (tweet.external_tweet) return "转发了一条 X 推文";
	if (tweet.images.length > 0) return `${tweet.images.length} 张图片`;
	if (tweet.quote_of) return "引用了一条推文";
	return "（无正文）";
}

/** 外站转发的原作者：本站转发者在作者列，X 原作者单独一行。 */
function externalSourceLabel(external: ExternalTweet): string {
	const author = external.snapshot?.author;
	if (!author) return "转发的 X 原文暂不可用";
	return `X 原文作者：${author.name} @${author.handle}`;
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
	const deleteOwn = useDeleteOwnTweet();
	const withdraw = useWithdrawExternalTweet();
	const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
	const [deleting, setDeleting] = useState<PendingDelete | null>(null);
	const [withdrawing, setWithdrawing] = useState<string | null>(null);
	const [composerOpen, setComposerOpen] = useState(false);
	const busy =
		pinTweet.isPending ||
		setHidden.isPending ||
		deleteTweets.isPending ||
		deleteOwn.isPending ||
		withdraw.isPending;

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
		const done = {
			onSuccess: () => {
				setDeleting(null);
				setSelectedIds(new Set());
			},
		};
		const [only] = deleting.ids;
		if (deleting.own && only) deleteOwn.mutate({ id: only }, done);
		else deleteTweets.mutate({ ids: deleting.ids }, done);
	};
	const confirmWithdraw = () => {
		if (!withdrawing) return;
		withdraw.mutate({ externalId: withdrawing }, { onSuccess: () => setWithdrawing(null) });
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
							{row.author.is_bot && <Badge>Bot</Badge>}
							{row.pinned && (
								<Badge tone="accent" icon={<Pin aria-hidden="true" />}>
									置顶
								</Badge>
							)}
							{row.external_tweet && <Badge>外站转发</Badge>}
						</div>
						<p className="mt-0.5 line-clamp-2 text-sm wrap-anywhere text-muted-foreground">
							{tweetSummary(row)}
						</p>
						{row.external_tweet && (
							<p className="mt-0.5 truncate text-xs text-muted-foreground">
								{externalSourceLabel(row.external_tweet)}
							</p>
						)}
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
					title={`本站 ${row.like_count} 个赞 · ${row.comment_count} 条评论`}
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
				const own = row.author.id === me?.id;
				const showPin = canPin && !row.hidden && (row.pinned || own);
				const external = row.external_tweet;
				const showWithdraw = canDelete && !!external?.snapshot;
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
							{showWithdraw && external && (
								<DropdownMenuItem
									variant="destructive"
									disabled={busy}
									onClick={() => setWithdrawing(external.id)}
								>
									<ShieldOff />
									下架共享原文
								</DropdownMenuItem>
							)}
							{(canDelete || own) && (
								<DropdownMenuItem
									variant="destructive"
									onClick={() =>
										setDeleting({ ids: [row.id], own: own && !canDelete })
									}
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
						{TAB_HINTS[tab] && (
							<p className="pt-2 text-xs text-muted-foreground">{TAB_HINTS[tab]}</p>
						)}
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
										onClick={() => setDeleting({ ids: selected, own: false })}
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
						deleting && deleting.ids.length > 1
							? `删除选中的 ${deleting.ids.length} 条推文？删除后点赞和评论一起清除，不能恢复。只想让别人看不到可以改用隐藏。`
							: "删除这条推文？删除后点赞和评论一起清除，不能恢复。只想让别人看不到可以改用隐藏。"
					}
					confirmLabel="删除"
					loading={deleteTweets.isPending || deleteOwn.isPending}
				/>
				<ConfirmDialog
					open={withdrawing !== null}
					onOpenChange={(open) => {
						if (!open) setWithdrawing(null);
					}}
					onConfirm={confirmWithdraw}
					title="下架共享原文"
					description="所有本站转发和聊天分享将隐藏这条 X 原文，原文媒体会一并清理。本站感想与讨论保留。"
					confirmLabel="下架原文"
					loading={withdraw.isPending}
				/>
			</PageShell>
		</Tabs>
	);
}
