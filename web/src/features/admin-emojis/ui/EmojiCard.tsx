import type { Emoji } from "@entities/emoji/model/types";
import { Button, iconProps, Skeleton } from "@violet/ui";
import { cn } from "cn";
import { Check, SquarePen, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";

export type EmojiCardDensity = "small" | "large" | "text";

interface EmojiCardProps {
	emoji: Emoji;
	density?: EmojiCardDensity;
	isSelectMode: boolean;
	isSelected: boolean;
	onToggleSelect: () => void;
	/** 无权限时不传，卡片只展示 */
	onEdit?: () => void;
	onDelete?: () => void;
}

/** B站门槛类型：会员专属 / 购买所得，读者能看到但未满足条件时不能发送 */
const LOCK_LABELS: Record<number, string> = { 2: "会员专属", 3: "购买所得" };

const STAGE_CLASS: Record<EmojiCardDensity, string> = {
	small: "h-12",
	large: "h-20",
	text: "h-12 px-2",
};

const IMAGE_CLASS: Record<EmojiCardDensity, string> = {
	small: "size-10 object-contain",
	large: "size-16 object-contain",
	text: "size-10 object-contain",
};

/**
 * EmojiCard - 单个表情资产卡片
 *
 * 按档位以自然比例居中展示图像，不再把小表情拉伸成整格巨图；
 * 悬停仅柔化底色、不变边框色，悬停或键盘聚焦时露出编辑与删除操作。
 */
export function EmojiCard({
	emoji,
	density = "small",
	isSelectMode,
	isSelected,
	onToggleSelect,
	onEdit,
	onDelete,
}: EmojiCardProps) {
	const [hovered, setHovered] = useState(false);
	const lock = LOCK_LABELS[emoji.meta?.type ?? 0];
	const imageSrc = hovered && emoji.gif_url ? emoji.gif_url : emoji.url;

	const baseClass = cn(
		"group relative flex flex-col items-center rounded-xl p-2 transition-colors",
		isSelected ? "bg-primary/10 ring-2 ring-primary" : "bg-muted/35 hover:bg-muted/70",
		isSelectMode && "cursor-pointer",
	);

	const body: ReactNode = (
		<>
			{isSelectMode && (
				<div className="absolute left-1.5 top-1.5 z-10">
					<div
						className={cn(
							"flex size-4.5 items-center justify-center rounded-md border transition-colors",
							isSelected
								? "border-primary bg-primary text-primary-foreground"
								: "border-muted-foreground/35 bg-card",
						)}
					>
						{isSelected && <Check {...iconProps(12)} />}
					</div>
				</div>
			)}

			<div className={cn("flex w-full items-center justify-center", STAGE_CLASS[density])}>
				{imageSrc ? (
					<img
						src={imageSrc}
						alt={emoji.name}
						loading="lazy"
						draggable={false}
						className={IMAGE_CLASS[density]}
					/>
				) : (
					<span
						className="max-w-full truncate text-sm font-medium text-foreground"
						title={emoji.name}
					>
						{emoji.text_content ?? emoji.name}
					</span>
				)}
			</div>

			<span
				title={emoji.name}
				className="mt-1.5 block w-full truncate text-center font-mono text-[11px] leading-4 text-muted-foreground"
			>
				{emoji.name}
			</span>

			{lock ? (
				<span
					className="absolute left-1.5 top-1.5 rounded bg-card/90 px-1 py-px text-[10px] leading-tight text-muted-foreground shadow-soft"
					title={`${lock}：未满足条件的读者能看到但不能发送`}
				>
					{lock}
				</span>
			) : null}

			{!isSelectMode && (onEdit || onDelete) && (
				<div className="pointer-events-none absolute right-1 top-1 flex gap-0.5 opacity-0 transition-opacity group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
					{onEdit ? (
						<Button
							iconOnly
							variant="ghost"
							size="sm"
							className="size-6 rounded-md bg-card/95 shadow-soft"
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
							className="size-6 rounded-md bg-card/95 text-destructive shadow-soft hover:text-destructive"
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
				className={cn(
					baseClass,
					"w-full appearance-none text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
				)}
				onClick={onToggleSelect}
			>
				{body}
			</button>
		);
	}

	return (
		<div
			className={baseClass}
			onMouseEnter={() => {
				if (emoji.gif_url) setHovered(true);
			}}
			onMouseLeave={() => {
				if (hovered) setHovered(false);
			}}
		>
			{body}
		</div>
	);
}

/**
 * EmojiCardSkeleton - 读取中的占位卡
 *
 * 与 EmojiCard 保持一致的舞台高度与短码行高，读完替换时网格不跳动。
 */
export function EmojiCardSkeleton({ density = "small" }: { density?: EmojiCardDensity }) {
	return (
		<div className="flex flex-col items-center rounded-xl bg-muted/30 p-2" aria-hidden="true">
			<div className={cn("flex w-full items-center justify-center", STAGE_CLASS[density])}>
				<Skeleton
					className={cn(
						"rounded-lg",
						density === "large"
							? "size-16"
							: density === "text"
								? "h-6 w-16"
								: "size-10",
					)}
				/>
			</div>
			<span className="mt-1.5 block w-full text-center font-mono text-[11px] leading-4">
				<Skeleton className="mx-auto inline-block h-[1em] w-2/3 align-middle" />
			</span>
		</div>
	);
}
