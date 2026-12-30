import { useReactionChoices } from "@features/emojis/ui/EmojiReactions";
import { formatDateTime } from "@shared/lib/date";
import { iconProps } from "@violet/ui";
import { cn } from "cn";
import {
	CheckCheck,
	Copy,
	Ellipsis,
	type LucideIcon,
	Pencil,
	Reply,
	SmilePlus,
	Trash2,
} from "lucide-react";
import { motion, useIsPresent, useReducedMotion } from "motion/react";
import {
	type KeyboardEvent,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useAddChatMessageReaction, useRemoveChatMessageReaction } from "../api/queries";
import { useChatMotion } from "../hooks/use-chat-motion";
import {
	type MenuRect,
	type MessageMenuPosition,
	placeMessageMenu,
} from "../lib/message-menu-position";
import type { ChatMessage } from "../model/types";
import { MessageReadLabel } from "./MessageReaders";

const QUICK_REACTIONS = 7;
const HOLE_RADIUS = 18;

/** 消息菜单的可用操作；省略的操作不显示。 */
export interface MessageMenuProps {
	message: ChatMessage;
	articleRef: RefObject<HTMLElement | null>;
	currentUserID: string;
	mine: boolean;
	/** 打开后先停在回应上。 */
	focusReactions: boolean;
	canReact: boolean;
	/** 自己发出去的消息说明读没读：私聊写已读未读，群聊写人数。 */
	readStatus?: "direct" | "group";
	onShowReaders?: () => void;
	onReply?: () => void;
	onEdit?: () => void;
	onDelete?: () => void;
	/** `restoreFocus` 为真时把焦点还给打开菜单的地方。 */
	onClose: (restoreFocus: boolean) => void;
}

interface Layout extends MessageMenuPosition {
	message: MenuRect;
	area: { width: number; height: number };
}

/** 消息在聊天区域里露出来的部分。 */
function visibleRect(article: HTMLElement, area: DOMRect): MenuRect {
	const body = article.querySelector("[data-chat-message-body]") ?? article;
	const box = body.getBoundingClientRect();
	const view =
		article.closest('[data-testid="chat-message-list"]')?.getBoundingClientRect() ?? area;
	const top = Math.max(box.top, view.top);
	const bottom = Math.max(top, Math.min(box.bottom, view.bottom));
	return { x: box.left - area.left, y: top - area.top, width: box.width, height: bottom - top };
}

/** 除消息以外的地方都暗下去，消息本身既不移动也不复制。 */
function dimClipPath({ message, area }: Layout): string {
	const { x, y, width, height } = message;
	const r = Math.min(HOLE_RADIUS, width / 2, height / 2);
	const hole = `M${x + r} ${y}h${width - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${height - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - width}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - height}a${r} ${r} 0 0 1 ${r} ${-r}z`;
	return `path(evenodd, "M0 0H${area.width}V${area.height}H0Z${hole}")`;
}

function MenuItem({
	icon: Icon,
	children,
	danger = false,
	onSelect,
}: {
	icon: LucideIcon;
	children: React.ReactNode;
	danger?: boolean;
	onSelect: () => void;
}) {
	return (
		<button
			type="button"
			role="menuitem"
			tabIndex={-1}
			data-danger={danger ? "" : undefined}
			className="v-water-menu__item"
			onClick={onSelect}
		>
			<Icon />
			{children}
		</button>
	);
}

/** 消息菜单：消息留在原地，回应托盘和菜单在它四周找空位。 */
export function MessageMenu({
	message,
	articleRef,
	currentUserID,
	mine,
	focusReactions,
	canReact,
	readStatus,
	onShowReaders,
	onReply,
	onEdit,
	onDelete,
	onClose,
}: MessageMenuProps) {
	const add = useAddChatMessageReaction(message.conversation_id, message.id);
	const remove = useRemoveChatMessageReaction(message.conversation_id, message.id);
	const choices = useReactionChoices({
		reactions: message.reactions ?? [],
		isLoggedIn: Boolean(currentUserID),
		onAdd: (emojiID) => add.mutate(emojiID),
		onRemove: (emojiID) => remove.mutate(emojiID),
		allowSelected: true,
	});
	const chatMotion = useChatMotion();
	/** 新加的回应从点的地方飞到消息上；再点一次是取消，不用飞。 */
	const flyReaction = (id: string, element: HTMLElement) => {
		const had = message.reactions?.some(
			(reaction) => reaction.self && `system:${reaction.emoji_id}` === id,
		);
		if (!had && articleRef.current) chatMotion?.react(articleRef.current, id, element);
	};
	const [host] = useState(
		() => articleRef.current?.closest<HTMLElement>(".chat-lake") ?? document.body,
	);
	const layerRef = useRef<HTMLDivElement>(null);
	const menuRef = useRef<HTMLDivElement>(null);
	const trayRef = useRef<HTMLDivElement>(null);
	const [picking, setPicking] = useState(false);
	const [layout, setLayout] = useState<Layout | null>(null);
	const reducedMotion = useReducedMotion();
	const present = useIsPresent();

	const update = useCallback(() => {
		const article = articleRef.current;
		const layer = layerRef.current;
		const menu = menuRef.current;
		if (!article || !layer || !menu) return;
		const area = layer.getBoundingClientRect();
		const rect = visibleRect(article, area);
		const size = (element: HTMLElement) => ({
			width: element.offsetWidth,
			height: element.offsetHeight,
		});
		setLayout({
			message: rect,
			area: { width: area.width, height: area.height },
			...placeMessageMenu({
				message: rect,
				area,
				menu: size(menu),
				tray: trayRef.current && size(trayRef.current),
				mine,
			}),
		});
	}, [articleRef, mine]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 换成完整表情面板后量的是另一个元素
	useLayoutEffect(() => {
		update();
		const menu = menuRef.current;
		const list = articleRef.current?.closest('[data-testid="chat-message-list"]');
		// 新消息会把列表往上推，窗口也可能变；菜单跟着消息走
		list?.addEventListener("scroll", update, { passive: true });
		if (typeof ResizeObserver === "undefined" || !menu) {
			return () => list?.removeEventListener("scroll", update);
		}
		const observer = new ResizeObserver(update);
		for (const element of [layerRef.current, trayRef.current, menu]) {
			if (element) observer.observe(element);
		}
		return () => {
			list?.removeEventListener("scroll", update);
			observer.disconnect();
		};
	}, [update, articleRef, picking]);

	// 量好位置之前是隐藏的，隐藏元素接不住焦点
	const placed = layout !== null;
	useLayoutEffect(() => {
		if (!placed) return;
		const target =
			(picking && menuRef.current) ||
			(focusReactions && trayRef.current?.querySelector("button")) ||
			menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]') ||
			menuRef.current;
		target?.focus({ preventScroll: true });
	}, [placed, focusReactions, picking]);

	const closeRef = useRef(onClose);
	closeRef.current = onClose;
	useEffect(() => {
		// 这一层只盖住聊天区，点站点导航时也要收起
		const closeFromOutside = (event: PointerEvent) => {
			if (event.target instanceof Node && !layerRef.current?.contains(event.target)) {
				closeRef.current(false);
			}
		};
		document.addEventListener("pointerdown", closeFromOutside);
		return () => document.removeEventListener("pointerdown", closeFromOutside);
	}, []);

	const run = (action?: () => void) => {
		onClose(true);
		action?.();
	};
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(message.content ?? "");
			toast.success("已复制到剪贴板");
		} catch {
			toast.error("复制失败");
		}
	};
	const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			if (picking) {
				setPicking(false);
				return;
			}
			onClose(true);
			return;
		}
		if (picking) return;
		const items = [
			...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []),
		];
		const quick = [...(trayRef.current?.querySelectorAll<HTMLElement>("button") ?? [])];
		const inTray = quick.includes(document.activeElement as HTMLElement);
		const move = (list: HTMLElement[], step: number) => {
			const index = list.indexOf(document.activeElement as HTMLElement);
			list[(index + step + list.length) % list.length]?.focus();
		};
		const moves: Record<string, () => void> = {
			ArrowDown: () => (inTray ? items[0]?.focus() : move(items, 1)),
			ArrowUp: () => {
				if (inTray) items.at(-1)?.focus();
				else if (quick.length && document.activeElement === items[0]) quick[0].focus();
				else move(items, -1);
			},
			ArrowRight: () => inTray && move(quick, 1),
			ArrowLeft: () => inTray && move(quick, -1),
			Home: () => (inTray ? quick : items)[0]?.focus(),
			End: () => (inTray ? quick : items).at(-1)?.focus(),
			Tab: () => (inTray || !quick.length ? items : quick)[0]?.focus(),
		};
		const handler = moves[event.key];
		if (!handler) return;
		event.preventDefault();
		event.stopPropagation();
		handler();
	};

	const time = formatDateTime(message.created_at, "long-minute");
	const appear = {
		initial: { opacity: 0, scale: reducedMotion ? 1 : 0.8 },
		animate: { opacity: 1, scale: 1 },
		exit: { opacity: 0, scale: reducedMotion ? 1 : 0.9, transition: { duration: 0.12 } },
		transition: { type: "spring", stiffness: 430, damping: 31 },
	} as const;
	const place = (position?: { x: number; y: number } | null) => ({
		left: position?.x ?? 0,
		top: position?.y ?? 0,
		transformOrigin: mine ? "85% 0" : "15% 0",
		visibility: layout ? undefined : ("hidden" as const),
	});

	return createPortal(
		<div
			ref={layerRef}
			className={cn(
				"inset-0 z-40 text-foreground",
				host === document.body ? "fixed" : "absolute",
				// 收起途中不再挡住下面的消息
				!present && "pointer-events-none",
			)}
			data-chat-message-menu=""
			inert={!present}
			aria-hidden={!present || undefined}
			onKeyDown={navigate}
			// 传送门里的事件会沿组件树冒泡回消息，别让它再当成对消息的手势
			onPointerDown={(event) => event.stopPropagation()}
			onContextMenu={(event) => {
				event.preventDefault();
				event.stopPropagation();
			}}
		>
			{/* 键盘用 Esc 关闭；这一层只接住指针 */}
			<div
				aria-hidden="true"
				className="absolute inset-0"
				onClick={() => onClose(false)}
				// 右键点空白处关闭；不能用 contextmenu，触屏长按时它会晚于菜单打开才到
				onAuxClick={() => onClose(false)}
			/>
			<motion.div
				aria-hidden="true"
				className="pointer-events-none absolute inset-0 bg-(--lake)"
				initial={{ opacity: 0 }}
				animate={{ opacity: 0.86 }}
				exit={{ opacity: 0, transition: { duration: 0.12 } }}
				transition={{ duration: 0.16 }}
				style={layout ? { clipPath: dimClipPath(layout) } : undefined}
			/>
			{canReact && !picking && (
				<motion.div
					{...appear}
					ref={trayRef}
					role="toolbar"
					aria-label="常用回应"
					className="absolute flex max-w-[calc(100%-1.25rem)] rounded-full bg-popover p-0.75 shadow-soft"
					style={{
						...place(layout?.tray),
						transformOrigin: mine ? "85% 100%" : "15% 100%",
					}}
				>
					{choices.recentItems.slice(0, QUICK_REACTIONS).map((item) => (
						<button
							key={item.id}
							type="button"
							aria-label={item.selected ? `${item.name}，已回应` : item.name}
							aria-pressed={Boolean(item.selected)}
							className={cn(
								"grid size-11 min-w-0 shrink place-items-center rounded-full text-2xl transition-transform hover:scale-115 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none [&_img]:size-6.5 [&_img]:object-contain",
								item.selected && "bg-primary/18",
							)}
							onClick={(event) => {
								if (choices.add(item.id)) flyReaction(item.id, event.currentTarget);
								onClose(true);
							}}
							tabIndex={-1}
						>
							<span aria-hidden="true">{item.content}</span>
						</button>
					))}
					<button
						type="button"
						aria-label="更多表情"
						className="grid size-11 min-w-0 shrink place-items-center rounded-full text-muted-foreground hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
						onClick={() => setPicking(true)}
						tabIndex={-1}
					>
						{choices.recentItems.length ? (
							<Ellipsis {...iconProps(20)} />
						) : (
							<SmilePlus {...iconProps(20)} />
						)}
					</button>
				</motion.div>
			)}
			{picking ? (
				<motion.div
					{...appear}
					key="picker"
					ref={menuRef}
					role="dialog"
					aria-label="选择回应"
					tabIndex={-1}
					className="absolute max-w-[calc(100%-1.25rem)] overflow-hidden rounded-[22px] bg-popover shadow-soft outline-none"
					style={place(layout?.menu)}
				>
					{choices.renderPicker(() => onClose(true), flyReaction)}
				</motion.div>
			) : (
				<motion.div
					{...appear}
					key="menu"
					ref={menuRef}
					role="menu"
					aria-label="消息操作"
					tabIndex={-1}
					className="v-water-menu absolute"
					style={place(layout?.menu)}
				>
					<p className="px-3 pt-1.5 pb-1 text-[13px] tabular-nums text-muted-foreground">
						<time dateTime={message.created_at}>{time}</time>
						{readStatus && !onShowReaders && (
							<span className="ml-2">
								<MessageReadLabel message={message} kind={readStatus} />
							</span>
						)}
					</p>
					{onReply && (
						<MenuItem icon={Reply} onSelect={() => run(onReply)}>
							回复消息
						</MenuItem>
					)}
					{message.type === "text" && message.content && (
						<MenuItem icon={Copy} onSelect={() => run(() => void copy())}>
							复制消息
						</MenuItem>
					)}
					{onEdit && (
						<MenuItem icon={Pencil} onSelect={() => run(onEdit)}>
							编辑消息
						</MenuItem>
					)}
					{readStatus && onShowReaders && (
						<MenuItem icon={CheckCheck} onSelect={() => run(onShowReaders)}>
							<MessageReadLabel message={message} kind={readStatus} />
						</MenuItem>
					)}
					{onDelete && (
						<MenuItem danger icon={Trash2} onSelect={() => run(onDelete)}>
							删除违规消息
						</MenuItem>
					)}
				</motion.div>
			)}
		</div>,
		host,
	);
}
