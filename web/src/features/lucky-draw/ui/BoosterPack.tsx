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
	type PackCardTextureSpec,
	type PackWebGLController,
} from "../lib/pack-webgl";

export interface BoosterPackProps {
	/** 顶部/底部身份标签（如 ROUND 01 · 8 IN POOL 或 FOR 张三）。 */
	sublabel: string;
	/** 盲包封面图片地址（支持后台自定义上传或默认封面）。 */
	coverImageUrl: string;
	/** 袋内预封装的完整卡组（与银色袋口探出、3D 卡堆翻切、自动回廊 100% 同一套卡片）。 */
	cards: readonly PackCardTextureSpec[];
	/** 本包中签卡在 cards 中的下标。 */
	winnerIndex: number;
	/** 抽卡流程模式：auto=3D CoverFlow 自动回廊巡检；manual=手撕银口抽出并 3D 弧线手滑翻切。 */
	drawFlow: "auto" | "manual";
	/** 递增此信号可由外部主按钮触发撕包或抽出卡堆。 */
	actionSignal?: number;
	/** 递增此信号可由外部按钮在手动卡堆态翻开下一张卡。 */
	deckNextSignal?: number;
	/** 是否禁用交互。 */
	disabled?: boolean;
	/** 阶段变化回调（sealed → tearing → mouth → extracting → deck/carousel → done）。 */
	onBeatChange?: (beat: PackBeat) => void;
	/** 手动卡堆剩余待翻张数变化回调。 */
	onRemainingChange?: (remaining: number) => void;
	/** 撕裂瞬间触发（用于播放撕铝箔脆响）。 */
	onRipStart?: () => void;
	/** 卡堆从银色袋口滑出或回廊切卡时触发。 */
	onCardSlide?: () => void;
	/** 手动翻切或自动回廊经过单张卡时触发。 */
	onCardFlick?: () => void;
	/** 整个 3D 拆包与翻切/回廊演出完成，准备衔接 3D 立体评级壳时触发。 */
	onComplete: () => void;
}

/**
 * 统一 WebGL2 3D 拆卡剧场（单画布无缝串联 密封盲包 → 银口探卡 → 手动 3D 弧线翻切 / 自动 3D CoverFlow 回廊）：
 * - 零组件卸载跳变、零抽后变卡、零冲屏 bug；
 * - 完整指针取消闭环（lostpointercapture + window pointerup/cancel/blur + buttons===0）；
 * - 在不支持 WebGL2 的 jsdom 单测环境中自动退回轻量无障碍降级状态机。
 */
export function BoosterPack({
	sublabel,
	coverImageUrl,
	cards,
	winnerIndex,
	drawFlow,
	actionSignal = 0,
	deckNextSignal = 0,
	disabled = false,
	onBeatChange,
	onRemainingChange,
	onRipStart,
	onCardSlide,
	onCardFlick,
	onComplete,
}: BoosterPackProps) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const controllerRef = useRef<PackWebGLController | null>(null);
	const [webglReady, setWebglReady] = useState(true);
	const [isGrabbing, setIsGrabbing] = useState(false);

	const activePointerIdRef = useRef(-1);
	const draggingRef = useRef(false);
	const cleanupWindowDragRef = useRef<(() => void) | null>(null);
	const lastActionSignalRef = useRef(actionSignal);
	const lastDeckNextSignalRef = useRef(deckNextSignal);

	// jsdom 无 WebGL2 环境的轻量降级状态机
	const fallbackTimersRef = useRef<number[]>([]);
	const fallbackPhaseRef = useRef<"sealed" | "running" | "deck" | "done">("sealed");
	const fallbackRemainingRef = useRef(0);

	const callbacksRef = useRef({
		onBeatChange,
		onRemainingChange,
		onRipStart,
		onCardSlide,
		onCardFlick,
		onComplete,
	});
	callbacksRef.current = {
		onBeatChange,
		onRemainingChange,
		onRipStart,
		onCardSlide,
		onCardFlick,
		onComplete,
	};

	const runFallbackRip = useCallback(() => {
		if (disabled || fallbackPhaseRef.current !== "sealed") return;
		fallbackPhaseRef.current = "running";
		callbacksRef.current.onBeatChange?.("tearing");
		callbacksRef.current.onRipStart?.();

		const t1 = window.setTimeout(() => {
			callbacksRef.current.onBeatChange?.("extracting");
			callbacksRef.current.onCardSlide?.();
		}, 320);

		const t2 = window.setTimeout(() => {
			if (drawFlow === "manual" && cards.length > 1) {
				fallbackPhaseRef.current = "deck";
				fallbackRemainingRef.current = cards.length - 1;
				callbacksRef.current.onBeatChange?.("deck");
				callbacksRef.current.onRemainingChange?.(fallbackRemainingRef.current);
				return;
			}
			callbacksRef.current.onBeatChange?.("carousel");
			const t3 = window.setTimeout(() => {
				fallbackPhaseRef.current = "done";
				callbacksRef.current.onBeatChange?.("done");
				callbacksRef.current.onComplete();
			}, 900);
			fallbackTimersRef.current.push(t3);
		}, 680);

		fallbackTimersRef.current.push(t1, t2);
	}, [cards.length, disabled, drawFlow]);

	const runFallbackDeckNext = useCallback(() => {
		if (fallbackPhaseRef.current !== "deck" || fallbackRemainingRef.current <= 0) return;
		fallbackRemainingRef.current -= 1;
		callbacksRef.current.onCardFlick?.();
		callbacksRef.current.onRemainingChange?.(fallbackRemainingRef.current);
		if (fallbackRemainingRef.current <= 0) {
			fallbackPhaseRef.current = "done";
			const t = window.setTimeout(() => {
				callbacksRef.current.onBeatChange?.("done");
				callbacksRef.current.onComplete();
			}, 340);
			fallbackTimersRef.current.push(t);
		}
	}, []);

	// 初始化统一 WebGL2 3D 拆包与卡堆引擎
	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const ctrl = createPackWebGLController(canvas, {
			onBeatChange: (beat) => callbacksRef.current.onBeatChange?.(beat),
			onRipYield: () => callbacksRef.current.onRipStart?.(),
			onStripDetach: () => callbacksRef.current.onCardSlide?.(),
			onCardSlide: () => callbacksRef.current.onCardSlide?.(),
			onCardFlick: (remaining) => {
				callbacksRef.current.onRemainingChange?.(remaining);
				callbacksRef.current.onCardFlick?.();
			},
			onCarouselTick: () => callbacksRef.current.onCardFlick?.(),
			onComplete: () => callbacksRef.current.onComplete(),
		});
		if (!ctrl) {
			setWebglReady(false);
			return;
		}
		setWebglReady(true);
		controllerRef.current = ctrl;

		const syncSize = () => {
			const rect = canvas.getBoundingClientRect();
			ctrl.resize(rect.width || 720, rect.height || 540);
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

	// 同步卡包封面、身份标签与预封装卡组
	useEffect(() => {
		const ctrl = controllerRef.current;
		if (!ctrl) return;
		ctrl.setAssets(coverImageUrl, sublabel);
		ctrl.setDeck(cards, winnerIndex, drawFlow);
	}, [cards, coverImageUrl, drawFlow, sublabel, winnerIndex]);

	// 响应外部主按钮（开始抽签 / 抽出卡堆）
	useEffect(() => {
		if (actionSignal !== lastActionSignalRef.current) {
			lastActionSignalRef.current = actionSignal;
			if (actionSignal > 0 && !disabled) {
				const ctrl = controllerRef.current;
				if (ctrl) {
					const snap = ctrl.getSnapshot();
					if (snap.beat === "mouth") {
						ctrl.triggerExtract();
					} else if (snap.beat === "sealed") {
						ctrl.triggerAutoRip(drawFlow === "auto");
					}
				} else {
					runFallbackRip();
				}
			}
		}
	}, [actionSignal, disabled, drawFlow, runFallbackRip]);

	// 响应外部「翻开下一张」按钮（手动卡堆态）
	useEffect(() => {
		if (deckNextSignal !== lastDeckNextSignalRef.current) {
			lastDeckNextSignalRef.current = deckNextSignal;
			if (deckNextSignal > 0 && !disabled) {
				const ctrl = controllerRef.current;
				if (ctrl) {
					ctrl.triggerDeckNext();
				} else {
					runFallbackDeckNext();
				}
			}
		}
	}, [deckNextSignal, disabled, runFallbackDeckNext]);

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
		// 先结算手势再释放捕获，避免同步触发 lostpointercapture 误取消点击/甩牌
		finishPointer(event.type === "pointercancel");
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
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
			} else if (snap.beat === "deck") {
				ctrl.triggerDeckNext();
			} else if (snap.beat === "sealed") {
				ctrl.triggerAutoRip(drawFlow === "auto");
			}
		} else if (fallbackPhaseRef.current === "deck") {
			runFallbackDeckNext();
		} else {
			runFallbackRip();
		}
	};

	return (
		<div className="relative flex h-full w-full items-center justify-center">
			{/* 宽幅无裁剪 WebGL2 3D 舞台画布：充足的横向空间完整容纳撕拉条抛飞、3D 弧线翻切与自动 CoverFlow 立体回廊 */}
			<canvas
				ref={canvasRef}
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onPointerUp={handlePointerUp}
				onPointerCancel={handlePointerUp}
				onLostPointerCapture={handleLostPointerCapture}
				onPointerLeave={handlePointerLeave}
				className={cn(
					"h-124 w-full max-w-5xl touch-none select-none sm:h-136 lg:h-148",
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
