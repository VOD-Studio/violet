import type { EmojiGroup } from "@entities/emoji/model/types";
import { CustomEmojiAdminSection } from "@features/admin-customemojis/ui/CustomEmojiAdminSection";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import {
	Button,
	ConfirmDialog,
	Empty,
	Input,
	iconProps,
	Skeleton,
	Tabs,
	TabsContent,
	TabsCount,
	TabsList,
	TabsTrigger,
} from "@violet/ui";
import { cn } from "cn";
import { Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useDeleteEmojiGroup } from "../api/mutations";
import { useAllEmojiGroupsAdmin } from "../api/queries";
import { BilibiliSyncCard } from "./BilibiliSyncCard";
import { EmojiGroupFormDialog } from "./EmojiGroupFormDialog";
import { EmojiPackDetail } from "./EmojiPackDetail";
import { EmojiPackList } from "./EmojiPackList";
import { packMatches, packNameMatches } from "./emoji-pack";

/**
 * AdminEmojiPage - /admin/emojis
 *
 * 顶部单搜索框 + B站同步状态按钮 + 新建表情包；
 * 下方收口为单卡左右分栏工作区（左栏分组目录、右栏紧凑控制条与表情网格），
 * 窄屏在包列表与包详情之间切换。
 */
export function AdminEmojiPage() {
	const { data: groups = [], isLoading, error, refetch } = useAllEmojiGroupsAdmin();
	const deleteGroup = useDeleteEmojiGroup();

	const canManageGroup = useHasPermission("emoji:manage-group");
	const canCreateEmoji = useHasPermission("emoji:create");
	const canDeleteEmoji = useHasPermission("emoji:delete");
	const canRefetch = useHasPermission("emoji:refetch");
	const canManageCustom = useHasPermission("customemoji:manage");

	const [tab, setTab] = useState<"packs" | "custom">("packs");
	const activeTab = canManageCustom ? tab : "packs";
	const [query, setQuery] = useState("");
	const [selectedId, setSelectedId] = useState<number | null>(null);
	const [showDetailOnNarrow, setShowDetailOnNarrow] = useState(false);
	const [formOpen, setFormOpen] = useState(false);
	const [editing, setEditing] = useState<EmojiGroup | null>(null);
	const [deleting, setDeleting] = useState<EmojiGroup | null>(null);

	const visible = useMemo(() => groups.filter((g) => packMatches(g, query)), [groups, query]);
	const selected = visible.find((g) => g.id === selectedId) ?? visible[0] ?? null;
	const biliCount = groups.filter((g) => g.source === "bilibili").length;

	const openCreate = () => {
		setEditing(null);
		setFormOpen(true);
	};

	const confirmDelete = () => {
		if (!deleting) return;
		deleteGroup.mutate(
			{ id: deleting.id },
			{
				onSuccess: () => {
					toast.success("表情包已删除");
					setDeleting(null);
					setShowDetailOnNarrow(false);
				},
				onError: (err) => {
					toast.error(err.message);
					setDeleting(null);
				},
			},
		);
	};

	let packs: React.ReactNode;
	if (isLoading) {
		packs = (
			<div className="grid min-h-0 flex-1 overflow-hidden rounded-2xl border border-border bg-card lg:grid-cols-[15.5rem_minmax(0,1fr)]">
				<div className="space-y-2 border-border p-3 lg:border-r">
					<Skeleton className="h-12 rounded-xl" />
					<Skeleton className="h-12 rounded-xl" />
					<Skeleton className="h-12 rounded-xl" />
				</div>
				<div className="p-5">
					<Skeleton className="h-full min-h-80 rounded-xl" />
				</div>
			</div>
		);
	} else if (error) {
		packs = (
			<Empty
				title="表情包加载失败"
				description={error.message}
				action={
					<Button variant="outline" size="sm" onClick={() => refetch().catch(() => {})}>
						重试
					</Button>
				}
			/>
		);
	} else if (groups.length === 0) {
		packs = (
			<Empty
				title="还没有表情包"
				description="新建一个表情包，或点击右上角从 B站同步。"
				action={
					canManageGroup ? (
						<Button
							size="sm"
							leftIcon={<Plus {...iconProps(14)} />}
							onClick={openCreate}
						>
							新建表情包
						</Button>
					) : null
				}
			/>
		);
	} else if (visible.length === 0) {
		packs = (
			<Empty
				title={`没有找到「${query}」`}
				description="换个关键词试试，或清空搜索查看全部表情包。"
				action={
					<Button variant="outline" size="sm" onClick={() => setQuery("")}>
						清空搜索
					</Button>
				}
			/>
		);
	} else {
		packs = (
			<div className="grid min-h-0 flex-1 overflow-hidden rounded-2xl border border-border bg-card lg:grid-cols-[15.5rem_minmax(0,1fr)]">
				<aside
					aria-label="表情包分组"
					className={cn(
						"min-h-0 border-border bg-muted/20 lg:border-r",
						showDetailOnNarrow && "max-lg:hidden",
					)}
				>
					<EmojiPackList
						groups={visible}
						selectedId={selected?.id ?? null}
						onSelect={(id) => {
							setSelectedId(id);
							setShowDetailOnNarrow(true);
						}}
					/>
				</aside>
				<div className={cn("min-h-0 min-w-0", !showDetailOnNarrow && "max-lg:hidden")}>
					{selected ? (
						<EmojiPackDetail
							group={selected}
							searchQuery={packNameMatches(selected, query) ? "" : query}
							canManageGroup={canManageGroup}
							canCreateEmoji={canCreateEmoji}
							canDeleteEmoji={canDeleteEmoji}
							onEdit={(group) => {
								setEditing(group);
								setFormOpen(true);
							}}
							onDelete={setDeleting}
							onBack={() => setShowDetailOnNarrow(false)}
						/>
					) : null}
				</div>
			</div>
		);
	}

	return (
		<PageShell
			title="表情"
			description="管理评论与聊天共用的表情包，支持小表情与贴纸两档尺寸。"
			action={
				activeTab === "packs" ? (
					<div className="flex flex-wrap items-center gap-2">
						<div className="w-52 sm:w-60">
							<Input
								type="search"
								controlSize="sm"
								aria-label="按名字找表情"
								leading={<Search className="size-4" />}
								clearable
								placeholder="搜索表情包或短码…"
								value={query}
								onChange={(event) => setQuery(event.target.value)}
							/>
						</div>
						{canRefetch ? <BilibiliSyncCard groupCount={biliCount} /> : null}
						{canManageGroup ? (
							<Button
								type="button"
								size="sm"
								leftIcon={<Plus {...iconProps(14)} />}
								onClick={openCreate}
							>
								新建表情包
							</Button>
						) : null}
					</div>
				) : undefined
			}
		>
			{canManageCustom ? (
				<Tabs
					value={activeTab}
					onValueChange={(v) => setTab(v as "packs" | "custom")}
					className="flex min-h-0 flex-1 flex-col"
				>
					<TabsList>
						<TabsTrigger value="packs">
							表情包
							<TabsCount>{groups.length}</TabsCount>
						</TabsTrigger>
						<TabsTrigger value="custom">用户上传</TabsTrigger>
					</TabsList>
					<TabsContent value="packs" className="flex min-h-0 flex-1 flex-col">
						{packs}
					</TabsContent>
					<TabsContent value="custom" className="flex min-h-0 flex-1 flex-col">
						<CustomEmojiAdminSection />
					</TabsContent>
				</Tabs>
			) : (
				<div className="flex min-h-0 flex-1 flex-col">{packs}</div>
			)}

			<EmojiGroupFormDialog
				open={formOpen}
				onOpenChange={setFormOpen}
				editingGroup={editing}
				groupCount={groups.length}
			/>
			<ConfirmDialog
				open={deleting !== null}
				onOpenChange={(open: boolean) => {
					if (!open) setDeleting(null);
				}}
				title="删除表情包"
				description={`确定要删除「${deleting?.name ?? ""}」吗？包里的表情也会一起删除，旧内容里用到的这些表情会变回文字。如果只是不想再让人选用，停用就够了。`}
				confirmLabel="删除"
				loading={deleteGroup.isPending}
				onConfirm={confirmDelete}
			/>
		</PageShell>
	);
}
