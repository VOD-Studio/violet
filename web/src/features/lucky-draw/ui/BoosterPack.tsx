import { cn } from "cn";
import { motion } from "motion/react";
import {
	type CSSProperties,
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { getCrumpledFoilDataUrl } from "../lib/card-scenes";

export interface BoosterPackProps {
	/** 顶部/底部身份标签（如 ROUND 01 · 8 IN POOL 或 FOR 张三）。 */
	sublabel: string;
	/** 盲包封面图片地址（支持后台自定义上传或默认封面）。 */
	coverImageUrl: string;
	/** 即将弹出卡堆的首张卡插画预览，撕开后从袋口真实顶出。 */
	peekImageUrl: string;
	/** 递增此信号可由外部「开始抽签」按钮一键触发全自动物理撕包。 */
	autoRipSignal?: number;
	/** 是否禁用撕开交互。 */
	disabled?: boolean;
	/** 撕裂瞬间触发（用于播放撕铝箔脆响）。 */
	onRipStart?: () => void;
	/** 袋身完全滑落出画、卡堆接管舞台时触发。 */
	onRipped: () => void;
}

type PackPhase = "sealed" | "auto-ripping" | "peel" | "drop";

const TEAR_COMMIT_THRESHOLD = 0.52;
const BAR_TICKS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

/**
 * 120fps 物理感铝箔盲包（悬停倾斜零 React 重渲染）：
 * - 支持外部按钮一键自动撕开、点击盲包自动撕开，也支持手滑拖拽顶部粉红封条物理撕剥；
 * - 撕开过程真实呈现褶皱银色铝箔背面卷曲飞离、袋口顶出彩虹厚边卡堆与袋身滑落出画。
 */
export function BoosterPack({
	sublabel,
	coverImageUrl,
	peekImageUrl,
	autoRipSignal = 0,
	disabled = false,
	onRipStart,
	onRipped,
}: BoosterPackProps) {
	const [phase, setPhase] = useState<PackPhase>("sealed");
	const [ripProgress, setRipProgress] = useState(0);
	const [isDragging, setIsDragging] = useState(false);
	const [foilUrl, setFoilUrl] = useState("");
	const packElRef = useRef<HTMLDivElement>(null);

	// 仅在客户端挂载后生成褶皱铝箔 Canvas Data URL，避免 SSR/CSR Hydration 不一致
	useEffect(() => {
		setFoilUrl(getCrumpledFoilDataUrl());
	}, []);
	const stripRef = useRef<HTMLDivElement>(null);
	const startXRef = useRef(0);
	const movedRef = useRef(false);
	const activePointerIdRef = useRef(-1);
	const isDraggingRef = useRef(false);
	const cleanupWindowDragRef = useRef<(() => void) | null>(null);
	const rafRef = useRef<number | null>(null);
	const timersRef = useRef<number[]>([]);
	const phaseRef = useRef<PackPhase>("sealed");
	phaseRef.current = phase;
	const lastSignalRef = useRef(autoRipSignal);

	// 悬停倾角完全走 ref + rAF 直接操作 DOM，零 React 重渲染
	const tiltRef = useRef({ rx: 0, ry: 0, trx: 0, try: 0, fx: 50, fy: 35 });

	const onRipStartRef = useRef(onRipStart);
	onRipStartRef.current = onRipStart;
	const onRippedRef = useRef(onRipped);
	onRippedRef.current = onRipped;

	useEffect(() => {
		return () => {
			cleanupWindowDragRef.current?.();
			cleanupWindowDragRef.current = null;
			if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
			for (const id of timersRef.current) window.clearTimeout(id);
		};
	}, []);

	// 120fps 轻量悬停弹簧循环（仅在 sealed 态运行）
	useEffect(() => {
		if (phase !== "sealed") {
			if (packElRef.current) {
				packElRef.current.style.transform = "rotateX(0deg) rotateY(0deg)";
			}
			return;
		}
		let id = 0;
		let prev = performance.now();
		const loop = (now: number) => {
			const dt = Math.min(0.05, Math.max(0.001, (now - prev) / 1000));
			prev = now;
			const t = tiltRef.current;
			const k = 1 - Math.exp(-13 * dt);
			t.rx += (t.trx - t.rx) * k;
			t.ry += (t.try - t.ry) * k;
			const el = packElRef.current;
			if (el) {
				el.style.transform = `rotateX(${t.rx.toFixed(2)}deg) rotateY(${t.ry.toFixed(2)}deg)`;
				el.style.setProperty("--foil-x", `${t.fx.toFixed(1)}%`);
				el.style.setProperty("--foil-y", `${t.fy.toFixed(1)}%`);
			}
			id = window.requestAnimationFrame(loop);
		};
		id = window.requestAnimationFrame(loop);
		return () => window.cancelAnimationFrame(id);
	}, [phase]);

	const commitRipSequence = useCallback(() => {
		onRipStartRef.current?.();
		setRipProgress(1);
		setIsDragging(false);
		setPhase("peel");

		const t1 = window.setTimeout(() => {
			setPhase("drop");
		}, 210);
		const t2 = window.setTimeout(() => {
			onRippedRef.current();
		}, 590);
		timersRef.current.push(t1, t2);
	}, []);

	const animateRipToEnd = useCallback(
		(fromProgress: number) => {
			if (phaseRef.current !== "sealed" || disabled) return;
			setPhase("auto-ripping");
			setIsDragging(false);

			let start: number | null = null;
			const duration = Math.max(110, Math.round((1 - fromProgress) * 290));

			const step = (now: number) => {
				if (start === null) start = now;
				const t = Math.min(1, (now - start) / duration);
				const eased = 1 - (1 - t) ** 3;
				setRipProgress(fromProgress + (1 - fromProgress) * eased);
				if (t < 1) {
					rafRef.current = window.requestAnimationFrame(step);
				} else {
					commitRipSequence();
				}
			};
			rafRef.current = window.requestAnimationFrame(step);
		},
		[commitRipSequence, disabled],
	);

	// 响应外部「开始抽签」主按钮的一键自动撕包指令
	useEffect(() => {
		if (autoRipSignal !== lastSignalRef.current) {
			lastSignalRef.current = autoRipSignal;
			if (autoRipSignal > 0 && phaseRef.current === "sealed" && !disabled) {
				animateRipToEnd(0);
			}
		}
	}, [animateRipToEnd, autoRipSignal, disabled]);

	const finishStripDrag = useCallback(
		(cancelled: boolean) => {
			if (!isDraggingRef.current) return;
			isDraggingRef.current = false;
			activePointerIdRef.current = -1;
			cleanupWindowDragRef.current?.();
			cleanupWindowDragRef.current = null;
			setIsDragging(false);
			if (phaseRef.current !== "sealed") return;
			if (!cancelled && !movedRef.current) {
				animateRipToEnd(0);
				return;
			}
			setRipProgress(0);
		},
		[animateRipToEnd],
	);

	const handleStripPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (disabled || phase !== "sealed") return;
		if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
		event.stopPropagation();
		try {
			event.currentTarget.setPointerCapture(event.pointerId);
		} catch {
			// 由 window 全局监听器兜底
		}
		startXRef.current = event.clientX;
		movedRef.current = false;
		activePointerIdRef.current = event.pointerId;
		isDraggingRef.current = true;
		setIsDragging(true);

		cleanupWindowDragRef.current?.();
		const onWinUp = (ev: PointerEvent) => {
			if (ev.pointerId === activePointerIdRef.current) finishStripDrag(false);
		};
		const onWinCancel = () => finishStripDrag(true);
		window.addEventListener("pointerup", onWinUp);
		window.addEventListener("pointercancel", onWinCancel);
		window.addEventListener("blur", onWinCancel);
		cleanupWindowDragRef.current = () => {
			window.removeEventListener("pointerup", onWinUp);
			window.removeEventListener("pointercancel", onWinCancel);
			window.removeEventListener("blur", onWinCancel);
		};
	};

	const handleStripPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!isDraggingRef.current || disabled || phase !== "sealed") return;
		if (event.pointerType === "mouse" && event.buttons === 0) {
			finishStripDrag(true);
			return;
		}
		if (event.pointerId !== activePointerIdRef.current) return;
		const width = stripRef.current?.getBoundingClientRect().width ?? 300;
		const delta = event.clientX - startXRef.current;
		if (Math.abs(delta) > 5) movedRef.current = true;
		const progress = Math.max(0, Math.min(1, Math.abs(delta) / (width * 0.82)));
		setRipProgress(progress);
		if (progress >= TEAR_COMMIT_THRESHOLD) {
			isDraggingRef.current = false;
			activePointerIdRef.current = -1;
			cleanupWindowDragRef.current?.();
			cleanupWindowDragRef.current = null;
			if (event.currentTarget.hasPointerCapture(event.pointerId)) {
				event.currentTarget.releasePointerCapture(event.pointerId);
			}
			animateRipToEnd(progress);
		}
	};

	const handleStripPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!isDraggingRef.current) return;
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
		finishStripDrag(event.type === "pointercancel");
	};

	const handleStripLostCapture = () => {
		if (isDraggingRef.current) {
			finishStripDrag(true);
		}
	};

	const handlePackPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (isDragging || phase !== "sealed" || disabled) return;
		const rect = event.currentTarget.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return;
		const px = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
		const py = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
		tiltRef.current.trx = (0.5 - py) * 14;
		tiltRef.current.try = (px - 0.5) * 16;
		tiltRef.current.fx = px * 100;
		tiltRef.current.fy = py * 100;
	};

	const handlePackPointerLeave = () => {
		tiltRef.current.trx = 0;
		tiltRef.current.try = 0;
		tiltRef.current.fx = 50;
		tiltRef.current.fy = 35;
	};

	const isInteractive = phase === "sealed" && !disabled;
	const ripPct = Math.round(ripProgress * 1000) / 10;

	const foilBgStyle: CSSProperties = foilUrl
		? {
				backgroundImage: `url(${foilUrl})`,
				backgroundSize: "cover",
				backgroundPosition: "center",
			}
		: {};

	return (
		<div className="relative flex flex-col items-center">
			<div
				ref={packElRef}
				onPointerMove={handlePackPointerMove}
				onPointerLeave={handlePackPointerLeave}
				className={cn("v-booster-pack select-none", disabled && "opacity-60")}
			>
				{/* 藏在盲包内部的全息厚边卡堆（撕开后顶出，袋身滑落后无缝留驻正中） */}
				<motion.div
					aria-hidden="true"
					initial={false}
					animate={
						phase === "drop"
							? { y: -10, scale: 1, opacity: 1 }
							: phase === "peel"
								? { y: -28, scale: 0.96, opacity: 1 }
								: { y: 12, scale: 0.93, opacity: ripProgress > 0.14 ? 1 : 0 }
					}
					transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
					className="pointer-events-none absolute inset-x-1.5 top-9 bottom-3 z-10"
				>
					<div className="v-holo-foil-edge relative h-full w-full rounded-[15px] p-[3px] shadow-soft">
						<div className="relative h-full w-full overflow-hidden rounded-[12px] bg-card">
							<img
								src={peekImageUrl}
								alt=""
								className="h-full w-full object-cover"
								draggable={false}
							/>
							<div className="v-card-sheen-lite absolute inset-0" />
						</div>
					</div>
				</motion.div>

				{/* 顶部可拖拽物理剥离的铝箔撕拉条 */}
				<div
					ref={stripRef}
					role="button"
					tabIndex={disabled ? -1 : 0}
					aria-label="向右滑动或点击撕开卡包"
					onPointerDown={handleStripPointerDown}
					onPointerMove={handleStripPointerMove}
					onPointerUp={handleStripPointerUp}
					onPointerCancel={handleStripPointerUp}
					onLostPointerCapture={handleStripLostCapture}
					onKeyDown={(event) => {
						if (event.key === "Enter" || event.key === " ") {
							event.preventDefault();
							animateRipToEnd(0);
						}
					}}
					className={cn(
						"relative z-30 h-10 w-full touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
						isInteractive && "cursor-grab active:cursor-grabbing",
					)}
				>
					{phase === "sealed" || phase === "auto-ripping" ? (
						<div
							style={{ clipPath: `inset(0 0 0 ${ripPct}%)` }}
							className="absolute inset-0 flex flex-col"
						>
							<div className="v-pack-crimp v-pack-crimp--top shrink-0" />
							<div className="v-pack-tear-band flex flex-1 items-center justify-between px-3 text-foreground">
								<span className="font-mono font-black text-xs tracking-tighter">
									&gt;&gt;&gt;
								</span>
								<span className="flex items-center gap-1.5" aria-hidden="true">
									{BAR_TICKS.map((tick) => (
										<span
											key={tick}
											className="h-2.5 w-1 rounded-[1px] bg-foreground/85"
										/>
									))}
								</span>
								<span className="font-mono font-black text-xs tracking-tighter">
									&lt;&lt;&lt;
								</span>
							</div>
						</div>
					) : null}

					{ripProgress > 0.01 && phase !== "drop" ? (
						<motion.div
							initial={false}
							animate={
								phase === "peel"
									? { x: 160, y: -64, rotate: -18, opacity: 0, scale: 0.9 }
									: {
											x: 0,
											y: -ripProgress * 8,
											rotate: -(22 + ripProgress * 14),
											opacity: 1,
											scale: 1,
										}
							}
							transition={
								phase === "peel"
									? { duration: 0.3, ease: [0.22, 1, 0.36, 1] }
									: { duration: 0 }
							}
							style={{
								left: `${ripPct}%`,
								width: `${Math.max(8, ripPct)}%`,
								transformOrigin: "0% 100%",
							}}
							className="pointer-events-none absolute top-0 flex h-10 flex-col drop-shadow-md"
						>
							<div className="v-pack-crimp v-pack-crimp--top shrink-0" />
							<div
								style={foilBgStyle}
								className="flex-1 border border-border/50 shadow-inner"
							/>
						</motion.div>
					) : null}
				</div>

				{/* 铝箔袋身（点击袋身同样可一键自动撕包） */}
				<motion.div
					initial={false}
					animate={
						phase === "drop"
							? { y: 340, opacity: 0, scale: 0.96 }
							: phase === "peel"
								? { y: 12, opacity: 1, scale: 1 }
								: { y: 0, opacity: 1, scale: 1 }
					}
					transition={
						phase === "drop"
							? { duration: 0.4, ease: [0.4, 0, 0.85, 0.35] }
							: { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
					}
					onClick={() => {
						if (isInteractive) animateRipToEnd(0);
					}}
					className={cn(
						"relative z-20 flex h-[calc(100%-2.5rem)] w-full flex-col",
						isInteractive && "cursor-pointer",
					)}
				>
					<div
						style={foilBgStyle}
						className={cn(
							"w-full overflow-hidden border-x border-border/40 transition-all duration-200",
							phase === "peel" || phase === "drop"
								? "h-4 rounded-t-xs opacity-100"
								: ripProgress > 0.05
									? "h-2 opacity-90"
									: "h-1 opacity-75",
						)}
					/>

					<div className="relative flex flex-1 flex-col overflow-hidden border-x border-border/40 bg-foreground shadow-soft">
						<img
							src={coverImageUrl}
							alt="抽签盲包封面"
							className="h-full w-full object-cover"
							draggable={false}
						/>

						<div className="v-pack-plastic-gloss absolute inset-0 z-10" />
						<div className="pointer-events-none absolute inset-y-6 left-2 z-10 w-px bg-background/35" />
						<div className="pointer-events-none absolute inset-y-6 right-2 z-10 w-px bg-background/35" />

						<div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 bg-linear-to-t from-foreground/95 via-foreground/60 to-transparent px-4 pt-12 pb-4">
							<span className="max-w-full truncate font-mono font-medium text-[11px] text-background/90 tracking-widest uppercase">
								{sublabel}
							</span>
							<div className="flex w-full items-center gap-2.5">
								<span className="h-px flex-1 bg-background/45" />
								<div className="relative flex size-11 items-center justify-center rounded-full border-2 border-affection bg-foreground shadow-md">
									<svg
										viewBox="0 0 40 40"
										className="size-8 text-background"
										fill="none"
										aria-hidden="true"
									>
										<circle
											cx="20"
											cy="20"
											r="15"
											stroke="currentColor"
											strokeOpacity="0.45"
											strokeWidth="1.2"
											strokeDasharray="2 3"
										/>
										<path
											d="M20 7 L23.5 16.5 L33 20 L23.5 23.5 L20 33 L16.5 23.5 L7 20 L16.5 16.5 Z"
											fill="currentColor"
										/>
									</svg>
								</div>
								<span className="h-px flex-1 bg-background/45" />
							</div>
						</div>
					</div>

					<div className="h-1.5 w-full bg-affection/85" />
					<div className="v-pack-crimp v-pack-crimp--bottom shrink-0" />
				</motion.div>
			</div>

			<div className="v-stage-floor-shadow mt-5 h-4 w-64 rounded-full" />
		</div>
	);
}
