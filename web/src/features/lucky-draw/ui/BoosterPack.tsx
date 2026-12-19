import { cn } from "cn";
import {
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import {
	createPackWebGLController,
	type PackBeat,
	type PackWebGLController,
} from "../lib/pack-webgl";

export interface BoosterPackProps {
	/** 顶部/底部身份标签（如 ROUND 01 · 8 IN POOL 或 FOR 张三）。 */
	sublabel: string;
	/** 盲包封面图片地址（支持后台自定义上传或默认封面）。 */
	coverImageUrl: string;
	/** 即将弹出卡堆的首张卡插画预览，撕开后从银色袋口真实探出。 */
	peekImageUrl: string;
	/** 撕掉铝箔封条后是否自动抽出卡堆（自动抽卡=true；手动抽卡=false，停在银色开口供用户手拉抽出）。 */
	autoExtractAfterTear?: boolean;
	/** 递增此信号可由外部主按钮一键触发撕包或抽出卡堆。 */
	autoRipSignal?: number;
	/** 是否禁用交互。 */
	disabled?: boolean;
	/** 阶段变化回调（sealed → tearing → mouth → extracting → done）。 */
	onBeatChange?: (beat: PackBeat) => void;
	/** 撕裂瞬间触发（用于播放撕铝箔脆响）。 */
	onRipStart?: () => void;
	/** 卡堆从银色袋口滑出瞬间触发（用于播放抽卡摩擦声）。 */
	onCardSlide?: () => void;
	/** 卡堆完全抽出、袋身滑落出画时触发。 */
	onRipped: () => void;
}

/**
 * 真 3D WebGL2 鼓胀铝箔盲包（120fps 物理形变 + 褶皱银色开口 + 7 层彩虹厚边卡堆探出）：
 * - 完整还原：按压袋肚回弹 → 拉扯顶部粉红撕拉带产生张力波纹并螺旋卷曲撕离抛飞 → 锯齿银色袋口张开 →
 *   7 层彩虹金属边卡堆半探出 → 向上拖出（或自动滑出）同时空铝箔袋向下滑落；
 * - 完整指针取消闭环（lostpointercapture + window pointerup/cancel/blur + buttons===0），
 *   按住拖到窗口外松开再移回绝不粘滞；
 * - 在不支持 WebGL2 的单测环境中自动退回轻量无障碍降级卡片，保证交互与测试稳定。
 */
export function BoosterPack({
	sublabel,
	coverImageUrl,
	peekImageUrl,
	autoExtractAfterTear = true,
	autoRipSignal = 0,
	disabled = false,
	onBeatChange,
	onRipStart,
	onCardSlide,
	onRipped,
}: BoosterPackProps) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const controllerRef = useRef<PackWebGLController | null>(null);
	const [webglReady, setWebglReady] = useState(true);
	const [isGrabbing, setIsGrabbing] = useState(false);

	const activePointerIdRef = useRef(-1);
	const draggingRef = useRef(false);
	const cleanupWindowDragRef = useRef<(() => void) | null>(null);
	const lastSignalRef = useRef(autoRipSignal);
	const fallbackTimersRef = useRef<number[]>([]);
	const fallbackTriggeredRef = useRef(false);

	const callbacksRef = useRef({ onBeatChange, onRipStart, onCardSlide, onRipped });
	callbacksRef.current = { onBeatChange, onRipStart, onCardSlide, onRipped };

	const runFallbackRip = useCallback(() => {
		if (disabled || fallbackTriggeredRef.current) return;
		fallbackTriggeredRef.current = true;
		callbacksRef.current.onBeatChange?.("tearing");
		callbacksRef.current.onRipStart?.();
		const t1 = window.setTimeout(() => {
			callbacksRef.current.onBeatChange?.("extracting");
			callbacksRef.current.onCardSlide?.();
		}, 320);
		const t2 = window.setTimeout(() => {
			callbacksRef.current.onBeatChange?.("done");
			callbacksRef.current.onRipped();
		}, 680);
		fallbackTimersRef.current.push(t1, t2);
	}, [disabled]);

	// 初始化 WebGL2 3D 鼓胀卡包引擎
	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const ctrl = createPackWebGLController(canvas, {
			onBeatChange: (beat) => callbacksRef.current.onBeatChange?.(beat),
			onRipYield: () => callbacksRef.current.onRipStart?.(),
			onStripDetach: () => callbacksRef.current.onCardSlide?.(),
			onCardSlide: () => callbacksRef.current.onCardSlide?.(),
			onExtracted: () => callbacksRef.current.onRipped(),
		});
		if (!ctrl) {
			setWebglReady(false);
			return;
		}
		setWebglReady(true);
		controllerRef.current = ctrl;

		const syncSize = () => {
			const rect = canvas.getBoundingClientRect();
			ctrl.resize(rect.width || 620, rect.height || 520);
		};
		syncSize();
		const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncSize) : null;
		ro?.observe(canvas);

		return () => {
			ro?.disconnect();
			cleanupWindowDragRef.current?.();
			cleanupWindowDragRef.current = null;
			for (const id of fallbackTimersRef.current) window.clearTimeout(id);
			ctrl.dispose();
			controllerRef.current = null;
		};
	}, []);

	// 同步封面、卡堆首图、身份标签与自动抽出策略
	useEffect(() => {
		const ctrl = controllerRef.current;
		if (!ctrl) return;
		ctrl.setAssets(coverImageUrl, peekImageUrl, sublabel);
		ctrl.setAutoExtractAfterTear(autoExtractAfterTear);
	}, [autoExtractAfterTear, coverImageUrl, peekImageUrl, sublabel]);

	// 响应外部「开始抽签 / 抽出卡堆」按钮信号
	useEffect(() => {
		if (autoRipSignal !== lastSignalRef.current) {
			lastSignalRef.current = autoRipSignal;
			if (autoRipSignal > 0 && !disabled) {
				const ctrl = controllerRef.current;
				if (ctrl) {
					const snap = ctrl.getSnapshot();
					if (snap.beat === "mouth") {
						ctrl.triggerExtract();
					} else {
						ctrl.triggerAutoRip(autoExtractAfterTear);
					}
				} else {
					runFallbackRip();
				}
			}
		}
	}, [autoExtractAfterTear, autoRipSignal, disabled, runFallbackRip]);

	const getNdc = (event: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
		const rect = event.currentTarget.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return [0, 0];
		const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
		const ny = -(((event.clientY - rect.top) / rect.height) * 2 - 1);
		return [nx, ny];
	};

	const finishPointer = useCallback((cancelled: boolean) => {
		if (!draggingRef.current) return;
		draggingRef.current = false;
		activePointerIdRef.current = -1;
		setIsGrabbing(false);
		cleanupWindowDragRef.current?.();
		cleanupWindowDragRef.current = null;
		controllerRef.current?.pointerUp(cancelled);
	}, []);

	const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
		if (disabled) return;
		if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
		const ctrl = controllerRef.current;
		if (!ctrl) {
			runFallbackRip();
			return;
		}
		const [nx, ny] = getNdc(event);
		const mode = ctrl.pointerDown(nx, ny, event.clientX, event.clientY);
		if (!mode) return;

		try {
			event.currentTarget.setPointerCapture(event.pointerId);
		} catch {
			// 由 window 全局监听器兜底
		}
		draggingRef.current = true;
		activePointerIdRef.current = event.pointerId;
		setIsGrabbing(true);

		cleanupWindowDragRef.current?.();
		const onWinUp = (ev: PointerEvent) => {
			if (ev.pointerId === activePointerIdRef.current) finishPointer(false);
		};
		const onWinCancel = () => finishPointer(true);
		window.addEventListener("pointerup", onWinUp);
		window.addEventListener("pointercancel", onWinCancel);
		window.addEventListener("blur", onWinCancel);
		cleanupWindowDragRef.current = () => {
			window.removeEventListener("pointerup", onWinUp);
			window.removeEventListener("pointercancel", onWinCancel);
			window.removeEventListener("blur", onWinCancel);
		};
	};

	const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
		const ctrl = controllerRef.current;
		if (!ctrl) return;
		if (draggingRef.current && event.pointerType === "mouse" && event.buttons === 0) {
			finishPointer(true);
			return;
		}
		const [nx, ny] = getNdc(event);
		if (draggingRef.current) {
			if (event.pointerId !== activePointerIdRef.current) return;
			ctrl.pointerMove(nx, ny, event.clientX, event.clientY);
		} else {
			ctrl.setPointerNDC(nx, ny);
		}
	};

	const handlePointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
		if (!draggingRef.current) return;
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
		finishPointer(event.type === "pointercancel");
	};

	const handleLostPointerCapture = () => {
		if (draggingRef.current) finishPointer(true);
	};

	const handlePointerLeave = () => {
		if (!draggingRef.current) {
			controllerRef.current?.setPointerNDC(0, 0);
		}
	};

	const handleAccessibleTrigger = () => {
		if (disabled) return;
		const ctrl = controllerRef.current;
		if (ctrl) {
			const snap = ctrl.getSnapshot();
			if (snap.beat === "mouth") {
				ctrl.triggerExtract();
			} else {
				ctrl.triggerAutoRip(autoExtractAfterTear);
			}
		} else {
			runFallbackRip();
		}
	};

	return (
		<div className="relative flex w-full items-center justify-center">
			{/* 宽幅透明 WebGL2 舞台画布：充足的左右留白让撕下的铝箔条完整旋转飞离不被裁切 */}
			<canvas
				ref={canvasRef}
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onPointerUp={handlePointerUp}
				onPointerCancel={handlePointerUp}
				onLostPointerCapture={handleLostPointerCapture}
				onPointerLeave={handlePointerLeave}
				className={cn(
					"h-124 w-full max-w-2xl touch-none select-none sm:h-136",
					!webglReady && "hidden",
					disabled && "opacity-60",
					!disabled && (isGrabbing ? "cursor-grabbing" : "cursor-grab"),
				)}
			/>

			{/* 键盘与无障碍入口（jsdom 等无 WebGL2 环境下同时充当可视兜底卡包） */}
			<button
				type="button"
				disabled={disabled}
				aria-label="向右滑动或点击撕开卡包"
				onClick={handleAccessibleTrigger}
				className={cn(
					webglReady
						? "sr-only"
						: "relative flex h-104 w-70 flex-col overflow-hidden rounded-xl border border-border/80 bg-foreground shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
				)}
			>
				{!webglReady ? (
					<>
						<div className="v-pack-tear-band h-8 w-full shrink-0" />
						<img
							src={coverImageUrl}
							alt="抽签盲包封面"
							className="h-full w-full flex-1 object-cover"
						/>
						<span className="bg-foreground/90 py-2 font-mono text-[11px] text-background tracking-widest">
							{sublabel}
						</span>
					</>
				) : (
					"撕开盲包"
				)}
			</button>
		</div>
	);
}
