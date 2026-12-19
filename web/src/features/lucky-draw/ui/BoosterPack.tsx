import { cn } from "cn";
import { motion } from "motion/react";
import {
	type CSSProperties,
	type PointerEvent as ReactPointerEvent,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { getCrumpledFoilDataUrl } from "../lib/card-scenes";

export interface BoosterPackProps {
	/** 顶部/底部身份标签（如「第 01 轮」或「专属盲包 · 张三」）。 */
	sublabel: string;
	/** 盲包封面图片地址（支持后台自定义上传或默认封面）。 */
	coverImageUrl: string;
	/** 即将弹出卡堆的首张卡插画预览，撕开后从袋口真实顶出。 */
	peekImageUrl: string;
	/** 是否禁用撕开交互。 */
	disabled?: boolean;
	/** 撕裂瞬间触发（用于即时播放撕铝箔脆响）。 */
	onRipStart?: () => void;
	/** 袋身完全滑落出画、卡堆接管舞台时触发。 */
	onRipped: () => void;
}

type PackPhase = "sealed" | "auto-ripping" | "peel" | "drop";

const TEAR_COMMIT_THRESHOLD = 0.56;
const BAR_TICKS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

/**
 * 物理感铝箔盲包：
 * 1) 拖拽/点击顶部封条，从左到右真实剥离并向右上翻折出褶皱银色铝箔背面；
 * 2) 撕断后银箔条飞离、袋口露出银箔内壁并顶出彩虹厚边卡堆；
 * 3) 铝箔袋身向下滑落出画，卡堆悬停正中无缝交接给 3D 卡堆舞台。
 */
export function BoosterPack({
	sublabel,
	coverImageUrl,
	peekImageUrl,
	disabled = false,
	onRipStart,
	onRipped,
}: BoosterPackProps) {
	const [phase, setPhase] = useState<PackPhase>("sealed");
	const [ripProgress, setRipProgress] = useState(0);
	const [isDragging, setIsDragging] = useState(false);
	const [tilt, setTilt] = useState({ rx: 0, ry: 0, fx: 50, fy: 35 });

	const foilUrl = useMemo(() => getCrumpledFoilDataUrl(), []);
	const stripRef = useRef<HTMLDivElement>(null);
	const startXRef = useRef(0);
	const movedRef = useRef(false);
	const rafRef = useRef<number | null>(null);
	const timersRef = useRef<number[]>([]);

	useEffect(() => {
		return () => {
			if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
			for (const id of timersRef.current) window.clearTimeout(id);
		};
	}, []);

	const commitRipSequence = () => {
		onRipStart?.();
		setRipProgress(1);
		setIsDragging(false);
		setPhase("peel");

		const t1 = window.setTimeout(() => {
			setPhase("drop");
		}, 260);
		const t2 = window.setTimeout(() => {
			onRipped();
		}, 720);
		timersRef.current.push(t1, t2);
	};

	/** 点击封条或拖动超阈值后，顺滑把剩余撕裂进度从当前值拉到 100% 再进入飞条/滑落阶段。 */
	const animateRipToEnd = (fromProgress: number) => {
		if (phase !== "sealed" || disabled) return;
		setPhase("auto-ripping");
		setIsDragging(false);

		const start = performance.now();
		const duration = Math.max(120, Math.round((1 - fromProgress) * 320));

		const step = (now: number) => {
			const t = Math.min(1, (now - start) / duration);
			// easeOutCubic
			const eased = 1 - (1 - t) ** 3;
			const next = fromProgress + (1 - fromProgress) * eased;
			setRipProgress(next);
			if (t < 1) {
				rafRef.current = window.requestAnimationFrame(step);
			} else {
				commitRipSequence();
			}
		};

		rafRef.current = window.requestAnimationFrame(step);
	};

	const handleStripPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (disabled || phase !== "sealed") return;
		event.stopPropagation();
		event.currentTarget.setPointerCapture(event.pointerId);
		startXRef.current = event.clientX;
		movedRef.current = false;
		setIsDragging(true);
	};

	const handleStripPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!isDragging || disabled || phase !== "sealed") return;
		const width = stripRef.current?.getBoundingClientRect().width ?? 272;
		const delta = event.clientX - startXRef.current;
		if (Math.abs(delta) > 5) movedRef.current = true;
		// 支持主要向右撕，同时兼容向左拉动
		const progress = Math.max(0, Math.min(1, Math.abs(delta) / (width * 0.85)));
		setRipProgress(progress);
		if (progress >= TEAR_COMMIT_THRESHOLD) {
			if (event.currentTarget.hasPointerCapture(event.pointerId)) {
				event.currentTarget.releasePointerCapture(event.pointerId);
			}
			animateRipToEnd(progress);
		}
	};

	const handleStripPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!isDragging) return;
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
		setIsDragging(false);
		if (phase !== "sealed") return;
		if (!movedRef.current) {
			// 直接轻点封条：自动演绎从左到右完整物理撕剥动画
			animateRipToEnd(0);
			return;
		}
		setRipProgress(0);
	};

	const handlePackPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (isDragging || phase !== "sealed" || disabled) return;
		const rect = event.currentTarget.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return;
		const px = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
		const py = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
		setTilt({
			rx: (0.5 - py) * 14,
			ry: (px - 0.5) * 16,
			fx: Math.round(px * 100),
			fy: Math.round(py * 100),
		});
	};

	const handlePackPointerLeave = () => {
		setTilt({ rx: 0, ry: 0, fx: 50, fy: 35 });
	};

	const isInteractive = phase === "sealed" && !disabled;
	const ripPct = Math.round(ripProgress * 1000) / 10;

	const packTransformStyle: CSSProperties = {
		transform:
			phase === "sealed"
				? `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`
				: "rotateX(0deg) rotateY(0deg)",
		transition: isDragging ? "none" : "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
		"--foil-x": `${tilt.fx}%`,
		"--foil-y": `${tilt.fy}%`,
	} as CSSProperties;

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
				style={packTransformStyle}
				onPointerMove={handlePackPointerMove}
				onPointerLeave={handlePackPointerLeave}
				className={cn("v-booster-pack select-none", disabled && "opacity-60")}
			>
				{/* —— 藏在盲包内部的全息厚边卡堆（撕开后向上顶出，袋身滑落后留驻中央） —— */}
				<motion.div
					aria-hidden="true"
					initial={false}
					animate={
						phase === "drop"
							? { y: -14, scale: 1, opacity: 1 }
							: phase === "peel"
								? { y: -28, scale: 0.96, opacity: 1 }
								: { y: 12, scale: 0.93, opacity: ripProgress > 0.15 ? 1 : 0 }
					}
					transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
					className="pointer-events-none absolute inset-x-1.5 top-9 bottom-3 z-10"
				>
					{/* 顶层厚卡彩虹全息上沿 */}
					<div className="v-holo-foil-edge relative h-full w-full rounded-[15px] p-[3px] shadow-soft">
						<div className="relative h-full w-full overflow-hidden rounded-[12px] bg-card">
							<img
								src={peekImageUrl}
								alt=""
								className="h-full w-full object-cover"
								draggable={false}
							/>
							<div className="v-card-prismatic-sheen absolute inset-0" />
						</div>
					</div>
				</motion.div>

				{/* —— 顶部可物理剥离的铝箔撕拉条 —— */}
				<div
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
							animateRipToEnd(0);
						}
					}}
					className={cn(
						"relative z-30 h-10 w-full touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
						isInteractive && "cursor-grab active:cursor-grabbing",
					)}
				>
					{/* 1) 尚未撕开的右侧封条：沿 ripPct 从左往右实时缩短 */}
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

					{/* 2) 已经撕开的左半截：真实翻折成皱褶银色铝箔背面，沿裂口向右上翘起卷曲并最终飞离 */}
					{ripProgress > 0.01 && phase !== "drop" ? (
						<motion.div
							initial={false}
							animate={
								phase === "peel"
									? {
											x: 150,
											y: -62,
											rotate: -18,
											opacity: 0,
											scale: 0.92,
										}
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
									? { duration: 0.34, ease: [0.22, 1, 0.36, 1] }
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

				{/* —— 铝箔袋身（撕裂后露出银箔袋口内壁，紧接着整体向下滑落出画） —— */}
				<motion.div
					initial={false}
					animate={
						phase === "drop"
							? { y: 310, opacity: 0, scale: 0.96 }
							: phase === "peel"
								? { y: 12, opacity: 1, scale: 1 }
								: { y: 0, opacity: 1, scale: 1 }
					}
					transition={
						phase === "drop"
							? { duration: 0.48, ease: [0.4, 0, 0.85, 0.35] }
							: { duration: 0.26, ease: [0.22, 1, 0.36, 1] }
					}
					className="relative z-20 flex h-[calc(100%-2.5rem)] w-full flex-col"
				>
					{/* 撕开后露出的皱褶银色铝箔内壁袋口 */}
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

					{/* 满幅高颜值插画袋身 + 塑料金属光泽鼓包 */}
					<div className="relative flex flex-1 flex-col overflow-hidden border-x border-border/40 bg-foreground shadow-soft">
						<img
							src={coverImageUrl}
							alt="抽签盲包封面"
							className="h-full w-full object-cover"
							draggable={false}
						/>

						{/* 铝箔包装立体鼓包反光与折痕光泽 */}
						<div className="v-pack-plastic-gloss absolute inset-0 z-10" />

						{/* 侧边细工业刻度线 */}
						<div className="pointer-events-none absolute inset-y-6 left-2 z-10 w-px bg-background/35" />
						<div className="pointer-events-none absolute inset-y-6 right-2 z-10 w-px bg-background/35" />

						{/* 底部身份标与表盘星芒圆徽标（呼应参考视频第 1 帧底部设计） */}
						<div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 bg-linear-to-t from-foreground/95 via-foreground/60 to-transparent px-4 pt-10 pb-3.5">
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

					{/* 底部高对比压纹与锯齿封边 */}
					<div className="h-1.5 w-full bg-affection/85" />
					<div className="v-pack-crimp v-pack-crimp--bottom shrink-0" />
				</motion.div>
			</div>

			{/* 柔和地面悬浮影 */}
			<div className="v-stage-floor-shadow mt-4 h-4 w-56 rounded-full" />
		</div>
	);
}
