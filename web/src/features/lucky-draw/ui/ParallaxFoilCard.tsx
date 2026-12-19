import { cn } from "cn";
import { type CSSProperties, type PointerEvent as ReactPointerEvent, useState } from "react";

export interface ParallaxFoilCardProps {
	/** 卡牌主标题（如成员姓名、配对目标或签文）。 */
	title: string;
	/** 卡牌角标（如 SELECTED · SSR / CARD 1/4 / PAIRING）。 */
	badge: string;
	/** 副标题说明（如「第 1 轮抽中」或「张三 抽到了」）。 */
	subtitle?: string;
	/** 卡牌编号（如 01）。 */
	serial: string;
	/** 卡牌高清插画地址（来自成员专属图、自定义图池或内置图包）。 */
	imageUrl: string;
	/** 是否装入收藏级立体亚克力评级保护壳（Graded Slab）。 */
	graded?: boolean;
	/** 评级壳右侧简短铭文（如 #01）。 */
	gradeCaption?: string;
	/** 是否高亮为压轴/焦点卡。 */
	highlight?: boolean;
	/** 是否放大展示（点击细看模式）。 */
	zoomed?: boolean;
	/** 是否允许指针 3D 视差倾斜交互。 */
	interactive?: boolean;
	className?: string;
}

const CARD_THICKNESS_LAYERS = [-1, -2, -3, -4, -5, -6] as const;
const SLAB_THICKNESS_LAYERS = [-1.5, -3, -4.5, -6, -7.5, -9, -10.5, -12] as const;
const GRADE_DIAMONDS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/**
 * 真 3D 视差全息收藏卡：
 * - 6 层 translateZ 彩虹金属厚边侧壁，大角度旋转展现真实实体厚度；
 * - 视窗内 116% 满幅潮流插画反向景深平移 + 前景铭牌同向错位，形成立体视窗景深；
 * - 动态流动的全息彩虹拉丝镀膜；
 * - graded 态自动装入带 12px 立体厚度边壁与 10 颗菱形宝石铭牌的 3D 亚克力评级壳。
 */
export function ParallaxFoilCard({
	title,
	badge,
	subtitle,
	serial,
	imageUrl,
	graded = false,
	gradeCaption = "10",
	highlight = false,
	zoomed = false,
	interactive = true,
	className,
}: ParallaxFoilCardProps) {
	const [tilt, setTilt] = useState({ rx: 0, ry: 0, fx: 50, fy: 35, active: false });

	const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!interactive) return;
		const rect = event.currentTarget.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return;
		const px = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
		const py = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
		const maxAngleX = zoomed || graded ? 24 : 20;
		const maxAngleY = zoomed || graded ? 28 : 24;
		setTilt({
			rx: (0.5 - py) * maxAngleX,
			ry: (px - 0.5) * maxAngleY,
			fx: Math.round(px * 100),
			fy: Math.round(py * 100),
			active: true,
		});
	};

	const handlePointerLeave = () => {
		setTilt({ rx: 0, ry: 0, fx: 50, fy: 35, active: false });
	};

	const holoAngle = Math.round(125 + tilt.ry * 3.4 - tilt.rx * 1.6);
	const sheenOpacity = tilt.active ? 0.72 : 0.34;

	const cardVarsStyle: CSSProperties = {
		"--foil-x": `${tilt.fx}%`,
		"--foil-y": `${tilt.fy}%`,
		"--holo-angle": `${holoAngle}deg`,
		"--sheen-opacity": sheenOpacity,
	} as CSSProperties;

	const outerTransformStyle: CSSProperties = {
		...cardVarsStyle,
		transform: `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) scale(${zoomed ? 1.12 : 1})`,
		transition: tilt.active
			? "transform 55ms linear"
			: "transform 480ms cubic-bezier(0.22, 1, 0.36, 1)",
	};

	// 深层插画反向景深位移（窗口视差核心：画面沉在框内，倾斜时露出另一侧边缘）
	const artParallaxStyle: CSSProperties = {
		transform: `translate3d(${(-tilt.ry * 0.68).toFixed(2)}px, ${(tilt.rx * 0.58).toFixed(2)}px, 0) scale(1.16)`,
		transition: tilt.active
			? "transform 55ms linear"
			: "transform 480ms cubic-bezier(0.22, 1, 0.36, 1)",
	};

	// 前景浮雕铭牌同向景深浮起（与深层插画形成强烈立体错位）
	const fgParallaxStyle: CSSProperties = {
		transform: `translate3d(${(tilt.ry * 0.36).toFixed(2)}px, ${(-tilt.rx * 0.3).toFixed(2)}px, 26px)`,
		transition: tilt.active
			? "transform 55ms linear"
			: "transform 480ms cubic-bezier(0.22, 1, 0.36, 1)",
	};

	const cardFace = (
		<div className="v-holo-foil-edge relative h-full w-full rounded-[15px] p-[3px] shadow-soft">
			<div className="relative h-full w-full overflow-hidden rounded-[12px] bg-foreground select-none">
				{/* 深层：116% 满幅高清潮流插画 + 视窗反向视差 */}
				<img
					src={imageUrl}
					alt={title}
					style={artParallaxStyle}
					className="pointer-events-none h-full w-full object-cover"
					draggable={false}
				/>

				{/* 全息斜纹与动态彩虹扫光层 */}
				<div className="v-card-holo-lines absolute inset-0 z-10" />
				<div className="v-card-prismatic-sheen absolute inset-0 z-10" />

				{/* 顶角极简全息编号与稀有度标签 */}
				<div
					style={fgParallaxStyle}
					className="pointer-events-none absolute inset-x-3 top-3 z-20 flex items-center justify-between gap-2"
				>
					<span className="rounded-full bg-foreground/65 px-2.5 py-0.5 font-mono font-semibold text-[11px] text-background tracking-wider tabular-nums backdrop-blur-md">
						#{serial}
					</span>
					<span
						className={cn(
							"rounded-full px-2.5 py-0.5 font-mono font-semibold text-[10px] tracking-wider backdrop-blur-md",
							highlight
								? "bg-affection text-background shadow-sm"
								: "bg-foreground/65 text-background/95",
						)}
					>
						{badge}
					</span>
				</div>

				{/* 底部极通透渐变铭牌：不遮挡满幅插画，同时保证姓名/签文一眼清晰可读 */}
				<div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-linear-to-t from-foreground/95 via-foreground/65 to-transparent px-4 pt-12 pb-3.5 text-left">
					<div style={fgParallaxStyle} className="flex flex-col gap-0.5">
						{subtitle ? (
							<span className="truncate font-mono text-[11px] text-background/75 tracking-wide">
								{subtitle}
							</span>
						) : null}
						<p
							className="line-clamp-2 font-semibold text-2xl text-background leading-tight tracking-tight drop-shadow-sm"
							title={title}
						>
							{title}
						</p>
					</div>
				</div>
			</div>
		</div>
	);

	// —— 立体 3D 透明亚克力评级保护壳（Graded Slab，还原参考视频最终定格） ——
	if (graded) {
		return (
			<div
				onPointerMove={handlePointerMove}
				onPointerLeave={handlePointerLeave}
				style={outerTransformStyle}
				className={cn("v-slab-shell h-112 w-74 select-none", className)}
			>
				{/* 8 层 3D 亚克力壳体厚度侧壁（倾斜时露出沉甸甸的实体白透明厚边） */}
				{SLAB_THICKNESS_LAYERS.map((z) => (
					<div
						key={z}
						aria-hidden="true"
						style={{ transform: `translateZ(${z}px)` }}
						className="v-slab-thickness-slice"
					/>
				))}

				{/* 保护壳正面主体 */}
				<div className="v-slab-front relative z-10 flex h-full w-full flex-col gap-2.5 p-3">
					{/* 顶部曜石黑铭牌栏：银色星芒徽标 + 10 颗细长菱形宝石刻度（末颗高光点睛） */}
					<div className="v-slab-recess flex h-12 shrink-0 items-center justify-between gap-2 rounded-lg bg-foreground px-3 text-background">
						<div className="flex size-7 shrink-0 items-center justify-center rounded-full border border-background/35 bg-background/10">
							<svg
								viewBox="0 0 24 24"
								className="size-4 text-background"
								fill="currentColor"
								aria-hidden="true"
							>
								<path d="M12 2 L14.5 9.5 L22 12 L14.5 14.5 L12 22 L9.5 14.5 L2 12 L9.5 9.5 Z" />
							</svg>
						</div>

						<div className="flex items-center gap-1" aria-hidden="true">
							{GRADE_DIAMONDS.map((diamond) => (
								<svg
									key={diamond}
									viewBox="0 0 10 18"
									aria-hidden="true"
									className={cn(
										"h-3.5 w-2",
										diamond === GRADE_DIAMONDS.length - 1
											? "text-affection"
											: "text-background/90",
									)}
									fill="currentColor"
								>
									<path d="M5 0 L9.5 9 L5 18 L0.5 9 Z" />
								</svg>
							))}
						</div>

						<span className="font-mono font-bold text-[10px] text-background/75 tracking-widest">
							{gradeCaption}
						</span>
					</div>

					{/* 内凹卡槽：把全息视差卡稳稳嵌进亚克力壳深处 */}
					<div className="v-slab-recess min-h-0 flex-1 rounded-xl p-1">{cardFace}</div>

					{/* 最外层透明亚克力玻璃斜向反光罩 */}
					<div
						style={{ transform: "translateZ(6px)" }}
						className="v-slab-acrylic-glare absolute inset-0 z-30 rounded-2xl"
					/>
				</div>
			</div>
		);
	}

	// —— 裸卡态（卡堆把玩与放大细看）：自带 6 层全息金属 3D 厚度侧壁 ——
	return (
		<div
			onPointerMove={handlePointerMove}
			onPointerLeave={handlePointerLeave}
			style={outerTransformStyle}
			className={cn("v-parallax-card h-98 w-66", className)}
		>
			{CARD_THICKNESS_LAYERS.map((z) => (
				<div
					key={z}
					aria-hidden="true"
					style={{ transform: `translateZ(${z}px)` }}
					className="v-card-thickness-slice v-holo-foil-edge opacity-85"
				/>
			))}
			<div className="relative z-10 h-full w-full">{cardFace}</div>
		</div>
	);
}
