import type { Emoji } from "@entities/emoji/model/types";
import { useSessionStore } from "@shared/api/session";
import {
	Button,
	EmojiPickerPanel,
	type EmojiPickerPanelProps,
	iconProps,
	Popover,
	PopoverContent,
	PopoverTrigger,
	WaterButton,
} from "@violet/ui";
import { cn } from "cn";
import { Smile } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useEmojiCatalog } from "../hooks/use-emoji-catalog";
import { EmojiUploadAction } from "./EmojiUploadAction";
import { createEmojiPickerGroups } from "./emoji-picker-groups";

/** 从按钮那儿冒出来，收起时缩回去；中途再点会从当前大小接着走。 */
const POP = {
	initial: { opacity: 0, scale: 0.08 },
	animate: { opacity: 1, scale: 1 },
	exit: {
		opacity: 0,
		scale: 0.08,
		transition: { type: "spring", stiffness: 430, damping: 40 },
	},
	transition: {
		type: "spring",
		stiffness: 430,
		damping: 31,
		opacity: { duration: 0.12, ease: "linear" },
	},
} as const;
const FADE = { initial: false, exit: { opacity: 0, transition: { duration: 0 } } } as const;

/**
 * 评论、推文和聊天共用的表情选择入口。
 */
export interface EmojiPickerProps {
	/** 自定义触发元素；省略时使用「添加表情」图标按钮。 */
	trigger?: ReactNode;
	/** `element` 是被点的表情，宿主可以从它的位置放出飞行动画。 */
	onSelect: (emoji: Emoji, element: HTMLElement) => void;
	/**
	 * 浮层相对触发器的水平对齐方式。
	 *
	 * @default start
	 */
	align?: "start" | "center" | "end";
	/** 已回应的系统表情 ID；匹配项可以预览，但不能再次选择。 */
	selectedIds?: Set<number>;
	/**
	 * 连续插入时设为 false，选中后保留浮层且不主动夺取焦点。
	 *
	 * @default true
	 */
	closeOnSelect?: boolean;
	/** 按具体选中的表情动态决定是否关闭浮层；未提供时回退 closeOnSelect。 */
	shouldCloseOnSelect?: (emoji: Emoji) => boolean;
	/**
	 * 回应入口只接受系统表情时设为 false，不显示个人收藏与上传。
	 *
	 * @default true
	 */
	showMyEmojis?: boolean;
	/**
	 * 禁用入口并关闭已打开的选择器；重新启用不会自动展开。
	 *
	 * @default false
	 */
	disabled?: boolean;
	/** 落在浮层上；浮层挂在 body 下，页面自己的配色靠它带过去。 */
	className?: string;
}

/** 会话切换卸载个人数据和已展开的面板。 */
export function EmojiPicker(props: EmojiPickerProps) {
	const version = useSessionStore((state) => state.sessionVersion);
	return <EmojiPickerSession key={version} {...props} />;
}

function EmojiPickerSession({
	trigger,
	onSelect,
	align = "start",
	selectedIds,
	closeOnSelect = true,
	shouldCloseOnSelect,
	showMyEmojis = true,
	disabled = false,
	className,
}: EmojiPickerProps) {
	const [open, setOpen] = useState(false);
	const panelRef = useRef<HTMLDivElement>(null);
	const still = useReducedMotion();
	const [recentOrder, setRecentOrder] = useState<readonly string[] | null>(null);
	useEffect(() => {
		if (disabled) {
			setOpen(false);
			setRecentOrder(null);
		}
	}, [disabled]);
	const catalog = useEmojiCatalog({ showMyEmojis, selectedIds });
	const recentKeys = recentOrder ?? catalog.recentKeys;
	const recent = useMemo(() => {
		const emojis: Emoji[] = [];
		for (const key of recentKeys) {
			const emoji = catalog.directory.byKey.get(key);
			if (emoji) {
				emojis.push(emoji);
			}
		}
		return emojis;
	}, [catalog.directory, recentKeys]);
	const { isError: personalFailed, refetch: retryPersonal } = catalog.mineQuery;
	const groups = useMemo(
		() =>
			createEmojiPickerGroups(catalog.directory, recent, {
				selectedIds,
				uploadAction: <EmojiUploadAction />,
				personalError: personalFailed ? (
					<>
						收藏没有加载出来
						<WaterButton size="sm" variant="ghost" onClick={() => void retryPersonal()}>
							重新加载
						</WaterButton>
					</>
				) : undefined,
			}),
		[catalog.directory, recent, selectedIds, personalFailed, retryPersonal],
	);
	const query = catalog.publicQuery;
	let status: EmojiPickerPanelProps["status"] = "ready";
	if (query.isLoading) {
		status = "loading";
	} else if (query.isError) {
		status = "error";
	}

	const handleOpenChange = (nextOpen: boolean) => {
		// 同一次打开内保留格子顺序，连续点击同一位置不会换成另一张表情。
		if (nextOpen) {
			setRecentOrder(catalog.recentKeys);
		} else {
			setRecentOrder(null);
		}
		setOpen(nextOpen);
	};
	return (
		<Popover open={open && !disabled} onOpenChange={handleOpenChange}>
			<PopoverTrigger asChild disabled={disabled}>
				{trigger ?? (
					<Button
						iconOnly
						type="button"
						variant="ghost"
						size="sm"
						aria-label="添加表情"
						onMouseDown={(event) => event.preventDefault()}
					>
						<Smile {...iconProps(14)} />
					</Button>
				)}
			</PopoverTrigger>
			<AnimatePresence>
				{open && !disabled && (
					<PopoverContent
						asChild
						forceMount
						align={align}
						aria-label="表情选择器"
						// 尺寸和圆角由面板自己定，出入场用弹簧
						className={cn(
							"w-99 max-w-[calc(100vw-1.25rem)] animate-none overflow-hidden rounded-[1.375rem] border-0 p-0",
							className,
						)}
						onOpenAutoFocus={(event) => event.preventDefault()}
						onCloseAutoFocus={(event) => {
							// 收起要一小会儿，这时焦点可能已经在别处打字了
							if (!panelRef.current?.contains(document.activeElement)) {
								event.preventDefault();
							}
						}}
						onFocusOutside={(event) => {
							if (!closeOnSelect) {
								event.preventDefault();
							}
						}}
						onInteractOutside={(event) => {
							if (
								!closeOnSelect &&
								event.target instanceof Element &&
								event.target.closest('[contenteditable="true"],textarea,input')
							) {
								event.preventDefault();
							}
						}}
					>
						<motion.div
							ref={panelRef}
							style={{ transformOrigin: "var(--radix-popper-transform-origin)" }}
							{...(still ? FADE : POP)}
						>
							<EmojiPickerPanel
								groups={groups}
								status={status}
								errorMessage={
									query.error instanceof Error ? query.error.message : undefined
								}
								onRetry={() => void query.refetch()}
								onSelect={(item, element) => {
									const emoji = catalog.select(item.id);
									if (!emoji) {
										return;
									}
									onSelect(emoji, element);
									const shouldClose = shouldCloseOnSelect
										? shouldCloseOnSelect(emoji)
										: closeOnSelect;
									if (shouldClose) {
										handleOpenChange(false);
									}
								}}
							/>
						</motion.div>
					</PopoverContent>
				)}
			</AnimatePresence>
		</Popover>
	);
}
