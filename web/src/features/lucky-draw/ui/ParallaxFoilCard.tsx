import { cn } from "cn";
import { type CSSProperties, type PointerEvent as ReactPointerEvent, useState } from "react";

export interface ParallaxFoilCardProps {
	/** 卡牌主标题（如成员姓名、配对目标或签文）。 */
	title: string;
	/** 卡牌顶部标签（如 PREVIEW / SSR / PAIRING / LOT）。 */
	badge: string;
	/** 副标题说明（如「第 1 轮抽签结果」或「张三 抽到了」）。 */
	subtitle?: string;
	/** 卡牌编号（如 01）。 */
	serial: string;
	/** 决定底纹与几何艺术图腾的索引（0..N）。 */
	artworkSeed: number;
	/** 是否装入收藏级透明评级保护壳（Graded Slab）。 */
	graded?: boolean;
	/** 评级壳顶栏右侧铭文（如 ROUND #01）。 */
	gradeCaption?: string;
	/** 是否高亮为焦点/压轴卡。 */
	highlight?: boolean;
	/** 是否允许指针 3D 视差倾斜交互。 */
	interactive?: boolean;
	className?: string;
}

const ARTWORK_PALETTES = [
	{
		a: "var(--category-1)",
		b: "var(--category-2)",
		c: "var(--primary)",
	},
	{
		a: "var(--category-3)",
		b: "var(--category-4)",
		c: "var(--category-2)",
	},
	{
		a: "var(--category-5)",
		b: "var(--category-1)",
		c: "var(--category-6)",
	},
	{
		a: "var(--category-2)",
		b: "var(--category-6)",
		c: "var(--primary)",
	},
	{
		a: "var(--category-4)",
		b: "var(--category-5)",
		c: "var(--category-1)",
	},
	{
		a: "var(--category-6)",
		b: "var(--category-3)",
		c: "var(--category-2)",
	},
] as const;

const GRADE_STARS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/** 中景视差几何图腾：按 seed 确定性切换 6 种潮流集换卡视觉纹章。 */
function CardEmblem({ seed }: { seed: number }) {
	const variant = Math.abs(seed) % 6;
	return (
		<svg
			viewBox="0 0 220 220"
			className="size-44 text-foreground/85"
			fill="none"
			aria-hidden="true"
		>
			{/* 外圈刻度环 */}
			<circle
				cx="110"
				cy="110"
				r="92"
				stroke="currentColor"
				strokeOpacity="0.22"
				strokeWidth="1.2"
				strokeDasharray="4 6"
			/>
			<circle
				cx="110"
				cy="110"
				r="74"
				stroke="currentColor"
				strokeOpacity="0.34"
				strokeWidth="1.2"
			/>

			{variant === 0 ? (
				<>
					{/* 星芒罗盘 */}
					<path
						d="M110 24 L126 94 L196 110 L126 126 L110 196 L94 126 L24 110 L94 94 Z"
						fill="currentColor"
						fillOpacity="0.16"
						stroke="currentColor"
						strokeWidth="1.6"
					/>
					<circle cx="110" cy="110" r="24" stroke="currentColor" strokeWidth="1.8" />
					<circle cx="110" cy="110" r="7" fill="currentColor" />
				</>
			) : variant === 1 ? (
				<>
					{/* 双轨行星环 */}
					<ellipse
						cx="110"
						cy="110"
						rx="82"
						ry="34"
						transform="rotate(-26 110 110)"
						stroke="currentColor"
						strokeWidth="1.6"
					/>
					<ellipse
						cx="110"
						cy="110"
						rx="82"
						ry="34"
						transform="rotate(26 110 110)"
						stroke="currentColor"
						strokeOpacity="0.55"
						strokeWidth="1.4"
					/>
					<circle
						cx="110"
						cy="110"
						r="34"
						fill="currentColor"
						fillOpacity="0.16"
						stroke="currentColor"
						strokeWidth="1.6"
					/>
				</>
			) : variant === 2 ? (
				<>
					{/* 棱镜六芒 */}
					<polygon
						points="110,30 180,150 40,150"
						fill="currentColor"
						fillOpacity="0.12"
						stroke="currentColor"
						strokeWidth="1.6"
					/>
					<polygon
						points="110,190 40,70 180,70"
						fill="currentColor"
						fillOpacity="0.12"
						stroke="currentColor"
						strokeOpacity="0.65"
						strokeWidth="1.4"
					/>
				</>
			) : variant === 3 ? (
				<>
					{/* 赛博菱格矩阵 */}
					<rect
						x="54"
						y="54"
						width="112"
						height="112"
						rx="18"
						transform="rotate(45 110 110)"
						fill="currentColor"
						fillOpacity="0.14"
						stroke="currentColor"
						strokeWidth="1.6"
					/>
					<rect
						x="74"
						y="74"
						width="72"
						height="72"
						rx="10"
						stroke="currentColor"
						strokeWidth="1.6"
					/>
					<circle cx="110" cy="110" r="14" fill="currentColor" fillOpacity="0.35" />
				</>
			) : variant === 4 ? (
				<>
					{/* 涟漪波环 */}
					<circle cx="110" cy="110" r="56" stroke="currentColor" strokeWidth="1.5" />
					<circle
						cx="110"
						cy="110"
						r="38"
						fill="currentColor"
						fillOpacity="0.15"
						stroke="currentColor"
						strokeWidth="1.6"
					/>
					<path
						d="M38 110 H182 M110 38 V182"
						stroke="currentColor"
						strokeOpacity="0.45"
						strokeWidth="1.2"
					/>
				</>
			) : (
				<>
					{/* 双月日蚀 */}
					<circle
						cx="110"
						cy="110"
						r="52"
						fill="currentColor"
						fillOpacity="0.18"
						stroke="currentColor"
						strokeWidth="1.6"
					/>
					<path
						d="M132 62 A52 52 0 1 0 132 158 A40 40 0 1 1 132 62 Z"
						fill="currentColor"
						fillOpacity="0.32"
					/>
				</>
			)}
		</svg>
	);
}

/**
 * 3D 视差全息卡牌：支持多景深倾斜、流动彩虹镭射反光与收藏级透明评级壳（Graded Slab）装裱。
 */
export function ParallaxFoilCard({
	title,
	badge,
	subtitle,
	serial,
	artworkSeed,
	graded = false,
	gradeCaption = "CERTIFIED",
	highlight = false,
	interactive = true,
	className,
}: ParallaxFoilCardProps) {
	const [tilt, setTilt] = useState({ rx: 0, ry: 0, fx: 50, fy: 35, active: false });
	const palette = ARTWORK_PALETTES[Math.abs(artworkSeed) % ARTWORK_PALETTES.length];

	const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!interactive) return;
		const rect = event.currentTarget.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return;
		const px = (event.clientX - rect.left) / rect.width;
		const py = (event.clientY - rect.top) / rect.height;
		const clampedX = Math.max(0, Math.min(1, px));
		const clampedY = Math.max(0, Math.min(1, py));
		setTilt({
			rx: (0.5 - clampedY) * 20,
			ry: (clampedX - 0.5) * 24,
			fx: Math.round(clampedX * 100),
			fy: Math.round(clampedY * 100),
			active: true,
		});
	};

	const handlePointerLeave = () => {
		setTilt({ rx: 0, ry: 0, fx: 50, fy: 35, active: false });
	};

	const transformStyle: CSSProperties = {
		transform: `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`,
		transition: tilt.active
			? "transform 60ms linear"
			: "transform 420ms cubic-bezier(0.22, 1, 0.36, 1)",
		"--foil-x": `${tilt.fx}%`,
		"--foil-y": `${tilt.fy}%`,
	} as CSSProperties;

	const bgStyle: CSSProperties = {
		background: `
			radial-gradient(circle at 22% 18%, color-mix(in oklch, ${palette.a} 42%, transparent) 0%, transparent 58%),
			radial-gradient(circle at 82% 78%, color-mix(in oklch, ${palette.b} 40%, transparent) 0%, transparent 60%),
			radial-gradient(circle at 52% 46%, color-mix(in oklch, ${palette.c} 22%, transparent) 0%, transparent 62%),
			linear-gradient(160deg, color-mix(in oklch, var(--card) 92%, ${palette.a} 8%), color-mix(in oklch, var(--muted) 72%, ${palette.b} 28%))
		`,
	};

	const innerCard = (
		<div
			className={cn(
				"v-holo-border relative h-full w-full rounded-2xl p-[3px]",
				highlight && "shadow-soft",
			)}
		>
			<div
				style={bgStyle}
				className="relative flex h-full w-full flex-col justify-between overflow-hidden rounded-[13px] border border-border/50 p-4 text-left select-none"
			>
				{/* 背景网格微纹 */}
				<div
					className="v-parallax-layer-bg pointer-events-none absolute inset-0 opacity-25"
					style={{
						backgroundImage:
							"radial-gradient(color-mix(in oklch, var(--foreground) 32%, transparent) 1px, transparent 1px)",
						backgroundSize: "14px 14px",
					}}
				/>

				{/* 中景视差几何艺术图腾 */}
				<div className="v-parallax-layer-mid pointer-events-none absolute inset-0 flex items-center justify-center">
					<CardEmblem seed={artworkSeed} />
				</div>

				{/* 前景顶栏：编号与稀有度徽章 */}
				<div className="v-parallax-layer-fg relative z-10 flex items-center justify-between gap-2">
					<span className="rounded-full border border-border/70 bg-card/85 px-2.5 py-0.5 font-mono font-semibold text-foreground text-xs tracking-wider tabular-nums backdrop-blur-xs">
						#{serial}
					</span>
					<span
						className={cn(
							"rounded-full px-2.5 py-0.5 font-mono font-semibold text-[11px] tracking-wider",
							highlight
								? "bg-primary text-primary-foreground"
								: "border border-border/70 bg-card/85 text-foreground backdrop-blur-xs",
						)}
					>
						{badge}
					</span>
				</div>

				{/* 前景底部铭牌：主名称与副说明 */}
				<div className="v-parallax-layer-fg relative z-10 mt-auto rounded-xl border border-border/65 bg-card/82 px-3.5 py-3 backdrop-blur-md">
					{subtitle ? (
						<p className="mb-0.5 truncate font-medium text-muted-foreground text-xs">
							{subtitle}
						</p>
					) : null}
					<p
						className={cn(
							"line-clamp-2 font-semibold text-2xl leading-tight tracking-tight",
							highlight ? "text-primary" : "text-foreground",
						)}
						title={title}
					>
						{title}
					</p>
					<div className="mt-2 flex items-center justify-between border-t border-border/60 pt-1.5 font-mono text-[10px] text-muted-foreground tracking-widest">
						<span>PARALLAX FOIL</span>
						<span>{highlight ? "GEM MT 10" : "SERIES 01"}</span>
					</div>
				</div>

				{/* 全息彩虹镀膜反光层 */}
				<div className="v-parallax-layer-foil absolute inset-0 z-20 rounded-[13px]" />
			</div>
		</div>
	);

	if (graded) {
		return (
			<div
				onPointerMove={handlePointerMove}
				onPointerLeave={handlePointerLeave}
				style={transformStyle}
				className={cn(
					"v-parallax-card v-graded-slab flex h-108 w-74 flex-col gap-2.5 rounded-2xl border border-border p-3",
					className,
				)}
			>
				{/* 收藏级评级铭牌标头 */}
				<div className="v-parallax-layer-fg flex h-11 shrink-0 items-center justify-between gap-2 rounded-xl bg-foreground px-3 text-background">
					<div className="flex items-center gap-0.5" aria-hidden="true">
						{GRADE_STARS.map((star) => (
							<span
								key={star}
								className={cn(
									"text-[11px] leading-none",
									star === 0 || star === GRADE_STARS.length - 1
										? "text-primary"
										: "text-background/90",
								)}
							>
								✦
							</span>
						))}
					</div>
					<span className="font-mono font-semibold text-[10px] text-background/85 tracking-widest">
						{gradeCaption}
					</span>
				</div>

				{/* 嵌在保护壳里的 3D 视差全息卡 */}
				<div className="min-h-0 flex-1">{innerCard}</div>
			</div>
		);
	}

	return (
		<div
			onPointerMove={handlePointerMove}
			onPointerLeave={handlePointerLeave}
			style={transformStyle}
			className={cn("v-parallax-card h-96 w-68 rounded-2xl shadow-soft", className)}
		>
			{innerCard}
		</div>
	);
}
