import { Button, iconProps } from "@violet/ui";
import { cn } from "cn";
import {
	ChevronLeft,
	ChevronRight,
	FlipHorizontal,
	FlipVertical,
	List,
	RotateCcw,
	RotateCw,
	X,
	ZoomIn,
	ZoomOut,
} from "lucide-react";
import { MIN_SCALE } from "../hooks/useImagePreviewControls";
import type { ImagePreviewAction } from "../types/image-preview-types";

/** 图片查看器工具栏与循环导航的操作契约。 */
export interface ImagePreviewControlsProps {
	/** 实际倍率，1 表示适配视口后的尺寸。 */
	scale: number;
	/** 能放大到的倍率。 */
	maxScale: number;
	/** 从 0 开始。 */
	currentIndex: number;
	totalImages: number;
	/** 是否显示缩略图列表。 */
	listVisible: boolean;
	/** 显示在列表和关闭按钮前面。 */
	action?: ImagePreviewAction;
	onClose: () => void;
	onZoomIn: () => void;
	onZoomOut: () => void;
	onPrevious: () => void;
	onNext: () => void;
	onRotateLeft?: () => void;
	onRotateRight?: () => void;
	onFlipX?: () => void;
	onFlipY?: () => void;
	/** 切换缩略图列表显示状态。 */
	onToggleList: () => void;
	/** 重置（缩放/旋转/翻转恢复初始）回调 */
	onReset: () => void;
}

/** 手机上按 44px 触控尺寸排布，窄屏时等比收窄。 */
const TOOL = "size-11 min-w-0 shrink text-foreground hover:bg-muted active:scale-100 sm:size-9";
/** 手机上工具可能压在图片上，用底色保证看得清；宽屏周围是留白，不需要。 */
const PILL =
	"rounded-full bg-sheet-translucent shadow-soft backdrop-blur-md sm:rounded-none sm:bg-transparent sm:shadow-none sm:backdrop-blur-none";
const DIVIDER = "mx-1 hidden h-6 w-px bg-border sm:block";

/** 提供图片变换、关闭与循环导航操作。 */
export function ImagePreviewControls({
	scale,
	maxScale,
	currentIndex,
	totalImages,
	listVisible,
	action,
	onClose,
	onZoomIn,
	onZoomOut,
	onPrevious,
	onNext,
	onRotateLeft,
	onRotateRight,
	onFlipX,
	onFlipY,
	onToggleList,
	onReset,
}: ImagePreviewControlsProps) {
	const handleClick = (callback: () => void) => (e: React.MouseEvent) => {
		e.stopPropagation();
		callback();
	};

	// disabled 按钮会穿透点击，由无交互语义的外层统一阻止关闭预览。

	return (
		<>
			{/* 缩放、旋转、翻转：手机上在底部拇指够得到的位置，宽屏在左上角 */}
			<div
				role="presentation"
				onClick={(e) => e.stopPropagation()}
				className="absolute inset-x-2 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 flex justify-center sm:inset-x-auto sm:top-4 sm:bottom-auto sm:left-4"
			>
				<div
					className={cn(
						PILL,
						"flex min-w-0 items-center p-1 text-foreground sm:gap-2 sm:p-0",
					)}
				>
					{/* 缩放 */}
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						onClick={handleClick(onZoomOut)}
						aria-label="缩小"
						disabled={scale <= MIN_SCALE}
						className={TOOL}
					>
						<ZoomOut {...iconProps(20)} />
					</Button>
					<Button
						variant="ghost"
						size="sm"
						onClick={handleClick(onReset)}
						title="回到原来大小（0，也可双击图片）"
						className="h-11 w-14 shrink-0 px-0 text-sm text-foreground tabular-nums hover:bg-muted active:scale-100 sm:h-9"
					>
						<span className="sr-only">重置，当前 </span>
						<span>{Math.round(scale * 100)}%</span>
					</Button>
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						onClick={handleClick(onZoomIn)}
						aria-label="放大"
						disabled={scale >= maxScale}
						className={TOOL}
					>
						<ZoomIn {...iconProps(20)} />
					</Button>

					{/* 分隔线 */}
					<div className={DIVIDER} />

					{/* 旋转 */}
					{onRotateLeft ? (
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							onClick={handleClick(onRotateLeft)}
							className={cn(TOOL, "hidden sm:inline-flex")}
							aria-label="左旋转"
							title="左旋转"
						>
							<RotateCcw {...iconProps(20)} />
						</Button>
					) : null}
					{onRotateRight ? (
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							onClick={handleClick(onRotateRight)}
							className={TOOL}
							aria-label="右旋转"
							title="右旋转（r）"
						>
							<RotateCw {...iconProps(20)} />
						</Button>
					) : null}

					{/* 翻转 */}
					{onFlipX ? (
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							onClick={handleClick(onFlipX)}
							className={TOOL}
							aria-label="左右镜像"
							title="左右镜像（h）"
						>
							<FlipHorizontal {...iconProps(20)} />
						</Button>
					) : null}
					{onFlipY ? (
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							onClick={handleClick(onFlipY)}
							className={cn(TOOL, "hidden sm:inline-flex")}
							aria-label="上下镜像"
							title="上下镜像"
						>
							<FlipVertical {...iconProps(20)} />
						</Button>
					) : null}
				</div>
			</div>

			{/* 图片计数、列表、关闭 */}
			<div
				role="presentation"
				onClick={(e) => e.stopPropagation()}
				className="absolute inset-x-0 top-0 z-50 flex items-center gap-1 p-2 text-foreground sm:left-auto sm:gap-2 sm:p-4"
			>
				{totalImages > 1 ? (
					<span className={cn(PILL, "px-3 py-1.5 text-sm tabular-nums sm:p-0")}>
						{currentIndex + 1} / {totalImages}
					</span>
				) : null}
				<div className={cn(PILL, "ml-auto flex items-center sm:gap-2")}>
					{action ? (
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							onClick={handleClick(() => action.onSelect(currentIndex))}
							aria-label={action.label}
							className={TOOL}
						>
							<action.icon {...iconProps(20)} />
						</Button>
					) : null}
					{totalImages > 1 ? (
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							onClick={handleClick(onToggleList)}
							aria-label={listVisible ? "收起图片列表" : "显示图片列表"}
							aria-expanded={listVisible}
							aria-controls="image-preview-list"
							className={cn(TOOL, listVisible && "bg-muted")}
						>
							<List {...iconProps(20)} />
						</Button>
					) : null}
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						onClick={handleClick(onClose)}
						aria-label="关闭"
						className={TOOL}
					>
						<X {...iconProps(20)} />
					</Button>
				</div>
			</div>

			{/* 左右切换按钮：移动端隐藏，使用滑动手势/缩略图切换；桌面端显示 */}
			{totalImages > 1 ? (
				<>
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						onClick={handleClick(onPrevious)}
						aria-label="上一张"
						className="absolute top-1/2 left-2 z-50 hidden size-10 -translate-y-1/2 rounded-full border border-border bg-card text-foreground shadow-soft hover:bg-muted active:translate-y-[-50%]! sm:left-4 sm:flex sm:size-12"
					>
						<ChevronLeft className="size-6" />
					</Button>
					<Button
						iconOnly
						variant="ghost"
						size="sm"
						onClick={handleClick(onNext)}
						aria-label="下一张"
						className="absolute top-1/2 right-2 z-50 hidden size-10 -translate-y-1/2 rounded-full border border-border bg-card text-foreground shadow-soft hover:bg-muted active:translate-y-[-50%]! sm:right-4 sm:flex sm:size-12"
					>
						<ChevronRight className="size-6" />
					</Button>
				</>
			) : null}
		</>
	);
}
