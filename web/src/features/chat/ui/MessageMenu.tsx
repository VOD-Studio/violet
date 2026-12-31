import { useFavoriteCustomEmoji } from "@features/customemoji/api/queries";
import { useReactionChoices } from "@features/emojis/ui/EmojiReactions";
import { formatDateTime, formatTime } from "@shared/lib/date";
import { cn } from "cn";
import {
	Bookmark,
	Copy,
	Flag,
	Forward,
	type LucideIcon,
	Pencil,
	Pin,
	PinOff,
	Reply,
	Smile,
	Trash2,
	Undo2,
} from "lucide-react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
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
import { useMessageActions } from "../hooks/use-message-actions";
import {
	type MenuRect,
	type MessageMenuPosition,
	placeMessageMenu,
} from "../lib/message-menu-position";
import { canForward, emojiToSave, isSettled } from "../lib/message-tools";
import type { ChatMessage } from "../model/types";
import { MessageReactionTray } from "./MessageReactionTray";
import { MessageReadLabel } from "./MessageReaders";

const QUICK_REACTIONS = 7;
const REPORT_REASONS = ["广告或骗钱", "骂人或骚扰", "不适合出现在这里", "别的原因"];
const HOLE_RADIUS = 18;
const STAMP =
	"block rounded-full px-3 pt-1.5 pb-1 text-[13px] tabular-nums text-muted-foreground outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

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
	/** 撤回自己的消息。 */
	onRecall?: () => void;
	/** 管理员删掉别人的消息。 */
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

/** 菜单从消息的方向弹出来：消息在菜单的哪一边，就以那一边为原点。 */
function originOf(layout: Layout | null): string {
	if (!layout) return "";
	const { message, menu } = layout;
	const x = Math.min(message.x + message.width, Math.max(message.x, menu.x + 95)) - menu.x;
	const y = message.y + message.height / 2 - menu.y;
	return `${Math.round(x)}px ${Math.round(y)}px`;
}

function MenuItem({
	icon: Icon,
	children,
	danger = false,
	onSelect,
}: {
	icon?: LucideIcon;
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
			{Icon && <Icon />}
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
	onRecall,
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
	const actions = useMessageActions();
	const emoji = emojiToSave(message);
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
	const [reporting, setReporting] = useState(false);
	const [layout, setLayout] = useState<Layout | null>(null);
	const reducedMotion = useReducedMotion();
	const present = useIsPresent();
	/** 表情面板和举报原因不带回应托盘；收起中的托盘还在页面上，不能再给它留位置。 */
	const withTray = !picking && !reporting;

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
				tray: withTray && trayRef.current ? size(trayRef.current) : null,
				mine,
			}),
		});
	}, [articleRef, mine, withTray]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 换成表情面板或举报原因后量的是另一个元素
	useLayoutEffect(() => {
		update();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(update);
		for (const element of [
			layerRef.current,
			menuRef.current,
			withTray ? trayRef.current : null,
		]) {
			if (element) observer.observe(element);
		}
		return () => observer.disconnect();
	}, [update, picking, reporting]);

	// 消息可能正被弹簧带着走，也可能边生成边变长；位移不触发任何事件，只能逐帧看
	useEffect(() => {
		const article = articleRef.current;
		if (!article || !present) return;
		let frame = 0;
		let seen = "";
		const follow = () => {
			const body = article.querySelector("[data-chat-message-body]") ?? article;
			const { x, y, width, height } = body.getBoundingClientRect();
			const now = `${x} ${y} ${width} ${height}`;
			if (seen && now !== seen) update();
			seen = now;
			frame = requestAnimationFrame(follow);
		};
		frame = requestAnimationFrame(follow);
		return () => cancelAnimationFrame(frame);
	}, [articleRef, update, present]);

	const hold = actions?.hold;
	useLayoutEffect(() => {
		if (present && articleRef.current) return hold?.(articleRef.current);
	}, [articleRef, hold, present]);

	// 量好位置之前是隐藏的，隐藏元素接不住焦点
	const placed = layout !== null;
	useLayoutEffect(() => {
		if (!placed) return;
		const target =
			(picking && menuRef.current) ||
			(focusReactions && !reporting && trayRef.current?.querySelector("button")) ||
			menuRef.current?.querySelector<HTMLElement>(".v-water-menu__item") ||
			menuRef.current;
		target?.focus({ preventScroll: true });
	}, [placed, focusReactions, picking, reporting]);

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
			if (picking || reporting) {
				setPicking(false);
				setReporting(false);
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
			ArrowRight: () => inTray && move(quick, mine ? -1 : 1),
			ArrowLeft: () => inTray && move(quick, mine ? 1 : -1),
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

	const today = new Date(message.created_at).toDateString() === new Date().toDateString();
	const stamp = (
		<>
			<time dateTime={message.created_at}>
				{today
					? formatTime(message.created_at)
					: formatDateTime(message.created_at, "short-minute")}
			</time>
			{readStatus && (
				<>
					，<MessageReadLabel message={message} kind={readStatus} />
				</>
			)}
		</>
	);
	const appear = {
		initial: { opacity: 0, scale: reducedMotion ? 1 : 0.12 },
		animate: { opacity: 1, scale: 1 },
		exit: {
			opacity: 0,
			scale: reducedMotion ? 1 : 0.12,
			transition: {
				type: "spring",
				stiffness: 430,
				damping: 40,
				opacity: { duration: 0.14 },
			},
		},
		transition: {
			type: "spring",
			stiffness: 330,
			damping: 28,
			opacity: { duration: 0.12, delay: 0.03 },
		},
	} as const;
	const place = (position?: { x: number; y: number } | null) => ({
		left: position?.x ?? 0,
		top: position?.y ?? 0,
		transformOrigin: originOf(layout),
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
			<AnimatePresence>
				{canReact && !picking && !reporting && present && (
					<MessageReactionTray
						key="tray"
						ref={trayRef}
						items={choices.recentItems.slice(0, QUICK_REACTIONS)}
						mine={mine}
						position={layout?.tray ?? null}
						onPick={(item, element) => {
							if (choices.add(item.id)) flyReaction(item.id, element);
							onClose(true);
						}}
						onMore={() => setPicking(true)}
					/>
				)}
			</AnimatePresence>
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
			) : reporting ? (
				<motion.div
					{...appear}
					key="report"
					ref={menuRef}
					role="menu"
					aria-label="举报的原因"
					tabIndex={-1}
					className="v-water-menu absolute"
					style={place(layout?.menu)}
				>
					<p className="px-3 pt-2 pb-1.5 font-semibold">
						举报 {message.sender.display_name || message.sender.username} 的这条消息
					</p>
					{REPORT_REASONS.map((reason) => (
						<MenuItem
							key={reason}
							onSelect={() => run(() => actions?.report?.(message, reason))}
						>
							{reason}
						</MenuItem>
					))}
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
					{readStatus && onShowReaders ? (
						<button
							type="button"
							role="menuitem"
							tabIndex={-1}
							className={cn(STAMP, "w-full text-left hover:text-foreground")}
							onClick={() => run(onShowReaders)}
						>
							{stamp}
						</button>
					) : (
						<p className={STAMP}>{stamp}</p>
					)}
					{onReply && (
						<MenuItem icon={Reply} onSelect={() => run(onReply)}>
							回复
						</MenuItem>
					)}
					{message.type === "text" && message.content && (
						<MenuItem icon={Copy} onSelect={() => run(() => void copy())}>
							复制
						</MenuItem>
					)}
					{actions && canForward(message) && (
						<MenuItem
							icon={Forward}
							onSelect={() => run(() => actions.forward(message))}
						>
							转发
						</MenuItem>
					)}
					{actions?.togglePin && isSettled(message) && (
						<MenuItem
							icon={actions.pinnedIDs.has(message.id) ? PinOff : Pin}
							onSelect={() => run(() => actions.togglePin?.(message))}
						>
							{actions.pinnedIDs.has(message.id) ? "取消置顶" : "置顶"}
						</MenuItem>
					)}
					{actions?.collect && canForward(message) && (
						<MenuItem
							icon={Bookmark}
							onSelect={() => run(() => actions.collect?.(message))}
						>
							收藏
						</MenuItem>
					)}
					{emoji && <SaveEmojiItem emojiID={emoji} run={run} />}
					{onEdit && (
						<MenuItem icon={Pencil} onSelect={() => run(onEdit)}>
							编辑
						</MenuItem>
					)}
					{onRecall && (
						<MenuItem danger icon={Undo2} onSelect={() => run(onRecall)}>
							撤回
						</MenuItem>
					)}
					{actions?.report && !mine && isSettled(message) && (
						<MenuItem icon={Flag} onSelect={() => setReporting(true)}>
							举报
						</MenuItem>
					)}
					{onDelete && (
						<MenuItem danger icon={Trash2} onSelect={() => run(onDelete)}>
							删掉这条
						</MenuItem>
					)}
				</motion.div>
			)}
		</div>,
		host,
	);
}

function SaveEmojiItem({ emojiID, run }: { emojiID: string; run: (action: () => void) => void }) {
	const { mutateAsync } = useFavoriteCustomEmoji();
	const save = () => {
		// 点完菜单就收起来了，写在 mutate 里的回调不会执行；失败由 hook 提示
		mutateAsync(emojiID).then(
			() => toast.success("收进我的表情了"),
			() => undefined,
		);
	};
	return (
		<MenuItem icon={Smile} onSelect={() => run(save)}>
			收进我的表情
		</MenuItem>
	);
}
