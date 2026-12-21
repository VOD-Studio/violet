import type { EmojiGroup } from "@entities/emoji/model/types";
import { CustomEmojiAdminSection } from "@features/admin-customemojis/ui/CustomEmojiAdminSection";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import {
	Button,
	ConfirmDialog,
	Empty,
	Input,
	Skeleton,
	Tabs,
	TabsContent,
	TabsCount,
	TabsList,
	TabsTrigger,
} from "@violet/ui";
import { cn } from "cn";
import { Search } from "lucide-react";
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
 * 「表情包」页签左栏 B站同步卡与按来源分组的包列表，右栏当前包的启停、尺寸、
 * 效果预览与表情网格；「用户上传」页签需 customemoji:manage。
 * 窄屏先看包列表，点进某个包看内容，再返回列表。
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
			<div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
				<Skeleton className="h-80 rounded-xl" />
				<Skeleton className="h-80 rounded-xl" />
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
			<div className="space-y-4">
				{canRefetch ? <BilibiliSyncCard groupCount={0} /> : null}
				<Empty
					title="还没有表情包"
					description="新建一个表情包，或从 B站拉取。"
					action={
						canManageGroup ? <Button onClick={openCreate}>新建表情包</Button> : null
					}
				/>
			</div>
		);
	} else {
		packs = (
			<div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
				<div className={cn("space-y-4", showDetailOnNarrow && "max-lg:hidden")}>
					{canRefetch ? <BilibiliSyncCard groupCount={biliCount} /> : null}
					{visible.length === 0 ? (
						<p className="px-3 text-sm text-muted-foreground">没有找到「{query}」</p>
					) : (
						<EmojiPackList
							groups={visible}
							selectedId={selected?.id ?? null}
							onSelect={(id) => {
								setSelectedId(id);
								setShowDetailOnNarrow(true);
							}}
							onCreate={canManageGroup ? openCreate : undefined}
						/>
					)}
				</div>
				<div className={cn(!showDetailOnNarrow && "max-lg:hidden")}>
					{selected ? (
						<EmojiPackDetail
							group={selected}
							// 包名命中时整包展示；否则用搜索词筛出包内命中的表情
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
			description="表情包在评论与聊天里通用；小表情跟着文字走，贴纸单独发送时放大、不套气泡。"
			action={
				activeTab === "packs" ? (
					<div className="w-56">
						<Input
							type="search"
							controlSize="sm"
							aria-label="按名字找表情"
							leading={<Search className="size-4" />}
							clearable
							placeholder="按名字找表情"
							value={query}
							onChange={(event) => setQuery(event.target.value)}
						/>
					</div>
				) : undefined
			}
		>
			{canManageCustom ? (
				<Tabs
					value={activeTab}
					onValueChange={(v) => setTab(v as "packs" | "custom")}
					className="min-h-0 flex-1"
				>
					<TabsList>
						<TabsTrigger value="packs">
							表情包
							<TabsCount>{groups.length}</TabsCount>
						</TabsTrigger>
						<TabsTrigger value="custom">用户上传</TabsTrigger>
					</TabsList>
					<TabsContent value="packs" className="flex min-h-0 flex-1 flex-col gap-4">
						{packs}
					</TabsContent>
					<TabsContent value="custom" className="flex min-h-0 flex-1 flex-col">
						<CustomEmojiAdminSection />
					</TabsContent>
				</Tabs>
			) : (
				packs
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
