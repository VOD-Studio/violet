import { useMotionValue } from "motion/react";
import {
	type KeyboardEvent,
	type PointerEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import type { UseVoiceRecorderReturn } from "./use-voice-recorder";

/** 左滑多远算取消。 */
export const SLIDE_CANCEL_PX = 130;
/** 上滑多远算锁定。 */
export const LIFT_LOCK_PX = 80;

/** 读屏软件代为点按时也会发出触摸事件，但没有真实的接触面积，按普通点击处理。 */
const isVirtual = (event: PointerEvent) => event.width === 0 && event.height === 0;

/**
 * 按住录音的手势：松开发送，左滑取消，上滑锁定后可以放手。
 *
 * 鼠标、键盘和读屏软件不走手势，点一下就开始，之后用按钮操作。
 *
 * @param enabled - 按钮当前是麦克风；变成发送键时按住不会录音
 * @param onCancel - 左滑到头时调用，由消费方丢弃录音
 */
export function useVoiceHold(
	voice: UseVoiceRecorderReturn,
	enabled: boolean,
	onCancel: () => void,
) {
	const [holding, setHoldingState] = useState(false);
	const holdingRef = useRef(false);
	const pressed = useRef(false);
	const origin = useRef({ x: 0, y: 0 });
	const slide = useMotionValue(0);
	const lift = useMotionValue(0);

	const setHolding = useCallback((next: boolean) => {
		holdingRef.current = next;
		setHoldingState(next);
	}, []);

	// 到时自动发送、没有权限、切换会话等情况会在手指松开前结束
	useEffect(() => {
		if (voice.status !== "starting" && voice.status !== "recording") setHolding(false);
	}, [voice.status, setHolding]);

	// 系统弹窗可能吞掉松手事件。再次碰屏幕时改为锁定，录音和操作按钮都还在
	useEffect(() => {
		if (!holding) return;
		const lock = () => setHolding(false);
		document.addEventListener("pointerdown", lock, true);
		return () => document.removeEventListener("pointerdown", lock, true);
	}, [holding, setHolding]);

	/** 麦克风还没打开手就离开了：多半是误触，或者第一次使用时弹出了授权。 */
	const abandon = () => {
		voice.cancel();
		toast("按住麦克风说话，松开发送");
	};

	const release = (event: PointerEvent) => {
		setHolding(false);
		if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
	};

	return {
		holding,
		slide,
		lift,
		/** 触摸松开后浏览器还会补一次 click，返回 true 时应忽略。 */
		consumeClick() {
			const handled = pressed.current;
			pressed.current = false;
			return handled;
		},
		handlers: {
			onPointerDown(event: PointerEvent<HTMLButtonElement>) {
				pressed.current = false;
				if (event.pointerType === "mouse" || isVirtual(event) || !event.isPrimary) return;
				if (!enabled || voice.status !== "idle") return;
				pressed.current = true;
				origin.current = { x: event.clientX, y: event.clientY };
				slide.set(0);
				lift.set(0);
				event.currentTarget.setPointerCapture?.(event.pointerId);
				setHolding(true);
				voice.start();
			},
			onPointerMove(event: PointerEvent<HTMLButtonElement>) {
				if (!holdingRef.current) return;
				const x = Math.min(0, event.clientX - origin.current.x);
				const y = Math.min(0, event.clientY - origin.current.y);
				// 只认偏得更多的方向，斜着滑不会两边都动
				const sideways = -x > -y;
				slide.set(sideways ? x : 0);
				lift.set(sideways ? 0 : y);
				if (sideways && -x >= SLIDE_CANCEL_PX) {
					release(event);
					onCancel();
				} else if (!sideways && -y >= LIFT_LOCK_PX && voice.status === "recording") {
					release(event);
				}
			},
			onPointerUp(event: PointerEvent<HTMLButtonElement>) {
				// click 紧跟在松手之后；没有 click 的滑动也要复位
				window.setTimeout(() => {
					pressed.current = false;
				}, 350);
				if (!holdingRef.current) return;
				release(event);
				if (voice.status === "starting") abandon();
				else voice.finish();
			},
			onPointerCancel(event: PointerEvent<HTMLButtonElement>) {
				if (!holdingRef.current) return;
				// 来电、系统手势打断时改为锁定，不丢掉已经录的内容
				release(event);
				if (voice.status === "starting") abandon();
			},
			onContextMenu(event: { preventDefault: () => void }) {
				if (pressed.current) event.preventDefault();
			},
			/** 按住回车会连续触发点击，变成刚开始就结束。 */
			onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
				if (event.repeat) event.preventDefault();
			},
		},
	};
}

export type UseVoiceHoldReturn = ReturnType<typeof useVoiceHold>;
