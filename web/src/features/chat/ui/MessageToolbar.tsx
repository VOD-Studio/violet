import { formatDateTime, formatTime } from "@shared/lib/date";
import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { Ellipsis, Reply, SmilePlus } from "lucide-react";
import { type RefObject, useState } from "react";

/** 气泡旁的固定按钮，对齐气泡下沿，只淡入淡出，不跟着指针跑。 */
export interface MessageToolbarProps {
	mine: boolean;
	time: string;
	/** 发送中的消息还不能操作。 */
	disabled: boolean;
	menuOpen: boolean;
	menuButtonRef: RefObject<HTMLButtonElement | null>;
	onOpenMenu: () => void;
	onOpenReactions?: () => void;
	onReply?: () => void;
}

const BUTTON =
	"grid size-10 shrink-0 place-items-center rounded-full text-foreground transition-colors hover:bg-(--lake-bubble) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring group-data-over/toolbar:hover:bg-accent";

/**
 * @remarks 占位可以被压缩，按钮从另一侧对齐：旁边放得下就紧挨气泡，放不下就叠到气泡上方。
 * 回复与回应不进 Tab 顺序，键盘用 R、E 或菜单。
 */
export function MessageToolbar({
	mine,
	time,
	disabled,
	menuOpen,
	menuButtonRef,
	onOpenMenu,
	onOpenReactions,
	onReply,
}: MessageToolbarProps) {
	const [over, setOver] = useState(false);
	const measure = (slot: HTMLElement) => {
		const toolbar = slot.firstElementChild;
		if (toolbar instanceof HTMLElement) setOver(slot.clientWidth < toolbar.offsetWidth);
	};
	return (
		<div
			ref={(slot) => {
				const article = slot?.closest("article");
				if (!slot || !article) return;
				const update = () => measure(slot);
				article.addEventListener("pointerenter", update);
				article.addEventListener("focusin", update);
				return () => {
					article.removeEventListener("pointerenter", update);
					article.removeEventListener("focusin", update);
				};
			}}
			data-chat-message-actions
			className={cn(
				"pointer-events-none relative z-2 -mx-1 flex min-w-0 basis-46 flex-col justify-end self-stretch",
				mine ? "order-first items-start" : "items-end",
			)}
		>
			<div
				role="toolbar"
				aria-label="消息操作栏"
				data-over={over || undefined}
				className={cn(
					"group/toolbar sticky top-0 bottom-0 flex h-10 shrink-0 items-center opacity-0 transition-opacity delay-100 duration-120",
					mine && "flex-row-reverse",
					over && "-translate-y-2 rounded-full bg-(--lake-bubble) shadow-soft",
					!disabled &&
						!menuOpen &&
						"pointer-fine:group-hover/message:pointer-events-auto pointer-fine:group-hover/message:opacity-100 pointer-fine:group-hover/message:delay-0 has-focus-visible:pointer-events-auto has-focus-visible:opacity-100 has-focus-visible:delay-0",
				)}
				style={
					over
						? { position: "absolute", bottom: "100%", top: "auto", translate: "0 24px" }
						: undefined
				}
			>
				{!disabled && (
					<>
						{onReply && (
							<button
								type="button"
								aria-label="回复消息"
								className={BUTTON}
								onClick={onReply}
								tabIndex={-1}
							>
								<Reply {...iconProps(20)} />
							</button>
						)}
						{onOpenReactions && (
							<button
								type="button"
								aria-label="添加回应"
								className={BUTTON}
								onClick={onOpenReactions}
								tabIndex={-1}
							>
								<SmilePlus {...iconProps(20)} />
							</button>
						)}
						<button
							ref={menuButtonRef}
							type="button"
							aria-expanded={menuOpen}
							aria-haspopup="menu"
							aria-label="消息操作"
							className={BUTTON}
							onClick={onOpenMenu}
						>
							<Ellipsis {...iconProps(20)} />
						</button>
						<time
							className="px-2 text-xs leading-4 tabular-nums text-muted-foreground"
							dateTime={time}
							title={formatDateTime(time, "long-minute")}
						>
							{formatTime(time)}
						</time>
					</>
				)}
			</div>
		</div>
	);
}
