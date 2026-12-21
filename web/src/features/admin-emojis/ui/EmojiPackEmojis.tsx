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
import { CheckSquare, Plus, Square, Trash2, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { type EmojiCardDensity, EmojiCardSkeleton } from "./EmojiCard";
import { EmojiEditDialog } from "./EmojiEditDialog";
import { EmojiList, GRID_CLASS, PAGE_SIZE } from "./EmojiList";
import { EmojiToolbar } from "./EmojiToolbar";
import { EmojiUploader } from "./EmojiUploader";
import { emojiMatches } from "./emoji-pack";

type InnerDialog = "edit" | "delete" | null;

interface EmojiPackEmojisProps {
	group: EmojiGroup;
	/** 顶部统一搜索栏带入的关键字，切换分组或修改时重置分页 */
	searchQuery: string;
	/** 能否上传图片表情（emoji:create 且非 B站同步包） */
	canUpload: boolean;
	canEdit: boolean;
	canDelete: boolean;
}

/**
 * EmojiPackEmojis - 选中表情包的内容区
 *
 * 单行操作条（计数、批量选择、文本表情、图片上传）+ 紧凑表情网格，不再重复嵌套搜索框。
 */
export function EmojiPackEmojis({
	group,
	searchQuery,
	canUpload,
	canEdit,
	canDelete,
}: EmojiPackEmojisProps) {
	const groupId = group.id;
	const groupSize = group.meta?.size;
	const { data: emojis = [], isPending: loadingEmojis } = useGroupEmojisAdmin(groupId);
	const createEmoji = useCreateEmoji();
	const updateEmoji = useUpdateEmoji();
	const deleteEmoji = useDeleteEmoji();

	const [showUploader, setShowUploader] = useState(false);
	const [uploadBusy, setUploadBusy] = useState(false);
	const [currentPage, setCurrentPage] = useState(1);
	const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
	const [isSelectMode, setIsSelectMode] = useState(false);
	const [showAddText, setShowAddText] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const [deleteConfirm, setDeleteConfirm] = useState<number[]>([]);
	const [editEmoji, setEditEmoji] = useState<Emoji | null>(null);
	const [innerDialog, setInnerDialog] = useState<InnerDialog>(null);
	const closeInner = () => setInnerDialog(null);

	const [lastSearchQuery, setLastSearchQuery] = useState(searchQuery);
	if (lastSearchQuery !== searchQuery) {
		setLastSearchQuery(searchQuery);
		setCurrentPage(1);
	}

	const matchedCount = useMemo(() => {
		const source = loadingEmojis ? (group.emojis ?? []) : emojis;
		if (loadingEmojis && !group.emojis) return 20;
		const q = searchQuery.trim().toLowerCase();
		return q ? source.filter((emoji) => emojiMatches(emoji, q)).length : source.length;
	}, [loadingEmojis, group.emojis, emojis, searchQuery]);

	const placeholderCount = Math.min(matchedCount, PAGE_SIZE);
	const placeholderPages = Math.ceil(matchedCount / PAGE_SIZE);

	const toggleUploader = () => {
		if (
			showUploader &&
			uploadBusy &&
			!window.confirm("仍有表情排队或上传，收起将取消未完成项。是否收起？")
		) {
			return;
		}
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
			{ id: editEmoji.id, groupId, body },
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
		const q = searchQuery.trim().toLowerCase();
		const visible = q ? emojis.filter((emoji) => emojiMatches(emoji, q)) : emojis;
		const start = (currentPage - 1) * PAGE_SIZE;
		const pageIds = visible.slice(start, start + PAGE_SIZE).map((e) => e.id);
		const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
		setSelectedIds((prev) => {
			const next = new Set(prev);
			if (allSelected) {
				for (const id of pageIds) next.delete(id);
			} else {
				for (const id of pageIds) next.add(id);
			}
			return next;
		});
	};

	const isTextGroup = group.type === 1;
	const density: EmojiCardDensity = isTextGroup ? "text" : groupSize === 2 ? "large" : "small";
	const totalCount = loadingEmojis ? (group.emojis?.length ?? 0) : emojis.length;
	const gridNote = isTextGroup
		? "复制时取文字"
		: groupSize === 2
			? "贴纸 · 单发 120px，悬停播动图"
			: "小表情 · 行内 20px / 单发 40px";

	return (
		<section aria-label={`${group.name} 的表情`} className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex flex-wrap items-baseline gap-2">
					<span className="text-sm font-medium tabular-nums text-foreground">
						{searchQuery.trim()
							? `匹配 ${matchedCount} / ${totalCount} 个表情`
							: `共 ${totalCount} 个表情`}
					</span>
					<span className="text-xs text-muted-foreground">{gridNote}</span>
				</div>

				<div className="flex flex-wrap items-center gap-1.5">
					{canDelete ? (
						<Button
							type="button"
							variant={isSelectMode ? "secondary" : "ghost"}
							size="sm"
							onClick={() => {
								setIsSelectMode(!isSelectMode);
								if (isSelectMode) setSelectedIds(new Set());
							}}
						>
							{isSelectMode ? (
								<>
									<CheckSquare {...iconProps(14)} />
									取消选择
								</>
							) : (
								<>
									<Square {...iconProps(14)} />
									批量选择
								</>
							)}
						</Button>
					) : null}

					{isSelectMode && selectedIds.size > 0 ? (
						<Button
							type="button"
							variant="destructive"
							size="sm"
							leftIcon={<Trash2 {...iconProps(14)} />}
							onClick={handleBatchDelete}
						>
							删除 ({selectedIds.size})
						</Button>
					) : null}

					{canEdit ? (
						<Button
							type="button"
							variant={showAddText ? "secondary" : "outline"}
							size="sm"
							aria-expanded={showAddText}
							leftIcon={<Plus {...iconProps(14)} />}
							onClick={() => setShowAddText(!showAddText)}
						>
							文本表情
						</Button>
					) : null}

					{canUpload && !isTextGroup ? (
						<Button
							type="button"
							size="sm"
							variant={showUploader ? "secondary" : "primary"}
							aria-expanded={showUploader}
							leftIcon={<Upload {...iconProps(14)} />}
							onClick={toggleUploader}
						>
							上传
						</Button>
					) : null}
				</div>
			</div>

			{showUploader && canUpload ? (
				<EmojiUploader onUpload={handleUpload} maxFiles={20} onBusyChange={setUploadBusy} />
			) : null}

			{canEdit ? (
				<EmojiToolbar
					open={showAddText}
					onClose={() => setShowAddText(false)}
					onSubmitEmoji={handleAddTextEmoji}
					isPending={createEmoji.isPending}
				/>
			) : null}

			{loadingEmojis && placeholderCount > 0 ? (
				<div
					role="status"
					aria-label="正在读取表情"
					className={cn("grid gap-2.5", GRID_CLASS[density])}
				>
					{Array.from({ length: placeholderCount }, (_, i) => (
						<EmojiCardSkeleton key={i} density={density} />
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
					searchQuery={searchQuery}
					currentPage={currentPage}
					onPageChange={setCurrentPage}
					isSelectMode={isSelectMode}
					selectedIds={selectedIds}
					onToggleSelect={toggleSelect}
					onToggleSelectAll={toggleSelectAll}
					onEdit={canEdit ? startEdit : undefined}
					onDelete={canDelete ? handleDelete : undefined}
					density={density}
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
