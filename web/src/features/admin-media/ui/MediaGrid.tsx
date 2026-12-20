import type { MediaFile } from "@entities/media/model/types";
import { imageUrl } from "@shared/lib/image-url";
import { Button, iconProps } from "@violet/ui";
import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import { Crop, FileText, Film, Link2, Music, Pencil, Trash2 } from "lucide-react";

interface MediaGridProps {
	files: MediaFile[];
	/**
	 * 预览回调，附带触发元素用于图片预览的展开动画
	 * （点击的缩略图 DOM 节点）
	 */
	onPreview?: (file: MediaFile, trigger?: HTMLElement | null) => void;
	onEdit?: (file: MediaFile) => void;
	onDelete?: (file: MediaFile) => void;
	/** 查看该素材的持有来源详情 */
	onInspectReferences?: (file: MediaFile) => void;
	/** 选帧设封面（仅视频卡片显示此按钮） */
	onPickCover?: (file: MediaFile) => void;
	/** 裁剪（仅图片卡片显示此按钮） */
	onCrop?: (file: MediaFile) => void;
	/** 已选中的素材；与 onToggleSelect 同时传入时卡片可选，用于批量处理 */
	selectedIds?: Set<string>;
	onToggleSelect?: (file: MediaFile) => void;
}

/**
 * MediaGrid - 素材网格视图
 *
 * 响应式网格，每个卡片展示缩略图 + 文件名 + 大小与可取到的尺寸 + 悬停操作；可选时左上角勾选，
 * 有选中项后所有卡片都露出勾选框，便于继续批量处理（触屏常显）。
 * 图片用缩略图（imageUrl 带 thumb 参数），非图片显示对应图标。
 * 视频卡片有缩略图时显示缩略图，并额外提供「选帧设封面」按钮。
 */
export function MediaGrid({
	files,
	onPreview,
	onEdit,
	onDelete,
	onInspectReferences,
	onPickCover,
	onCrop,
	selectedIds,
	onToggleSelect,
}: MediaGridProps) {
	const selecting = (selectedIds?.size ?? 0) > 0;
	return (
		<div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
			{files.map((file) => (
				<MediaCard
					key={file.id}
					file={file}
					onPreview={onPreview}
					onEdit={onEdit}
					onDelete={onDelete}
					onInspectReferences={onInspectReferences}
					onPickCover={onPickCover}
					onCrop={onCrop}
					selected={selectedIds?.has(file.id) ?? false}
					selecting={selecting}
					onToggleSelect={onToggleSelect}
				/>
			))}
		</div>
	);
}

function MediaCard({
	file,
	onPreview,
	onEdit,
	onDelete,
	onInspectReferences,
	onPickCover,
	onCrop,
	selected = false,
	selecting = false,
	onToggleSelect,
}: {
	file: MediaFile;
	selected?: boolean;
	selecting?: boolean;
	onToggleSelect?: (file: MediaFile) => void;
	onPreview?: (file: MediaFile, trigger?: HTMLElement | null) => void;
	onEdit?: (file: MediaFile) => void;
	onDelete?: (file: MediaFile) => void;
	onInspectReferences?: (file: MediaFile) => void;
	onPickCover?: (file: MediaFile) => void;
	onCrop?: (file: MediaFile) => void;
}) {
	const isImage = file.mime_type.startsWith("image/");
	const isVideo = file.mime_type.startsWith("video/");
	const isAudio = file.mime_type.startsWith("audio/");
	// 视频/图片有缩略图时优先显示缩略图
	const hasThumbnail = !!file.thumbnail;

	return (
		<div
			className={cn(
				"group relative overflow-hidden rounded-lg border bg-card transition-shadow hover:shadow-md",
				selected && "border-selected-foreground",
			)}
		>
			{onToggleSelect ? (
				<label
					className={cn(
						"absolute top-1 left-1 z-10 flex size-7 cursor-pointer items-center justify-center rounded-md bg-background/90 shadow-sm transition-opacity",
						selected || selecting
							? "opacity-100"
							: "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100",
					)}
				>
					<input
						type="checkbox"
						className="size-4"
						checked={selected}
						onChange={() => onToggleSelect(file)}
						aria-label={`选择 ${file.original_name}`}
					/>
				</label>
			) : null}
			{/* 缩略图区 */}
			<button
				type="button"
				aria-label={`预览 ${file.original_name}`}
				onClick={(e) => onPreview?.(file, e.currentTarget)}
				className="flex aspect-square w-full items-center justify-center overflow-hidden bg-muted"
			>
				{isImage ? (
					<img
						src={imageUrl(file.url, { thumb: "300x300", format: "webp" })}
						alt={file.alt_text || file.original_name}
						loading="lazy"
						className="h-full w-full object-cover transition-transform group-hover:scale-105"
					/>
				) : isVideo && hasThumbnail ? (
					<img
						// 用 updated_at 作版本号破缓存：更新封面后时间戳变化，URL 随之变化触发重载
						src={`${file.thumbnail}?v=${encodeURIComponent(file.updated_at ?? file.created_at)}`}
						alt={file.alt_text || file.original_name}
						loading="lazy"
						className="h-full w-full object-cover transition-transform group-hover:scale-105"
					/>
				) : (
					<FileIcon mime={file.mime_type} className="size-6 text-muted-foreground" />
				)}
			</button>

			{/* 信息区 */}
			<div className="space-y-1 p-2">
				<p className="truncate text-xs font-medium" title={file.original_name}>
					{file.original_name}
				</p>
				<div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
					<span className="truncate">
						{formatSize(file.size)}
						{(isImage || isVideo) && file.width && file.height
							? ` · ${file.width}×${file.height}`
							: ""}
					</span>
					<span>
						{(file.ref_count ?? 0) > 0
							? `${file.ref_count} 处引用`
							: getFileKind(isImage, isVideo, isAudio)}
					</span>
				</div>
			</div>

			{/* 悬停与聚焦操作 */}
			<div className="absolute top-1 right-1 flex gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
				{onInspectReferences ? (
					<Button
						iconOnly
						size="sm"
						variant="secondary"
						className="size-7 shadow-sm"
						onClick={() => onInspectReferences(file)}
						aria-label="查看引用来源"
						title="查看引用来源"
					>
						<Link2 {...iconProps(12)} />
					</Button>
				) : null}
				{isVideo && onPickCover ? (
					<Button
						iconOnly
						size="sm"
						variant="secondary"
						className="size-7 shadow-sm"
						onClick={() => onPickCover(file)}
						aria-label="选帧设封面"
						title="选帧设封面"
					>
						<Film {...iconProps(12)} />
					</Button>
				) : null}
				{isImage && onCrop ? (
					<Button
						iconOnly
						size="sm"
						variant="secondary"
						className="size-7 shadow-sm"
						onClick={() => onCrop(file)}
						aria-label="裁剪"
						title="裁剪"
					>
						<Crop {...iconProps(12)} />
					</Button>
				) : null}
				{onEdit ? (
					<Button
						iconOnly
						size="sm"
						variant="secondary"
						className="size-7 shadow-sm"
						onClick={() => onEdit(file)}
						aria-label="编辑"
						title="编辑"
					>
						<Pencil {...iconProps(12)} />
					</Button>
				) : null}
				{onDelete ? (
					<Button
						iconOnly
						size="sm"
						variant="secondary"
						className="size-7 shadow-sm hover:bg-destructive hover:text-destructive-foreground"
						onClick={() => onDelete(file)}
						aria-label="删除"
						title="删除"
					>
						<Trash2 {...iconProps(12)} />
					</Button>
				) : null}
			</div>
		</div>
	);
}

/**
 * FileIcon - 根据文件类型显示图标
 */
function FileIcon({ mime, className }: { mime: string; className?: string }) {
	const Icon: LucideIcon = mime.startsWith("video/")
		? Film
		: mime.startsWith("audio/")
			? Music
			: FileText;
	return <Icon className={className} />;
}

function formatSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileKind(isImage: boolean, isVideo: boolean, isAudio: boolean): string {
	if (isImage) return "图片";
	if (isVideo) return "视频";
	if (isAudio) return "音频";
	return "文件";
}
