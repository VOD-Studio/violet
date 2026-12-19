import { cn } from "cn";
import { type PointerEvent as ReactPointerEvent, useEffect, useRef } from "react";
import { createHoloWebGLRenderer, type HoloRendererHandle } from "../lib/holo-webgl";

export interface ParallaxFoilCardProps {
	/** 卡牌主标题（如成员姓名、配对目标或签文）。 */
	title: string;
	/** 卡牌角标（如 SELECTED · SSR / PAIRING）。 */
	badge: string;
	/** 副标题说明（如「第 1 轮抽中」或「张三 抽到了」）。 */
	subtitle?: string;
	/** 卡牌编号（如 01）。 */
	serial: string;
	/** 卡牌高清插画地址（内置 AI 娘 / 赛博图包 / 后台上传自定义图）。 */
	imageUrl: string;
	/** 是否装入收藏级立体亚克力评级保护壳（Graded Slab）。 */
	graded?: boolean;
	/** 评级壳右侧铭文（如 #01）。 */
	gradeCaption?: string;
	/** 是否高亮为压轴/焦点卡（增强全息流光强度）。 */
	highlight?: boolean;
	/** 是否启用 120fps WebGL 深度视差、动态星尘与自由拖拽翻面。 */
	interactive?: boolean;
	/** 卡面翻转时的轻提示音效回调。 */
	onFlipSound?: () => void;
	className?: string;
}

const SLAB_THICKNESS_Z = [-2, -4, -6, -8, -10] as const;
const GRADE_DIAMONDS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/**
 * 120fps 零 React 重渲染双面全息视差收藏卡：
 * - 独立 WebGL2 片元着色器执行 6 步伪深度视差（POM）、微米级全息珐琅星尘闪烁与动态飘升粒子；
 * - 临界阻尼弹簧物理循环直接写 DOM transform 与 WebGL uniform，交互全程 0 次 React setState；
 * - 支持悬停 3D 视差、按住水平拖拽 360° 自由旋转翻面、轻点丝滑 180° 翻转查看全息卡背。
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
	interactive = true,
	onFlipSound,
	className,
}: ParallaxFoilCardProps) {
	const rootRef = useRef<HTMLDivElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const rendererRef = useRef<HoloRendererHandle | null>(null);
	const onFlipSoundRef = useRef(onFlipSound);
	onFlipSoundRef.current = onFlipSound;

	// 弹簧物理状态完全保存在 ref 中，rAF 驱动零 React re-render
	const physicsRef = useRef({
		// 悬停倾角（度）
		rx: 0,
		ry: 0,
		targetRx: 0,
		targetRy: 0,
		// 翻面基准角（0 或 180 的倍数）与实时翻转角
		flipAngle: 0,
		targetFlipAngle: 0,
		flipVelocity: 0,
		// 拖拽旋转态
		dragging: false,
		dragStartX: 0,
		dragStartY: 0,
		dragStartFlip: 0,
		dragLastX: 0,
		dragVelocityX: 0,
		movedDuringDrag: false,
		// 高光坐标（0..100）
		fx: 50,
		fy: 38,
	});

	// 挂载 WebGL2 深度视差渲染器并同步尺寸与贴图
	useEffect(() => {
		if (!interactive) return;
		const canvas = canvasRef.current;
		if (!canvas) return;
		const renderer = createHoloWebGLRenderer(canvas);
		if (!renderer) return;
		rendererRef.current = renderer;

		const syncSize = () => {
			const rect = canvas.getBoundingClientRect();
			renderer.resize(rect.width || 300, rect.height || 430);
		};
		syncSize();
		renderer.setImage(imageUrl);

		const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncSize) : null;
		ro?.observe(canvas);

		return () => {
			ro?.disconnect();
			renderer.dispose();
			rendererRef.current = null;
		};
	}, [interactive, imageUrl]);

	// 独立 120fps 物理与 WebGL 渲染循环
	useEffect(() => {
		if (!interactive) return;
		let rafId = 0;
		const startTime = performance.now();
		let lastTime = startTime;

		const tick = (now: number) => {
			const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
			lastTime = now;
			const elapsed = (now - startTime) / 1000;
			const p = physicsRef.current;

			// 指数平滑倾角（无论 60Hz 还是 120Hz 帧率手感完全一致）
			const tiltEase = 1 - Math.exp(-14 * dt);
			p.rx += (p.targetRx - p.rx) * tiltEase;
			p.ry += (p.targetRy - p.ry) * tiltEase;

			// 翻面临界阻尼弹簧（拖拽时直接跟手，松手后丝滑吸附至最近 180° 面）
			if (!p.dragging) {
				const stiffness = 150;
				const damping = 20;
				const force = (p.targetFlipAngle - p.flipAngle) * stiffness;
				p.flipVelocity = (p.flipVelocity + force * dt) * Math.exp(-damping * dt);
				p.flipAngle += p.flipVelocity * dt;
			}

			const totalRy = p.flipAngle + p.ry;
			const el = rootRef.current;
			if (el) {
				el.style.transform = `rotateX(${p.rx.toFixed(2)}deg) rotateY(${totalRy.toFixed(2)}deg)`;
				el.style.setProperty("--foil-x", `${p.fx.toFixed(1)}%`);
				el.style.setProperty("--foil-y", `${p.fy.toFixed(1)}%`);
				el.style.setProperty(
					"--holo-angle",
					`${Math.round(125 + totalRy * 1.8 - p.rx * 1.2)}deg`,
				);
			}

			// 仅当正面朝向用户时驱动 WebGL 深度视差与动态全息粒子，背面跳过 GPU 绘制省电省资源
			const normalizedFlip = ((p.flipAngle % 360) + 360) % 360;
			const isFrontVisible = normalizedFlip < 95 || normalizedFlip > 265;
			if (isFrontVisible && rendererRef.current) {
				const angleX = Math.max(-1, Math.min(1, p.ry / 22));
				const angleY = Math.max(-1, Math.min(1, -p.rx / 22));
				rendererRef.current.render(angleX, angleY, elapsed, highlight ? 1.05 : 0.78);
			}

			rafId = window.requestAnimationFrame(tick);
		};

		rafId = window.requestAnimationFrame(tick);
		return () => window.cancelAnimationFrame(rafId);
	}, [highlight, interactive]);

	const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!interactive) return;
		const p = physicsRef.current;
		const rect = event.currentTarget.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return;

		if (p.dragging) {
			const dx = event.clientX - p.dragStartX;
			const dy = event.clientY - p.dragStartY;
			if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
				p.movedDuringDrag = true;
			}
			const stepDx = event.clientX - p.dragLastX;
			p.dragLastX = event.clientX;
			p.dragVelocityX = stepDx * 14;
			// 水平拖动 180px 即旋转 180° 翻到背面
			p.flipAngle = p.dragStartFlip + (dx / rect.width) * 210;
			p.targetFlipAngle = p.flipAngle;
			p.targetRx = Math.max(-22, Math.min(22, (-dy / rect.height) * 28));
			p.targetRy = 0;
			return;
		}

		const px = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
		const py = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
		const maxAngleX = graded ? 20 : 22;
		const maxAngleY = graded ? 24 : 26;
		// 背面朝前时水平倾角反向，保证手势直觉始终一致
		const normalizedFlip = ((p.targetFlipAngle % 360) + 360) % 360;
		const isBack = normalizedFlip > 90 && normalizedFlip < 270;
		p.targetRx = (0.5 - py) * maxAngleX;
		p.targetRy = (px - 0.5) * maxAngleY * (isBack ? -1 : 1);
		p.fx = px * 100;
		p.fy = py * 100;
	};

	const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!interactive) return;
		const p = physicsRef.current;
		event.currentTarget.setPointerCapture(event.pointerId);
		p.dragging = true;
		p.dragStartX = event.clientX;
		p.dragStartY = event.clientY;
		p.dragLastX = event.clientX;
		p.dragStartFlip = p.flipAngle;
		p.dragVelocityX = 0;
		p.movedDuringDrag = false;
	};

	const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!interactive) return;
		const p = physicsRef.current;
		if (!p.dragging) return;
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
		p.dragging = false;

		if (!p.movedDuringDrag) {
			// 轻点卡片：丝滑翻转 180°（正面 ↔ 背面）
			const currentFace = Math.round(p.targetFlipAngle / 180);
			p.targetFlipAngle = (currentFace + 1) * 180;
			p.flipVelocity = 220;
			onFlipSoundRef.current?.();
		} else {
			// 拖拽松手：结合惯性速度吸附到最近的正面或背面（180° 整数倍）
			const projected = p.flipAngle + p.dragVelocityX * 0.14;
			const snapped = Math.round(projected / 180) * 180;
			if (Math.round(snapped / 180) !== Math.round(p.dragStartFlip / 180)) {
				onFlipSoundRef.current?.();
			}
			p.targetFlipAngle = snapped;
			p.flipVelocity = p.dragVelocityX;
		}
		p.targetRx = 0;
	};

	const handlePointerLeave = () => {
		if (!interactive) return;
		const p = physicsRef.current;
		if (p.dragging) return;
		p.targetRx = 0;
		p.targetRy = 0;
		p.fx = 50;
		p.fy = 38;
	};

	/** 卡牌正面画面：底层高清 img 兜底 + 顶层 WebGL2 实时深度视差/微米全息闪粉/动态粒子画布。 */
	const frontArtwork = (
		<div className="v-holo-foil-edge relative h-full w-full rounded-[15px] p-[3px] shadow-soft">
			<div className="relative h-full w-full overflow-hidden rounded-[12px] bg-foreground select-none">
				{/* 高清底图（首帧秒出 & 无 WebGL2 环境下自动兜底） */}
				<img
					src={imageUrl}
					alt={title}
					className="pointer-events-none h-full w-full object-cover"
					draggable={false}
				/>

				{/* WebGL2 GPU 实时深度视差 + 微米全息星尘 + 飘升粒子画布 */}
				{interactive ? (
					<canvas
						ref={canvasRef}
						className="pointer-events-none absolute inset-0 z-10 h-full w-full"
					/>
				) : (
					<div className="v-card-sheen-lite absolute inset-0 z-10" />
				)}

				{/* 顶角极简编号与角标 */}
				<div className="pointer-events-none absolute inset-x-3.5 top-3.5 z-20 flex items-center justify-between gap-2">
					<span className="rounded-full bg-foreground/65 px-2.5 py-0.5 font-mono font-semibold text-[11px] text-background tracking-wider tabular-nums">
						#{serial}
					</span>
					<span
						className={cn(
							"rounded-full px-2.5 py-0.5 font-mono font-semibold text-[10px] tracking-wider",
							highlight
								? "bg-affection text-background shadow-sm"
								: "bg-foreground/65 text-background/95",
						)}
					>
						{badge}
					</span>
				</div>

				{/* 底部通透暗角铭牌 */}
				<div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-linear-to-t from-foreground/95 via-foreground/60 to-transparent px-4 pt-14 pb-4 text-left">
					{subtitle ? (
						<span className="block truncate font-mono text-[11px] text-background/80 tracking-wide">
							{subtitle}
						</span>
					) : null}
					<p
						className="line-clamp-2 font-semibold text-2xl text-background leading-tight tracking-tight drop-shadow-sm sm:text-[26px]"
						title={title}
					>
						{title}
					</p>
				</div>
			</div>
		</div>
	);

	/** 精致全息收藏卡背（翻转 180° 后可见，含星盘纹章与抽签认证钢印）。 */
	const backArtwork = (
		<div className="v-holo-foil-edge relative h-full w-full rounded-[15px] p-[3px] shadow-soft">
			<div className="v-card-back-surface relative flex h-full w-full flex-col items-center justify-between overflow-hidden rounded-[12px] p-5 text-center text-background select-none">
				<div className="flex w-full items-center justify-between font-mono text-[10px] text-background/70 tracking-[0.2em]">
					<span>VIOLET FOIL</span>
					<span>#{serial}</span>
				</div>

				{/* 中央精致赛博星盘纹章 */}
				<div className="relative flex flex-col items-center gap-3">
					<svg
						viewBox="0 0 180 180"
						aria-hidden="true"
						className="size-38 text-background/90"
						fill="none"
					>
						<circle
							cx="90"
							cy="90"
							r="78"
							stroke="currentColor"
							strokeOpacity="0.24"
							strokeWidth="1.2"
							strokeDasharray="3 5"
						/>
						<circle
							cx="90"
							cy="90"
							r="62"
							stroke="currentColor"
							strokeOpacity="0.48"
							strokeWidth="1.4"
						/>
						<path
							d="M90 16 L104 76 L164 90 L104 104 L90 164 L76 104 L16 90 L76 76 Z"
							fill="currentColor"
							fillOpacity="0.16"
							stroke="currentColor"
							strokeWidth="1.6"
						/>
						<circle cx="90" cy="90" r="16" stroke="currentColor" strokeWidth="1.8" />
						<circle cx="90" cy="90" r="5" fill="currentColor" />
					</svg>
					<div className="flex flex-col gap-0.5">
						<span className="font-mono text-[10px] text-background/65 tracking-[0.24em]">
							AUTHENTIC DRAW CARD
						</span>
						<span className="font-semibold text-background text-lg tracking-tight">
							{title}
						</span>
					</div>
				</div>

				<div className="flex w-full items-center justify-between border-t border-background/20 pt-2.5 font-mono text-[10px] text-background/65 tracking-widest">
					<span>{badge}</span>
					<span>GEM MT 10</span>
				</div>

				<div className="v-card-sheen-lite absolute inset-0" />
			</div>
		</div>
	);

	// —— 立体 3D 双面亚克力评级保护壳（Graded Slab，整壳支持 360° 拖拽与点击翻面） ——
	if (graded) {
		return (
			<div
				ref={rootRef}
				onPointerMove={handlePointerMove}
				onPointerDown={handlePointerDown}
				onPointerUp={handlePointerUp}
				onPointerCancel={handlePointerUp}
				onPointerLeave={handlePointerLeave}
				className={cn(
					"v-card-3d-root h-116 w-76 touch-none select-none sm:h-128 sm:w-84",
					interactive && "cursor-grab active:cursor-grabbing",
					className,
				)}
			>
				{/* 立体亚克力壳体厚度侧壁 */}
				{SLAB_THICKNESS_Z.map((z) => (
					<div
						key={z}
						aria-hidden="true"
						style={{ transform: `translateZ(${z}px)` }}
						className="v-slab-thickness"
					/>
				))}

				{/* 评级壳正面（位于最前表层 Z=0） */}
				<div
					style={{ transform: "translateZ(0.5px)" }}
					className="v-card-face v-slab-body flex flex-col gap-2.5 p-3"
				>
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

					<div className="v-slab-recess min-h-0 flex-1 rounded-xl p-1">
						{frontArtwork}
					</div>

					<div
						style={{ transform: "translateZ(4px)" }}
						className="v-slab-acrylic-glare absolute inset-0 z-30 rounded-[1.125rem]"
					/>
				</div>

				{/* 评级壳背面（与正面一体封装，翻转 180° 露出透明背壳与收藏卡背） */}
				<div
					style={{ transform: "rotateY(180deg) translateZ(10px)" }}
					className="v-card-face v-slab-body flex flex-col gap-2.5 p-3"
				>
					<div className="v-slab-recess flex h-12 shrink-0 items-center justify-between rounded-lg bg-foreground/95 px-3.5 font-mono text-[10px] text-background/80 tracking-[0.2em]">
						<span>CERTIFIED SLAB</span>
						<span>{gradeCaption}</span>
					</div>
					<div className="v-slab-recess min-h-0 flex-1 rounded-xl p-1">{backArtwork}</div>
					<div
						style={{ transform: "translateZ(4px)" }}
						className="v-slab-acrylic-glare absolute inset-0 z-30 rounded-[1.125rem]"
					/>
				</div>
			</div>
		);
	}

	// —— 双面裸卡态（洗牌轮播或直接把玩） ——
	return (
		<div
			ref={rootRef}
			onPointerMove={handlePointerMove}
			onPointerDown={handlePointerDown}
			onPointerUp={handlePointerUp}
			onPointerCancel={handlePointerUp}
			onPointerLeave={handlePointerLeave}
			className={cn(
				"v-card-3d-root h-102 w-70 touch-none select-none sm:h-112 sm:w-76",
				interactive && "cursor-grab active:cursor-grabbing",
				className,
			)}
		>
			<div aria-hidden="true" className="v-card-core-edge v-holo-foil-edge opacity-80" />
			<div className="v-card-face">{frontArtwork}</div>
			<div className="v-card-face v-card-face--back">{backArtwork}</div>
		</div>
	);
}
