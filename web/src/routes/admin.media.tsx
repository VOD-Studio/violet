import { mediaCatalogKeys } from "@entities/media/api/keys";
import { useInfiniteMediaCatalog, useMediaCatalog } from "@entities/media/api/queries";
import { useChunkedUpload } from "@entities/media/hooks/use-chunked-upload";
import {
	isImageOnlyPurpose,
	MEDIA_PURPOSE_LABELS,
	MEDIA_PURPOSE_OPTIONS,
	MEDIA_TYPE_OPTIONS,
} from "@entities/media/model/constants";
import type { MediaFile, MediaPurpose } from "@entities/media/model/types";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useAdminDeleteFile, useBatchDeleteMedia } from "@features/admin-media/api/mutations";
import { getMediaErrorMessage } from "@features/admin-media/lib/format";
import { EditMediaDialog } from "@features/admin-media/ui/EditMediaDialog";
import { MediaCoverDialog } from "@features/admin-media/ui/MediaCoverDialog";
import { MediaGrid } from "@features/admin-media/ui/MediaGrid";
import { MediaGridSkeleton } from "@features/admin-media/ui/MediaGridSkeleton";
import { MediaLightbox } from "@features/admin-media/ui/MediaLightbox";
import { MediaReferencesTab } from "@features/admin-media/ui/MediaReferencesTab";
import { type MediaViewMode, MediaViewSwitch } from "@features/admin-media/ui/MediaViewSwitch";
import { DEFAULT_PAGE_SIZE, usePagedQuery } from "@features/admin-shared/ui/data-table";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useReplaceMediaFile } from "@features/upload/api/mutations";
import type { CropRect } from "@features/upload/lib/crop-image";
import { cropImageToBlob } from "@features/upload/lib/crop-image";
import { Uploader } from "@features/upload/ui/Uploader";
import { withCrop } from "@shared/lib/crop-url";
import { formatDate } from "@shared/lib/date";
import { ImageCropper } from "@shared/ui/image-cropper/ImageCropper";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
	Badge,
	Button,
	ConfirmDialog,
	DataTable,
	type DataTableColumn,
	type DataTablePagination,
	iconProps,
	Label,
	Modal,
	SearchInput,
	Segmented,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Switch,
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@violet/ui";
import { Images, Link2, Pencil, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

/**
 * /admin/media - 素材管理页
 *
 * 全局素材库：网格/表格双视图（Segmented 切换）、用途/类型筛选、搜索、
 * 上传（分片+进度）、灯箱预览、元数据编辑、删除。
 */
export const Route = createFileRoute("/admin/media")({
	component: AdminMediaPage,
});

type AdminMediaTab = "library" | "references";

/** 类型页签：与后端 type 筛选同一组取值 */
const MEDIA_TYPE_TABS = MEDIA_TYPE_OPTIONS.map((opt) =>
	opt.value === "all"
		? { value: "all", label: "全部" }
		: opt.value === "file"
			? { value: "file", label: "文件" }
			: opt,
);

function AdminMediaPage() {
	const [activeTab, setActiveTab] = useState<AdminMediaTab>("library");
	const [inspectedFileId, setInspectedFileId] = useState<string | null>(null);

	// 筛选状态
	const [purpose, setPurpose] = useState<string>("");
	const [fileType, setFileType] = useState<string>("");
	const isImageOnly = isImageOnlyPurpose(purpose);
	const [keyword, setKeyword] = useState<string>("");
	const [unreferenced, setUnreferenced] = useState(false);
	const [view, setView] = useState<MediaViewMode>("grid");
	const pageSize = DEFAULT_PAGE_SIZE;

	// 弹窗状态
	const [editFile, setEditFile] = useState<MediaFile | null>(null);
	const [editOpen, setEditOpen] = useState(false);
	const [coverFile, setCoverFile] = useState<MediaFile | null>(null);
	const [coverOpen, setCoverOpen] = useState(false);
	const [cropFile, setCropFile] = useState<MediaFile | null>(null);
	const [cropOpen, setCropOpen] = useState(false);
	const [cropRect, setCropRect] = useState<CropRect | undefined>(undefined);
	const [overwrite, setOverwrite] = useState(false);
	const replaceMedia = useReplaceMediaFile();
	const [deleteFile, setDeleteFile] = useState<MediaFile | null>(null);
	const [deleteOpen, setDeleteOpen] = useState(false);
	const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
	const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
	const [previewIndex, setPreviewIndex] = useState<number>(-1);

	const canUpload = useHasPermission("media:upload");
	const canDeleteMedia = useHasPermission("media:delete");
	// 图片预览的触发元素，用于从卡片位置展开动画
	const [previewTrigger, setPreviewTrigger] = useState<HTMLElement | null>(null);

	// 统一筛选参数
	const filterParams = useMemo(
		() => ({
			purpose: purpose || undefined,
			type: fileType || undefined,
			keyword: keyword || undefined,
			unreferenced: unreferenced || undefined,
		}),
		[purpose, fileType, keyword, unreferenced],
	);
	// 类型页签的数量随用途、搜索与「只看未引用」一起变化，只取总数
	const countBase = {
		purpose: purpose || undefined,
		keyword: keyword || undefined,
		unreferenced: unreferenced || undefined,
		page: 1,
		limit: 1,
	};
	const typeCounts: Record<string, number | undefined> = {
		all: useMediaCatalog(countBase).data?.pagination?.total,
		image: useMediaCatalog({ ...countBase, type: "image" }).data?.pagination?.total,
		video: useMediaCatalog({ ...countBase, type: "video" }).data?.pagination?.total,
		audio: useMediaCatalog({ ...countBase, type: "audio" }).data?.pagination?.total,
		file: useMediaCatalog({ ...countBase, type: "file" }).data?.pagination?.total,
	};

	const {
		data: tableData,
		isLoading: isTableLoading,
		error: tableError,
		pagination,
		setPage,
	} = usePagedQuery(useMediaCatalog, filterParams);
	const tableFiles = tableData?.data ?? [];

	const {
		data: infiniteData,
		error: gridError,
		isLoading: isGridLoading,
		fetchNextPage,
		hasNextPage,
		isFetchingNextPage,
	} = useInfiniteMediaCatalog({
		...filterParams,
		limit: pageSize,
	});
	const gridFiles = useMemo(
		() => infiniteData?.pages.flatMap((p) => p.data) ?? [],
		[infiniteData?.pages],
	);
	const gridTotal = infiniteData?.pages[0]?.pagination.total ?? 0;

	const sentinelRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (view !== "grid") return;
		const el = sentinelRef.current;
		if (!el) return;

		const observer = new IntersectionObserver(
			(entries) => {
				if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) {
					fetchNextPage();
				}
			},
			{ rootMargin: "200px" },
		);

		observer.observe(el);
		return () => observer.disconnect();
	}, [view, hasNextPage, isFetchingNextPage, fetchNextPage]);

	const currentFiles = view === "grid" ? gridFiles : tableFiles;
	const currentError = view === "grid" ? gridError : tableError;
	const toggleSelect = (file: MediaFile) => {
		setSelectedIds((prev) => {
			const next = new Set(prev);
			if (next.has(file.id)) next.delete(file.id);
			else next.add(file.id);
			return next;
		});
	};
	const currentLoading = view === "grid" ? isGridLoading : isTableLoading;
	const deleteMutation = useAdminDeleteFile();
	const batchDeleteMutation = useBatchDeleteMedia();
	const queryClient = useQueryClient();

	const handleBatchDelete = () => {
		if (selectedIds.size === 0) return;
		batchDeleteMutation.mutate(Array.from(selectedIds), {
			onSuccess: (res) => {
				setBatchDeleteOpen(false);
				if (res.blocked && res.blocked.length > 0) {
					const summary = res.blocked
						.slice(0, 2)
						.map((item) => `${item.original_name}（${item.reason}）`)
						.join("；");
					const suffix = res.blocked.length > 2 ? ` 等 ${res.blocked.length} 项` : "";
					if (res.deleted > 0) {
						toast.warning(
							`已软删除 ${res.deleted} 个素材，${res.blocked.length} 个被引用拦截：${summary}${suffix}`,
						);
					} else {
						toast.error(
							`未能删除，${res.blocked.length} 个素材仍被引用：${summary}${suffix}`,
						);
					}
					setSelectedIds(new Set(res.blocked.map((item) => item.file_id)));
				} else {
					toast.success(`已软删除 ${res.deleted} 个素材`);
					setSelectedIds(new Set());
				}
			},
			onError: (err) => toast.error(getMediaErrorMessage(err, "批量删除失败")),
		});
	};

	const handleInspectReferences = (file: MediaFile) => {
		setInspectedFileId(file.id);
		setActiveTab("references");
	};

	const handleEdit = (file: MediaFile) => {
		setEditFile(file);
		setEditOpen(true);
	};

	const handlePickCover = (file: MediaFile) => {
		setCoverFile(file);
		setCoverOpen(true);
	};

	const { uploadFile } = useChunkedUpload({ purpose: "material" });

	const handleCrop = (file: MediaFile) => {
		setCropFile(file);
		setCropRect(undefined);
		setOverwrite(false);
		setCropOpen(true);
	};

	const handleCropConfirm = async () => {
		if (!cropFile || !cropRect) return;
		const isGif = cropFile.mime_type.includes("gif");
		try {
			if (isGif) {
				// GIF:不重编码(保留动画),把 ?crop 坐标拼到 URL 复制给用户
				const url = withCrop(cropFile.url, cropRect);
				try {
					await navigator.clipboard.writeText(url);
					toast.success("已复制裁剪后 URL(GIF 保留动画)");
				} catch {
					// clipboard 不可用时降级:toast 显示 URL 供手动复制
					toast(url, { description: "剪贴板不可用,请手动复制此 URL" });
				}
				setCropOpen(false);
				return;
			}
			const blob = await cropImageToBlob(cropFile.url, cropRect);
			const name = cropFile.original_name.replace(/\.[^.]+$/, "") || "cropped";
			const file = new File([blob], `${name}.webp`, { type: "image/webp" });
			if (overwrite) {
				// 覆盖原图:走 replace 接口,file_id 不变,指针指向裁剪后文件
				await replaceMedia.mutateAsync({ fileId: cropFile.id, file });
				toast.success("已覆盖原图");
			} else {
				// 新建:走标准上传产生新素材记录
				await uploadFile(file);
				toast.success("已上传裁剪后的新素材");
			}
			queryClient.invalidateQueries({ queryKey: mediaCatalogKeys.lists() });
			setCropOpen(false);
		} catch (e) {
			toast.error(e instanceof Error ? e.message : "裁剪失败");
		}
	};

	const handleDelete = (file: MediaFile) => {
		setDeleteFile(file);
		setDeleteOpen(true);
	};

	const confirmDelete = () => {
		if (!deleteFile) return;
		const target = deleteFile;
		deleteMutation.mutate(target.id, {
			onSuccess: () => {
				toast.success("已标记为软删除");
				setDeleteOpen(false);
				setDeleteFile(null);
			},
			onError: (err) => {
				toast.error(getMediaErrorMessage(err, "删除失败"), {
					action: {
						label: "查看引用",
						onClick: () => handleInspectReferences(target),
					},
				});
				setDeleteOpen(false);
			},
		});
	};

	const handlePreview = (file: MediaFile, trigger?: HTMLElement | null) => {
		const idx = currentFiles.findIndex((f) => f.id === file.id);
		setPreviewIndex(idx);
		setPreviewTrigger(trigger ?? null);
	};

	return (
		<Tabs
			value={activeTab}
			onValueChange={(v) => setActiveTab(v as AdminMediaTab)}
			className="h-full min-w-0"
		>
			<PageShell
				title="素材"
				description="图片、视频、音频与文件；用途来自实际使用场景，引用以全站核对为准。"
				action={
					canUpload ? (
						<Uploader
							entry="button"
							purpose="material"
							accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.rar,.7z,.md"
							maxSize={1024 * 1024 * 1024}
							maxFiles={10}
							label="上传素材"
							hint="支持图片、视频、音频、文档，单文件最大 1GB"
							onBatchUploaded={() => {
								void queryClient.invalidateQueries({
									queryKey: mediaCatalogKeys.lists(),
								});
							}}
						/>
					) : null
				}
				sticky={
					<div className="space-y-3">
						<TabsList aria-label="素材管理视图">
							<TabsTrigger value="library">素材库</TabsTrigger>
							<TabsTrigger value="references">引用与清理</TabsTrigger>
						</TabsList>

						{activeTab === "library" ? (
							<Segmented
								value={isImageOnly ? "image" : fileType || "all"}
								disabled={isImageOnly}
								onValueChange={(v) => {
									setFileType(v === "all" ? "" : v);
									setPage(1);
								}}
								segments={MEDIA_TYPE_TABS.map((tab) => ({
									value: tab.value,
									label:
										typeCounts[tab.value] === undefined
											? tab.label
											: `${tab.label} ${typeCounts[tab.value]}`,
								}))}
							/>
						) : null}
						{activeTab === "library" ? (
							<div className="flex flex-wrap items-center gap-3 pt-1">
								<Select
									value={purpose || "all"}
									onValueChange={(v) => {
										const next = v === "all" ? "" : v;
										setPurpose(next);
										if (isImageOnlyPurpose(next)) {
											setFileType("");
										}
										setPage(1);
									}}
								>
									<SelectTrigger className="h-9 w-32 text-xs">
										<SelectValue placeholder="用途" />
									</SelectTrigger>
									<SelectContent>
										{MEDIA_PURPOSE_OPTIONS.map((opt) => (
											<SelectItem key={opt.value} value={opt.value}>
												{opt.label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>

								<div className="min-w-40 max-w-72 flex-1">
									<SearchInput
										controlSize="sm"
										aria-label="搜索媒体文件名"
										defaultValue=""
										placeholder="搜索文件名…"
										onSearch={(v) => {
											setKeyword(v);
											setPage(1);
										}}
									/>
								</div>

								<div className="flex items-center gap-2 text-sm">
									<Switch
										id="media-unreferenced-only"
										checked={unreferenced}
										onCheckedChange={(checked) => {
											setUnreferenced(checked);
											setSelectedIds(new Set());
											setPage(1);
										}}
									/>
									<Label htmlFor="media-unreferenced-only">只看未引用</Label>
								</div>

								<MediaViewSwitch value={view} onValueChange={setView} />
							</div>
						) : null}
					</div>
				}
			>
				<TabsContent value="library" className="min-w-0">
					{/* 素材库内容区 */}
					{unreferenced && currentError ? (
						<div className="flex h-40 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
							<Link2 className="size-6 opacity-40" />
							<p className="text-sm">
								{getMediaErrorMessage(currentError, "暂时判断不了哪些素材未被引用")}
							</p>
						</div>
					) : currentLoading && currentFiles.length === 0 ? (
						view === "grid" ? (
							<MediaGridSkeleton count={10} />
						) : (
							<MediaTable
								files={[]}
								loading={true}
								selectedIds={selectedIds}
								onSelectionChange={setSelectedIds}
							/>
						)
					) : currentFiles.length === 0 ? (
						<div className="flex h-40 flex-col items-center justify-center gap-2 text-muted-foreground">
							<Images className="size-6 opacity-40" />
							<p className="text-sm">暂无素材</p>
						</div>
					) : view === "grid" ? (
						<div className="space-y-6">
							{selectedIds.size > 0 ? (
								<div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
									<span>已选 {selectedIds.size} 个</span>
									{canDeleteMedia ? (
										<Button
											size="sm"
											variant="destructive"
											loading={batchDeleteMutation.isPending}
											onClick={() => setBatchDeleteOpen(true)}
										>
											批量删除
										</Button>
									) : null}
									<Button
										size="sm"
										variant="ghost"
										onClick={() => setSelectedIds(new Set())}
									>
										取消选择
									</Button>
								</div>
							) : null}
							<MediaGrid
								files={gridFiles}
								selectedIds={selectedIds}
								onToggleSelect={canDeleteMedia ? toggleSelect : undefined}
								onPreview={handlePreview}
								onEdit={canUpload ? handleEdit : undefined}
								onDelete={canDeleteMedia ? handleDelete : undefined}
								onInspectReferences={handleInspectReferences}
								onPickCover={canUpload ? handlePickCover : undefined}
								onCrop={canUpload ? handleCrop : undefined}
							/>

							{/* 触底哨兵与追加加载状态 */}
							<div ref={sentinelRef} className="py-2">
								{isFetchingNextPage ? (
									<MediaGridSkeleton count={5} />
								) : !hasNextPage && gridFiles.length > 0 ? (
									<p className="py-4 text-center text-xs text-muted-foreground">
										已加载全部 {gridTotal} 个素材
									</p>
								) : null}
							</div>
						</div>
					) : (
						<MediaTable
							files={tableFiles}
							selectedIds={selectedIds}
							onSelectionChange={setSelectedIds}
							onEdit={canUpload ? handleEdit : undefined}
							onDelete={canDeleteMedia ? handleDelete : undefined}
							onInspectReferences={handleInspectReferences}
							onPreview={handlePreview}
							onBatchDelete={
								canDeleteMedia ? () => setBatchDeleteOpen(true) : undefined
							}
							batchDeleting={batchDeleteMutation.isPending}
							pagination={pagination}
						/>
					)}
				</TabsContent>

				<TabsContent value="references" className="min-w-0">
					<MediaReferencesTab
						canDelete={canDeleteMedia}
						selectedFileId={inspectedFileId}
						onSelectFileId={setInspectedFileId}
					/>
				</TabsContent>

				{/* 编辑弹窗 */}
				<EditMediaDialog open={editOpen} onOpenChange={setEditOpen} file={editFile} />

				{/* 视频选帧设封面弹窗 */}
				<MediaCoverDialog open={coverOpen} onOpenChange={setCoverOpen} file={coverFile} />

				{/* 图片裁剪弹窗 */}
				<Modal
					open={cropOpen}
					onOpenChange={setCropOpen}
					title={cropFile ? `裁剪「${cropFile.original_name}」` : "裁剪"}
					size="md"
					footer={
						<div className="flex items-center justify-between">
							{cropFile && !cropFile.mime_type.includes("gif") ? (
								<label className="flex cursor-pointer items-center gap-2 text-sm">
									<input
										type="checkbox"
										checked={overwrite}
										onChange={(e) => setOverwrite(e.target.checked)}
										className="size-4"
									/>
									覆盖原图
								</label>
							) : (
								<span />
							)}
							<div className="flex gap-2">
								<Button
									variant="ghost"
									onClick={() => setCropOpen(false)}
									disabled={replaceMedia.isPending}
								>
									取消
								</Button>
								{cropRect && (
									<Button
										variant="ghost"
										onClick={() => setCropRect(undefined)}
										disabled={replaceMedia.isPending}
									>
										清除选区
									</Button>
								)}
								<Button
									onClick={handleCropConfirm}
									disabled={!cropRect || replaceMedia.isPending}
								>
									{replaceMedia.isPending
										? "处理中..."
										: overwrite
											? "确认覆盖"
											: "确认上传"}
								</Button>
							</div>
						</div>
					}
				>
					{cropFile ? (
						<ImageCropper
							src={cropFile.url}
							aspect={undefined}
							rect={cropRect}
							onChange={setCropRect}
						/>
					) : null}
				</Modal>

				{/* 删除确认 */}
				<ConfirmDialog
					open={deleteOpen}
					onOpenChange={setDeleteOpen}
					title="软删除素材"
					description={`确定删除「${deleteFile?.original_name ?? ""}」吗？若仍被内容引用将被拦截；删除后会标记为软删除并保留物理文件。`}
					confirmLabel="删除"
					loading={deleteMutation.isPending}
					onConfirm={confirmDelete}
				/>

				{/* 批量删除确认 */}
				<ConfirmDialog
					open={batchDeleteOpen}
					onOpenChange={setBatchDeleteOpen}
					title="批量软删除素材"
					description={`确定删除选中的 ${selectedIds.size} 个素材吗？仍被引用的素材会自动保留并返回具体原因。`}
					confirmLabel="删除"
					loading={batchDeleteMutation.isPending}
					onConfirm={handleBatchDelete}
				/>

				{/* 灯箱预览 */}
				<MediaLightbox
					open={previewIndex >= 0}
					onOpenChange={(o) => {
						if (!o) {
							setPreviewIndex(-1);
							setPreviewTrigger(null);
						}
					}}
					files={currentFiles}
					index={Math.max(0, previewIndex)}
					onIndexChange={setPreviewIndex}
					triggerElement={previewTrigger}
				/>
			</PageShell>
		</Tabs>
	);
}

/**
 * MediaTable - 素材表格视图
 *
 * 复用 admin-shared 的 DataTable，统一复选框、列宽持久化、空态等交互规范。
 */
function MediaTable({
	files,
	selectedIds,
	onSelectionChange,
	onEdit,
	onDelete,
	onInspectReferences,
	onPreview,
	onBatchDelete,
	batchDeleting,
	loading,
	pagination,
}: {
	files: MediaFile[];
	selectedIds: Set<string>;
	onSelectionChange: (ids: Set<string>) => void;
	onEdit?: (file: MediaFile) => void;
	onDelete?: (file: MediaFile) => void;
	onInspectReferences?: (file: MediaFile) => void;
	onPreview?: (file: MediaFile, trigger?: HTMLElement | null) => void;
	onBatchDelete?: () => void;
	batchDeleting?: boolean;
	loading?: boolean;
	pagination?: DataTablePagination;
}) {
	const columns: DataTableColumn<MediaFile>[] = [
		{
			key: "preview",
			header: "预览",
			width: "72px",
			cell: (file) => (
				<button
					type="button"
					aria-label={`预览 ${file.original_name}`}
					onClick={(e) => onPreview?.(file, e.currentTarget)}
					className="block size-10 overflow-hidden rounded bg-muted"
				>
					{file.mime_type.startsWith("image/") ? (
						<img
							src={file.thumbnail || file.url}
							alt=""
							className="size-full object-cover"
							// 缩略图失效时隐藏，父按钮的灰底块自然兜底
							onError={(e) => {
								e.currentTarget.style.display = "none";
							}}
						/>
					) : file.mime_type.startsWith("video/") && file.thumbnail ? (
						<img
							// 用 updated_at 破缓存，与 MediaGrid 一致
							src={`${file.thumbnail}?v=${encodeURIComponent(file.updated_at ?? file.created_at)}`}
							alt=""
							className="size-full object-cover"
							onError={(e) => {
								e.currentTarget.style.display = "none";
							}}
						/>
					) : (
						<span className="flex size-full items-center justify-center text-[10px] text-muted-foreground">
							{file.mime_type.split("/")[0]?.slice(0, 4)}
						</span>
					)}
				</button>
			),
		},
		{
			key: "original_name",
			header: "文件名",
			hideable: false,
			accessorKey: "original_name",
			ellipsis: true,
		},
		{
			key: "mime_type",
			header: "类型",
			width: "120px",
			accessorKey: "mime_type",
			ellipsis: true,
		},
		{
			key: "size",
			header: "大小",
			width: "80px",
			cell: (file) => (
				<span className="text-xs text-muted-foreground">
					{(file.size / 1024).toFixed(1)} KB
				</span>
			),
		},
		{
			key: "purpose",
			header: "用途",
			width: "96px",
			cell: (file) => (
				<span className="text-xs text-muted-foreground">
					{MEDIA_PURPOSE_LABELS[file.purpose as MediaPurpose] ?? file.purpose}
				</span>
			),
		},
		{
			key: "category",
			header: "分类",
			width: "80px",
			cell: (file) => file.category || "-",
		},
		{
			key: "ref_count",
			header: "引用状态",
			width: "108px",
			cell: (file) => {
				const count = file.ref_count ?? 0;
				if (count > 0) {
					return <Badge tone="ok">{count} 处引用</Badge>;
				}
				if (file.ref_verified_at) {
					return <Badge tone="neutral">未引用</Badge>;
				}
				return <Badge tone="off">待核对</Badge>;
			},
		},
		{
			key: "created_at",
			header: "创建时间",
			width: "120px",
			cell: (file) => (
				<span className="text-xs text-muted-foreground">
					{formatDate(file.created_at, "slash-date")}
				</span>
			),
		},
		{
			key: "actions_col",
			header: "操作",
			sticky: "right",
			width: "120px",
			align: "center",
			cell: (file) => (
				<div className="v-table__row-actions gap-1">
					{onInspectReferences ? (
						<Button
							iconOnly
							size="sm"
							variant="ghost"
							aria-label="查看引用来源"
							title="查看引用来源"
							onClick={() => onInspectReferences(file)}
						>
							<Link2 {...iconProps(14)} />
						</Button>
					) : null}
					{onEdit ? (
						<Button
							iconOnly
							size="sm"
							variant="ghost"
							aria-label="编辑"
							title="编辑"
							onClick={() => onEdit(file)}
						>
							<Pencil {...iconProps(14)} />
						</Button>
					) : null}
					{onDelete ? (
						<Button
							iconOnly
							size="sm"
							variant="ghost"
							aria-label="删除"
							title="删除"
							className="hover:bg-destructive/10 hover:text-destructive"
							onClick={() => onDelete(file)}
						>
							<Trash2 {...iconProps(14)} />
						</Button>
					) : null}
				</div>
			),
		},
	];

	return (
		<DataTable<MediaFile>
			data={files}
			columns={columns}
			keyExtractor={(file) => file.id}
			selectable
			selectedIds={selectedIds}
			onSelectionChange={onSelectionChange}
			bulkActions={
				onBatchDelete ? (
					<Button
						size="sm"
						variant="destructive"
						onClick={onBatchDelete}
						disabled={batchDeleting}
					>
						<Trash2 {...iconProps(14)} />
						删除
					</Button>
				) : null
			}
			pagination={pagination}
			loading={loading}
			storageKey="admin-media-table-columns"
			caption="素材列表"
			emptyTitle="暂无素材"
			emptyDescription="当前筛选条件下没有素材"
		/>
	);
}
