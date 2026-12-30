import {
	type MouseEvent,
	type PointerEvent,
	type RefObject,
	type TouchEvent,
	useEffect,
	useRef,
} from "react";

const LONG_PRESS_MS = 420;
const MOVE_TOLERANCE_PX = 8;
/** 左滑到这里松手就回复，再往左只跟一点点。 */
const REPLY_AT_PX = 58;
const SWIPE_STOP_PX = 64;

interface Press {
	x: number;
	y: number;
	timer: number;
	/** 可重复调用。 */
	open: () => void;
	swiping: boolean;
	armed: boolean;
}

export interface MessageGestureOptions {
	articleRef: RefObject<HTMLElement | null>;
	/** 编辑、发送中或已删除的消息不响应手势，保留系统菜单。 */
	disabled: boolean;
	onOpenMenu: () => void;
	/** 不能回复时省略，左滑不起作用。 */
	onReply?: () => void;
}

/** 让消息跟着手指走，松手弹回。 */
function moveBody(article: HTMLElement | null, distance: number) {
	const body = article?.querySelector<HTMLElement>("[data-chat-message-body]");
	if (!article || !body) return;
	if (distance === 0) {
		const from = body.style.transform;
		body.style.transform = "";
		article.removeAttribute("data-swiping");
		article.style.removeProperty("--swipe");
		if (from && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
			body.animate?.([{ transform: from }, { transform: "none" }], {
				duration: 260,
				easing: "cubic-bezier(0.2, 0.9, 0.25, 1.15)",
			});
		}
		return;
	}
	body.style.transform = `translateX(${-distance}px)`;
	article.setAttribute("data-swiping", "");
	article.style.setProperty("--swipe", String(Math.min(1, distance / REPLY_AT_PX)));
}

/** 一条消息上的手势：触屏长按开菜单、左滑回复，鼠标右键开菜单。 */
export function useMessageGestures({
	articleRef,
	disabled,
	onOpenMenu,
	onReply,
}: MessageGestureOptions) {
	const press = useRef<Press | null>(null);
	const openedByTouch = useRef(false);
	const suppressClick = useRef<number | null>(null);

	const stopSuppressing = () => {
		window.clearTimeout(suppressClick.current ?? undefined);
		suppressClick.current = null;
	};
	const suppressNextClick = () => {
		stopSuppressing();
		suppressClick.current = window.setTimeout(() => {
			suppressClick.current = null;
		}, 400);
	};
	const cancel = () => {
		if (!press.current) return;
		window.clearTimeout(press.current.timer);
		if (press.current.swiping) moveBody(articleRef.current, 0);
		press.current = null;
	};
	useEffect(
		() => () => {
			window.clearTimeout(press.current?.timer);
			window.clearTimeout(suppressClick.current ?? undefined);
		},
		[],
	);

	return {
		onPointerDown(event: PointerEvent) {
			if (event.pointerType !== "touch" || disabled) return;
			let onMedia = false;
			if (event.target instanceof Element) {
				// 代码块要能左右滚动
				if (event.target.closest("pre")) return;
				const interactive = event.target.closest(
					"button, a, input, textarea, [contenteditable]",
				);
				// 独立图片和语音气泡几乎铺满按钮，放行其上的长按；其余按钮和链接保持原交互，
				// 语音进度条要留给拖动。
				if (interactive) {
					if (
						interactive.matches("input") ||
						!interactive.closest(
							"[data-chat-standalone-media], [data-chat-voice-bubble]",
						)
					) {
						return;
					}
					onMedia = true;
				}
			}
			cancel();
			openedByTouch.current = false;
			const open = () => {
				window.clearTimeout(press.current?.timer);
				openedByTouch.current = true;
				if (onMedia) suppressNextClick();
				onOpenMenu();
			};
			press.current = {
				x: event.clientX,
				y: event.clientY,
				timer: window.setTimeout(open, LONG_PRESS_MS),
				open,
				swiping: false,
				armed: false,
			};
		},
		onPointerMove(event: PointerEvent) {
			const current = press.current;
			if (!current || openedByTouch.current) return;
			const x = event.clientX - current.x;
			const y = event.clientY - current.y;
			if (!current.swiping) {
				if (Math.hypot(x, y) <= MOVE_TOLERANCE_PX) return;
				window.clearTimeout(current.timer);
				if (!onReply || x >= 0 || Math.abs(x) < Math.abs(y) * 1.4) {
					press.current = null;
					return;
				}
				current.swiping = true;
				current.x = event.clientX;
				articleRef.current?.setPointerCapture?.(event.pointerId);
				return;
			}
			const pulled = Math.max(0, -x);
			const distance =
				pulled < SWIPE_STOP_PX ? pulled : SWIPE_STOP_PX + (pulled - SWIPE_STOP_PX) * 0.22;
			if (distance >= REPLY_AT_PX && !current.armed) navigator.vibrate?.(8);
			current.armed = distance >= REPLY_AT_PX;
			moveBody(articleRef.current, distance);
		},
		onPointerLeave: () => {
			if (!press.current?.swiping) cancel();
		},
		onPointerCancel: cancel,
		onPointerUp() {
			const reply = press.current?.swiping && press.current.armed;
			if (press.current?.swiping) suppressNextClick();
			cancel();
			if (reply) onReply?.();
		},
		/** 没有识别出长按的浏览器会在松手时补一次点击，落在菜单外就把刚打开的菜单关掉。 */
		onTouchEnd(event: TouchEvent) {
			if (!openedByTouch.current) return;
			openedByTouch.current = false;
			event.preventDefault();
		},
		onClickCapture(event: MouseEvent) {
			if (suppressClick.current === null) return;
			stopSuppressing();
			event.preventDefault();
			event.stopPropagation();
		},
		onContextMenu(event: MouseEvent) {
			// Android 的长按时长可以更短，系统菜单先到时会取消手势，所以在这里直接打开消息菜单
			if (press.current) {
				event.preventDefault();
				press.current.open();
				return;
			}
			// 链接有自己的菜单；选中了文字时留给浏览器，方便复制其中一段
			if (disabled || event.defaultPrevented || openedByTouch.current) return;
			if (window.getSelection?.()?.toString()) return;
			event.preventDefault();
			onOpenMenu();
		},
	};
}
