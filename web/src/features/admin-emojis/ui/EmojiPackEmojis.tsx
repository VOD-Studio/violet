import type { Emoji, EmojiGroup, EmojiUploadResult } from "@entities/emoji/model/types";
import {
	useCreateEmoji,
	useDeleteEmoji,
	useUpdateEmoji,
} from "@features/admin-emojis/api/mutations";
import { useGroupEmojisAdmin } from "@features/admin-emojis/api/queries";
import type { CreateEmojiRequest, UpdateEmojiRequest } from "@features/admin-emojis/model/types";
import { Button, ConfirmDialog, iconProps, Pagination } from "@violet/ui";
import { cn } from "cn";

import { Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { EmojiCardSkeleton } from "./EmojiCard";
import { EmojiEditDialog } from "./EmojiEditDialog";
import { EmojiList, GRID_CLASS, PAGE_SIZE } from "./EmojiList";
import { EmojiToolbar } from "./EmojiToolbar";
import { EmojiUploader } from "./EmojiUploader";
import { emojiMatches } from "./emoji-pack";

/** 内层弹窗类型：edit/delete 同一时刻仅一个 open */
type InnerDialog = "edit" | "delete" | null;

interface EmojiPackEmojisProps {
	group: EmojiGroup;
	/** 顶部「按名字找表情」带入的关键字，切换分组或修改时重置分页 */
	searchQuery: string;
	/** 能否增改表情（emoji:create）；B站同步的包由同步维护，父层传 false 隐藏上传 */
	canUpload: boolean;
	canEdit: boolean;
	canDelete: boolean;
}

/**
 * EmojiPackEmojis - 选中表情包的表情网格
 *
 * 直接铺在右栏，不再藏进弹窗：网格（短码、图像）、批量选择删除、添加颜文字、
 * 单条编辑删除，以及上传入口（批量上传图片并立即落库）。
 */
export function EmojiPackEmojis({
	group,
	searchQuery,
	canUpload,
	canEdit,
	canDelete,
}: EmojiPackEmojisProps) {
	const groupId = group.id;
	// 组内新建表情默认继承分组的 size（1=小 2=大）
	const groupSize = group.meta?.size;
	const { data: emojis = [], isPending: loadingEmojis } = useGroupEmojisAdmin(groupId);
	const createEmoji = useCreateEmoji();
	const updateEmoji = useUpdateEmoji();
	const deleteEmoji = useDeleteEmoji();

	const [showUploader, setShowUploader] = useState(false);
	const [uploadBusy, setUploadBusy] = useState(false);
	const [localQuery, setLocalQuery] = useState("");
	const [currentPage, setCurrentPage] = useState(1);
	const query = localQuery || searchQuery;
	// 读取中先按分组里已知的表情数、套上搜索词占位（含分页条），读完时网格高度不变；
	// 已知是空包时不占位，直接显示空态。
	const matchedCount = useMemo(() => {
		if (!group.emojis) return 20;
		const q = query.trim().toLowerCase();
		return q
			? group.emojis.filter((emoji) => emojiMatches(emoji, q)).length
			: group.emojis.length;
	}, [group.emojis, query]);
	const placeholderCount = Math.min(matchedCount, PAGE_SIZE);
	const placeholderPages = Math.ceil(matchedCount / PAGE_SIZE);
	// 顶部搜索词变化时回到第一页，免得按旧页码切片出空列表
	const [lastSearchQuery, setLastSearchQuery] = useState(searchQuery);
	if (lastSearchQuery !== searchQuery) {
		setLastSearchQuery(searchQuery);
		setCurrentPage(1);
	}
	const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
	const [isSelectMode, setIsSelectMode] = useState(false);
	const [showAddText, setShowAddText] = useState(false);
	const [deleting, setDeleting] = useState(false);

	const [deleteConfirm, setDeleteConfirm] = useState<number[]>([]);
	const [editEmoji, setEditEmoji] = useState<Emoji | null>(null);
	// edit/delete 同一时刻仅一个 open
	const [innerDialog, setInnerDialog] = useState<InnerDialog>(null);
	const closeInner = () => setInnerDialog(null);

	const handleSearchChange = (value: string) => {
		setLocalQuery(value);
		setCurrentPage(1);
	};

	const toggleUploader = () => {
		if (
			showUploader &&
			uploadBusy &&
			!window.confirm("仍有表情排队或上传，收起将取消未完成项。是否收起？")
		)
			return;
		setShowUploader(!showUploader);
	};

	const handleUpload = (result: EmojiUploadResult) => {
		const name = result.url.split("/").pop() ?? "emoji";
		createEmoji.mutate(
			{
				groupId,
				body: { name, url: result.url, meta: groupSize ? { size: groupSize } : undefined },
			},
			{
				onSuccess: () => toast.success("表情已添加"),
				onError: (err) => toast.error(err.message),
			},
		);
	};

	const handleAddTextEmoji = (body: CreateEmojiRequest) => {
		createEmoji.mutate(
			{
				groupId,
				body: { ...body, meta: groupSize ? { size: groupSize } : undefined },
			},
			{
				onSuccess: () => {
					toast.success("文本表情已添加");
					setShowAddText(false);
				},
				onError: (err) => toast.error(err.message),
			},
		);
	};

	const startEdit = (emoji: Emoji) => {
		setEditEmoji(emoji);
		setInnerDialog("edit");
	};

	const handleSaveEdit = (body: UpdateEmojiRequest) => {
		if (!editEmoji) return;
		updateEmoji.mutate(
			{
				id: editEmoji.id,
				groupId,
				body,
			},
			{
				onSuccess: () => {
					toast.success("表情已更新");
					closeInner();
					setEditEmoji(null);
				},
				onError: (err) => toast.error(err.message),
			},
		);
	};

	const handleDelete = (id: number) => {
		setDeleteConfirm([id]);
		setInnerDialog("delete");
	};

	const handleBatchDelete = () => {
		if (selectedIds.size === 0) {
			toast.error("请先选择要删除的表情");
			return;
		}
		setDeleteConfirm(Array.from(selectedIds));
		setInnerDialog("delete");
	};

	const confirmDelete = async () => {
		setDeleting(true);
		let ok = 0;
		let fail = 0;
		for (const id of deleteConfirm) {
			try {
				await deleteEmoji.mutateAsync({ id, groupId });
				ok++;
			} catch {
				fail++;
			}
		}
		if (ok > 0) toast.success(`已删除 ${ok} 个表情`);
		if (fail > 0) toast.error(`${fail} 个表情删除失败`);
		setDeleting(false);
		setDeleteConfirm([]);
		setSelectedIds(new Set());
		setIsSelectMode(false);
		closeInner();
	};

	const toggleSelect = (id: number) => {
		setSelectedIds((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	};

	const toggleSelectAll = () => {
		const start = (currentPage - 1) * 40;
		const pageIds = emojis.slice(start, start + 40).map((e) => e.id);
		const allSelected = pageIds.every((id) => selectedIds.has(id));
		setSelectedIds((prev) => {
			const next = new Set(prev);
			if (allSelected) {
				pageIds.forEach((id) => {
					next.delete(id);
				});
			} else {
				pageIds.forEach((id) => {
					next.add(id);
				});
			}
			return next;
		});
	};

	const isTextGroup = group.type === 1;
	const gridNote = isTextGroup
		? "复制时取文字"
		: groupSize === 2
			? "按贴纸档位排列，悬停播放动图"
			: "按小表情档位排列";

	return (
		<section aria-label={`${group.name} 的表情`} className="space-y-3">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-sm">
					<span className="font-medium">
						{loadingEmojis ? (group.emojis?.length ?? 0) : emojis.length} 个表情
					</span>
					<span className="ml-2 text-xs text-muted-foreground">{gridNote}</span>
				</p>
				{canUpload && !isTextGroup ? (
					<Button
						type="button"
						size="sm"
						variant={showUploader ? "secondary" : "outline"}
						aria-expanded={showUploader}
						leftIcon={<Upload {...iconProps(14)} />}
						onClick={toggleUploader}
					>
						上传
					</Button>
				) : null}
			</div>

			{showUploader && canUpload ? (
				<EmojiUploader onUpload={handleUpload} maxFiles={20} onBusyChange={setUploadBusy} />
			) : null}

			{canEdit || canDelete ? (
				<EmojiToolbar
					searchQuery={localQuery}
					onSearchChange={handleSearchChange}
					isSelectMode={isSelectMode}
					onToggleSelectMode={() => {
						setIsSelectMode(!isSelectMode);
						if (isSelectMode) setSelectedIds(new Set());
					}}
					selectedCount={selectedIds.size}
					onBatchDelete={handleBatchDelete}
					showAddText={showAddText}
					onToggleAddText={() => setShowAddText(!showAddText)}
					onAddTextEmoji={handleAddTextEmoji}
					isAddingText={createEmoji.isPending}
				/>
			) : null}

			{loadingEmojis && placeholderCount > 0 ? (
				// 切换表情包时先占住网格的高度，避免内容先塌成空态再撑开导致整页跳动
				<div
					role="status"
					aria-label="正在读取表情"
					className={cn(
						"grid gap-3",
						GRID_CLASS[isTextGroup ? "text" : groupSize === 2 ? "large" : "small"],
					)}
				>
					{Array.from({ length: placeholderCount }, (_, i) => (
						<EmojiCardSkeleton key={i} />
					))}
					{placeholderPages > 1 ? (
						<div className="invisible col-span-full mt-1" aria-hidden="true">
							<Pagination
								page={1}
								totalPages={placeholderPages}
								onPageChange={() => {}}
							/>
						</div>
					) : null}
				</div>
			) : (
				<EmojiList
					emojis={emojis}
					searchQuery={query}
					currentPage={currentPage}
					onPageChange={setCurrentPage}
					isSelectMode={isSelectMode}
					selectedIds={selectedIds}
					onToggleSelect={toggleSelect}
					onToggleSelectAll={toggleSelectAll}
					onEdit={canEdit ? startEdit : undefined}
					onDelete={canDelete ? handleDelete : undefined}
					density={isTextGroup ? "text" : groupSize === 2 ? "large" : "small"}
					emptyHint={canUpload && !isTextGroup ? "点上方「上传」添加表情" : undefined}
				/>
			)}

			<EmojiEditDialog
				open={innerDialog === "edit"}
				onOpenChange={(o) => {
					if (!o) closeInner();
				}}
				emoji={editEmoji}
				onSave={handleSaveEdit}
				isSaving={updateEmoji.isPending}
			/>

			<ConfirmDialog
				open={innerDialog === "delete"}
				onOpenChange={(o: boolean) => {
					if (!o) closeInner();
				}}
				title="删除表情"
				description={
					deleteConfirm.length > 1
						? `确定要删除这 ${deleteConfirm.length} 个表情吗？此操作不可撤销。`
						: "确定要删除这个表情吗？此操作不可撤销。"
				}
				confirmLabel="删除"
				loading={deleting}
				onConfirm={confirmDelete}
			/>
		</section>
	);
}
