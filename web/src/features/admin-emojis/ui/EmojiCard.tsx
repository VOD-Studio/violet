import type { Emoji } from "@entities/emoji/model/types";
import { Button, iconProps, Skeleton } from "@violet/ui";

import { Check, SquarePen, Trash2 } from "lucide-react";
import type { ReactNode } from "react";

interface EmojiCardProps {
	emoji: Emoji;
	isSelectMode: boolean;
	isSelected: boolean;
	onToggleSelect: () => void;
	/** 无权限时不传，卡片只展示 */
	onEdit?: () => void;
	onDelete?: () => void;
}

/** B站门槛类型：会员专属 / 购买所得，读者能看到但未满足条件时不能发送 */
const LOCK_LABELS: Record<number, string> = { 2: "会员专属", 3: "购买所得" };

/**
 * EmojiCard - 单个表情卡片
 *
 * 图片表情用 img 渲染，纯文字用文字块兜底。
 * 批量模式用 button 容器，点击或键盘激活切换选中；普通模式为静态展示，hover 显示编辑与删除。
 * 图像下方常驻短码，B站会员专属/购买所得的表情另标门槛。
 */
export function EmojiCard({
	emoji,
	isSelectMode,
	isSelected,
	onToggleSelect,
	onEdit,
	onDelete,
}: EmojiCardProps) {
	const baseClass = `group relative rounded-lg border-2 p-1 transition-all duration-200 ${
		isSelected
			? "border-selected-foreground"
			: "border-transparent hover:border-selected-foreground hover:shadow-sm"
	} ${isSelectMode ? "cursor-pointer" : ""}`;

	const lock = LOCK_LABELS[emoji.meta?.type ?? 0];
	const body: ReactNode = (
		<>
			{isSelectMode && (
				<div className="absolute left-1 top-1 z-10">
					<div
						className={`flex size-5 items-center justify-center rounded border-2 transition-colors ${
							isSelected
								? "border-primary bg-primary"
								: "border-muted-foreground/30 bg-background/80"
						}`}
					>
						{isSelected && <Check {...iconProps(12, "text-primary-foreground")} />}
					</div>
				</div>
			)}

			{emoji.url ? (
				<img
					src={emoji.url}
					alt={emoji.name}
					className="aspect-square w-full rounded object-cover"
				/>
			) : (
				<div
					className="flex aspect-square w-full items-center justify-center rounded bg-muted text-xl"
					title={emoji.name}
				>
					{emoji.text_content ?? emoji.name}
				</div>
			)}

			<span className="mt-1 block truncate text-center font-mono text-[11px] text-muted-foreground">
				{emoji.name}
			</span>
			{lock ? (
				<span
					className="absolute left-1 top-1 rounded bg-background/90 px-1 text-[10px] text-muted-foreground"
					title={`${lock}：未满足条件的读者能看到但不能发送`}
				>
					{lock}
				</span>
			) : null}

			{!isSelectMode && (onEdit || onDelete) && (
				<div className="absolute right-1 top-1 hidden gap-1 transition-opacity group-hover:flex">
					{onEdit ? (
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							className="bg-background/90 backdrop-blur-sm"
							onClick={(e) => {
								e.stopPropagation();
								onEdit();
							}}
							aria-label={`编辑表情 ${emoji.name}`}
						>
							<SquarePen {...iconProps(12)} />
						</Button>
					) : null}
					{onDelete ? (
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							className="bg-background/90 text-destructive backdrop-blur-sm hover:text-destructive"
							onClick={(e) => {
								e.stopPropagation();
								onDelete();
							}}
							aria-label={`删除表情 ${emoji.name}`}
						>
							<Trash2 {...iconProps(12)} />
						</Button>
					) : null}
				</div>
			)}
		</>
	);

	if (isSelectMode) {
		return (
			<button
				type="button"
				className={`${baseClass} w-full appearance-none bg-transparent text-left`}
				onClick={onToggleSelect}
			>
				{body}
			</button>
		);
	}

	return <div className={baseClass}>{body}</div>;
}

/**
 * EmojiCardSkeleton - 读取中的占位卡
 *
 * 与 EmojiCard 同一套边框、内边距、方块与短码行，读完替换时每格高度不变。
 */
export function EmojiCardSkeleton() {
	return (
		<div className="rounded-lg border-2 border-transparent p-1" aria-hidden="true">
			<Skeleton className="aspect-square w-full rounded" />
			<span className="mt-1 block text-center font-mono text-[11px]">
				<Skeleton className="mx-auto inline-block h-[1em] w-2/3 align-middle" />
			</span>
		</div>
	);
}
