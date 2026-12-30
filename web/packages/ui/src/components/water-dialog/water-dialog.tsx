import { cn } from "cn";
import { XIcon } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { type ReactNode, useCallback, useRef } from "react";
import {
	isInsideFloating,
	type Opener,
	OpenerCapture,
	restoreFocus,
	useStackedScrim,
	useTrackClicks,
} from "../../lib/modal-opener";
import { WaterButton } from "../water-button";

export interface WaterDialogProps {
	open: boolean;
	/** 按 Esc、点遮罩和点关闭按钮都会请求关闭。 */
	onOpenChange: (open: boolean) => void;
	/** 写这一步要做的事。 */
	title: ReactNode;
	description?: ReactNode;
	children?: ReactNode;
	/** 底部的按钮，主要的放最后；提交按钮用 `form` 关联内容里的表单。 */
	footer?: ReactNode;
	/** sm 宽 400，md 宽 520，窄屏都留 12 的边。默认 sm。 */
	size?: "sm" | "md";
	/** 外框的类名。弹窗挂到 body，用了局部配色的页面把配色类名传进来。 */
	className?: string;
}

/** 有可填的字段时焦点落在弹窗本身，手机不会立刻弹出键盘；没有时落到最后一个底部按钮。 */
function initialFocus(content: HTMLElement): HTMLElement | null {
	if (content.querySelector("input, textarea, select, [contenteditable='true']")) return content;
	const actions = content.querySelectorAll<HTMLElement>(
		".v-water-dialog__footer button:not(:disabled)",
	);
	return actions.item(actions.length - 1);
}

/** 新外观的弹窗：标题和底部固定，中间滚动；关闭后焦点回到打开它的按钮。 */
export function WaterDialog({
	open,
	onOpenChange,
	title,
	description,
	children,
	footer,
	size = "sm",
	className,
}: WaterDialogProps) {
	useTrackClicks();
	const stacked = useStackedScrim(open);
	const opener = useRef<Opener>({ clicked: null, focus: null });
	const contentRef = useRef<HTMLDivElement>(null);
	const capture = useCallback((next: Opener) => {
		opener.current = next;
	}, []);
	const keepFloating = (event: { target: EventTarget | null; preventDefault: () => void }) => {
		if (isInsideFloating(event.target)) event.preventDefault();
	};
	return (
		<DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
			{open && <OpenerCapture onCapture={capture} />}
			<DialogPrimitive.Portal>
				<DialogPrimitive.Overlay
					data-stacked={stacked || undefined}
					className="v-scrim v-water-dialog-overlay"
				/>
				<DialogPrimitive.Content
					data-slot="water-dialog"
					ref={contentRef}
					className={cn("v-water-dialog", `v-water-dialog--${size}`, className)}
					{...(description ? {} : { "aria-describedby": undefined })}
					onOpenAutoFocus={(event) => {
						const target = contentRef.current && initialFocus(contentRef.current);
						if (!target) return;
						event.preventDefault();
						target.focus({ preventScroll: true });
					}}
					onCloseAutoFocus={(event) => {
						event.preventDefault();
						restoreFocus(opener.current.focus);
					}}
					onPointerDownOutside={keepFloating}
					onInteractOutside={keepFloating}
				>
					<header className="v-water-dialog__header">
						<DialogPrimitive.Title className="v-water-dialog__title">
							{title}
						</DialogPrimitive.Title>
						<DialogPrimitive.Close asChild>
							<WaterButton iconOnly variant="ghost" aria-label="关闭">
								<XIcon aria-hidden="true" />
							</WaterButton>
						</DialogPrimitive.Close>
					</header>
					<div className="v-water-dialog__body">
						{description && (
							<DialogPrimitive.Description className="v-water-dialog__description">
								{description}
							</DialogPrimitive.Description>
						)}
						{children}
					</div>
					{footer && <div className="v-water-dialog__footer">{footer}</div>}
				</DialogPrimitive.Content>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	);
}
