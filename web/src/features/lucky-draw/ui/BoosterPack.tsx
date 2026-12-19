import { cn } from "cn";
import { motion } from "motion/react";
import {
	type CSSProperties,
	type PointerEvent as ReactPointerEvent,
	useEffect,
	useRef,
	useState,
} from "react";

export interface BoosterPackProps {
	/** 封面主标（例如 LUCKY PACK / 专属盲包）。 */
	label: string;
	/** 封面副标（如当前成员名或本轮轮次）。 */
	sublabel: string;
	/** 底部徽章编号（如 01 / 08）。 */
	serialText: string;
	/** 是否禁用撕开交互。 */
	disabled?: boolean;
	/** 撕开动作完成后回调（触发弹出卡堆）。 */
	onRipped: () => void;
}

const TEAR_THRESHOLD = 0.52;

/**
 * 收藏级铝箔抽卡盲包：支持横向拖拽撕开顶部锯齿撕拉条，或轻点撕拉条一键自动撕开。
 */
export function BoosterPack({
	label,
	sublabel,
	serialText,
	disabled = false,
	onRipped,
}: BoosterPackProps) {
	const [ripProgress, setRipProgress] = useState(0);
	const [isDragging, setIsDragging] = useState(false);
	const [isRippingOut, setIsRippingOut] = useState(false);
	const [tilt, setTilt] = useState({ rx: 0, ry: 0, fx: 50, fy: 35 });

	const stripRef = useRef<HTMLDivElement>(null);
	const dragStartXRef = useRef(0);
	const draggedRef = useRef(false);
	const ripTimerRef = useRef<number | null>(null);

	useEffect(() => {
		return () => {
			if (ripTimerRef.current !== null) {
				window.clearTimeout(ripTimerRef.current);
			}
		};
	}, []);

	const triggerCompleteRip = () => {
		if (isRippingOut || disabled) return;
		setRipProgress(1);
		setIsDragging(false);
		setIsRippingOut(true);
		ripTimerRef.current = window.setTimeout(() => {
			onRipped();
		}, 340);
	};

	const handleStripPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (disabled || isRippingOut) return;
		event.stopPropagation();
		event.currentTarget.setPointerCapture(event.pointerId);
		dragStartXRef.current = event.clientX;
		draggedRef.current = false;
		setIsDragging(true);
	};

	const handleStripPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!isDragging || disabled || isRippingOut) return;
		const width = stripRef.current?.getBoundingClientRect().width ?? 260;
		const delta = Math.abs(event.clientX - dragStartXRef.current);
		if (delta > 6) draggedRef.current = true;
		const progress = Math.max(0, Math.min(1, delta / (width * 0.72)));
		setRipProgress(progress);
		if (progress >= TEAR_THRESHOLD) {
			triggerCompleteRip();
		}
	};

	const handleStripPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!isDragging) return;
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
		setIsDragging(false);
		if (isRippingOut) return;
		// 未拖动而是直接点击撕拉条时，执行顺滑的一键自动撕开
		if (!draggedRef.current) {
			triggerCompleteRip();
			return;
		}
		setRipProgress(0);
	};

	const handleBodyPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (isDragging || isRippingOut || disabled) return;
		const rect = event.currentTarget.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return;
		const px = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
		const py = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
		setTilt({
			rx: (0.5 - py) * 12,
			ry: (px - 0.5) * 14,
			fx: Math.round(px * 100),
			fy: Math.round(py * 100),
		});
	};

	const handleBodyPointerLeave = () => {
		setTilt({ rx: 0, ry: 0, fx: 50, fy: 35 });
	};

	const packStyle: CSSProperties = {
		transform: isRippingOut
			? "translateY(14px) scale(0.97)"
			: `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`,
		"--foil-x": `${tilt.fx}%`,
		"--foil-y": `${tilt.fy}%`,
	} as CSSProperties;

	const coverGradient: CSSProperties = {
		background: `
			radial-gradient(circle at 30% 24%, color-mix(in oklch, var(--category-1) 36%, transparent) 0%, transparent 58%),
			radial-gradient(circle at 76% 74%, color-mix(in oklch, var(--category-4) 36%, transparent) 0%, transparent 56%),
			linear-gradient(165deg, color-mix(in oklch, var(--foreground) 88%, var(--primary) 12%), color-mix(in oklch, var(--foreground) 94%, var(--background) 6%))
		`,
	};

	return (
		<div className="flex flex-col items-center">
			<div
				style={packStyle}
				onPointerMove={handleBodyPointerMove}
				onPointerLeave={handleBodyPointerLeave}
				className={cn(
					"v-booster-pack flex flex-col select-none",
					isDragging && "v-booster-pack--dragging",
					disabled && "opacity-60",
				)}
			>
				{/* 顶部可撕拉封条 */}
				<motion.div
					ref={stripRef}
					role="button"
					tabIndex={disabled ? -1 : 0}
					aria-label="向右滑动或点击撕开卡包"
					onPointerDown={handleStripPointerDown}
					onPointerMove={handleStripPointerMove}
					onPointerUp={handleStripPointerUp}
					onPointerCancel={handleStripPointerUp}
					onKeyDown={(event) => {
						if (event.key === "Enter" || event.key === " ") {
							event.preventDefault();
							triggerCompleteRip();
						}
					}}
					animate={
						isRippingOut
							? { x: 160, y: -42, rotate: 16, opacity: 0 }
							: {
									x: ripProgress * 64,
									y: -ripProgress * 10,
									rotate: ripProgress * 6,
									opacity: 1,
								}
					}
					transition={
						isRippingOut
							? { duration: 0.34, ease: [0.22, 1, 0.36, 1] }
							: { duration: 0.08 }
					}
					className={cn(
						"relative z-20 flex flex-col touch-none rounded-t-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
						!disabled && !isRippingOut && "cursor-grab active:cursor-grabbing",
					)}
				>
					<div className="v-pack-crimp v-pack-crimp--top" />
					<div className="relative flex h-9 items-center justify-between overflow-hidden border-y border-border/50 bg-primary px-3 text-primary-foreground">
						<span className="font-mono font-bold text-xs tracking-tighter">
							&gt;&gt;&gt;
						</span>
						<span className="font-mono font-semibold text-[10px] tracking-[0.22em]">
							{isDragging ? "RIPPING..." : "SLIDE TO RIP"}
						</span>
						<span className="font-mono font-bold text-xs tracking-tighter">
							&lt;&lt;&lt;
						</span>
					</div>
				</motion.div>

				{/* 撕裂瞬间的全息卡边微露缝隙 */}
				<div className="relative z-10 h-1.5 w-full overflow-hidden bg-background/20">
					<div
						className="v-holo-border h-full transition-all duration-100"
						style={{ width: `${Math.round(ripProgress * 100)}%` }}
					/>
				</div>

				{/* 卡包袋身 */}
				<motion.div
					animate={isRippingOut ? { y: 18, opacity: 0.25 } : { y: 0, opacity: 1 }}
					transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
					className="relative flex flex-1 flex-col overflow-hidden border-x border-border/60 shadow-soft"
					style={coverGradient}
				>
					{/* 侧边竖向刻度线装饰 */}
					<div className="pointer-events-none absolute inset-y-4 left-2.5 w-px bg-background/20" />
					<div className="pointer-events-none absolute inset-y-4 right-2.5 w-px bg-background/20" />

					{/* 内部主体视觉 */}
					<div className="relative z-10 flex flex-1 flex-col items-center justify-between px-5 py-6 text-center text-background">
						<div className="flex flex-col items-center gap-1">
							<span className="rounded-full border border-background/25 bg-background/10 px-2.5 py-0.5 font-mono text-[10px] tracking-[0.2em] text-background/90">
								FOIL BOOSTER
							</span>
							<p className="mt-1 font-semibold text-xl tracking-tight text-background">
								{label}
							</p>
						</div>

						{/* 中央星芒徽章 */}
						<div className="relative flex size-32 items-center justify-center">
							<svg
								viewBox="0 0 140 140"
								className="size-32 text-background/90"
								fill="none"
								aria-hidden="true"
							>
								<circle
									cx="70"
									cy="70"
									r="62"
									stroke="currentColor"
									strokeOpacity="0.28"
									strokeWidth="1.2"
									strokeDasharray="3 5"
								/>
								<circle
									cx="70"
									cy="70"
									r="48"
									stroke="currentColor"
									strokeOpacity="0.45"
									strokeWidth="1.2"
								/>
								<path
									d="M70 14 L82 58 L126 70 L82 82 L70 126 L58 82 L14 70 L58 58 Z"
									fill="currentColor"
									fillOpacity="0.18"
									stroke="currentColor"
									strokeWidth="1.5"
								/>
								<circle cx="70" cy="70" r="10" fill="currentColor" />
							</svg>
						</div>

						{/* 底部身份铭牌 */}
						<div className="flex w-full flex-col items-center gap-2">
							<p className="max-w-full truncate font-medium text-sm text-background/95">
								{sublabel}
							</p>
							<div className="flex w-full items-center gap-2">
								<span className="h-px flex-1 bg-background/25" />
								<span className="flex size-8 items-center justify-center rounded-full border border-primary bg-background/15 font-mono font-semibold text-[11px] text-background tabular-nums">
									{serialText}
								</span>
								<span className="h-px flex-1 bg-background/25" />
							</div>
						</div>
					</div>

					{/* 铝箔高光层 */}
					<div className="v-pack-foil-sheen absolute inset-0 z-20" />
				</motion.div>

				{/* 底部铝箔锯齿封边 */}
				<motion.div
					animate={isRippingOut ? { y: 18, opacity: 0.25 } : { y: 0, opacity: 1 }}
					transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
					className="v-pack-crimp v-pack-crimp--bottom"
				/>
			</div>

			{/* 固定地面悬浮投影 */}
			<div className="v-stage-floor-shadow mt-3 h-4 w-56 rounded-full" />
		</div>
	);
}
