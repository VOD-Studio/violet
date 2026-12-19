import { cn } from "cn";
import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef } from "react";
import { isVideoUrl } from "../lib/card-scenes";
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
	/** 卡牌正面素材地址（高清插画或 MP4/WebM 动态循环视频）。 */
	imageUrl: string;
	/** 可选：RGB 深度分区图（与 distantUrl 成对启用 WebGL2 真分层遮挡视差）。 */
	zonesUrl?: string;
	/** 可选：补洞后的纯净远景背景层。 */
	distantUrl?: string;
	/** 可选：翻转 180° 后的背面专属媒体（图片或 MP4/WebM 动态视频）。 */
	backMediaUrl?: string;
	/** 可选：角色档案名称（如 DeepSeek 娘），用于精美背面档案展示。 */
	personaLabel?: string;
	/** 可选：角色人设标签（如 蓝发鲸鱼女仆 · 开源深海）。 */
	archetype?: string;
	/** 可选：角色档案短句/彩蛋语录。 */
	lore?: string;
	/** 是否装入收藏级立体亚克力评级保护壳（Graded Slab）。 */
	graded?: boolean;
	/** 评级壳右侧铭文（如 #01）。 */
	gradeCaption?: string;
	/** 是否高亮为压轴/焦点卡（增强全息流光强度）。 */
	highlight?: boolean;
	/** 是否启用 120fps WebGL 深度视差与动态星尘。 */
	interactive?: boolean;
	/** 是否允许拖拽/轻点翻转 180° 查看卡背（卡堆滑切时设为 false，避免与切卡手势冲突）。 */
	enableFlip?: boolean;
	/** 卡面翻转时的轻提示音效回调。 */
	onFlipSound?: () => void;
	className?: string;
}

const SLAB_THICKNESS_Z = [-2, -4, -6, -8, -10] as const;
const GRADE_DIAMONDS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/**
 * 120fps 零 React 重渲染双面真分层全息视差收藏卡：
 * - WebGL2 片元着色器支持「art + zones + distant」真分层遮挡视差与实时 `<video>` 活卡纹理；
 * - 完整指针取消生命周期（lostpointercapture + window pointerup/cancel/blur + buttons===0 兜底），
 *   拖拽出窗口外松手绝不会粘滞指针；
 * - 翻转 180° 背面支持动态循环视频自动启停、自定义卡背图或角色收藏档案卡背。
 */
export function ParallaxFoilCard({
	title,
	badge,
	subtitle,
	serial,
	imageUrl,
	zonesUrl,
	distantUrl,
	backMediaUrl,
	personaLabel,
	archetype,
	lore,
	graded = false,
	gradeCaption = "10",
	highlight = false,
	interactive = true,
	enableFlip = true,
	onFlipSound,
	className,
}: ParallaxFoilCardProps) {
	const rootRef = useRef<HTMLDivElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const frontVideoRef = useRef<HTMLVideoElement>(null);
	const backVideoRef = useRef<HTMLVideoElement>(null);
	const rendererRef = useRef<HoloRendererHandle | null>(null);
	const onFlipSoundRef = useRef(onFlipSound);
	onFlipSoundRef.current = onFlipSound;

	const frontIsVideo = isVideoUrl(imageUrl);
	const backIsVideo = isVideoUrl(backMediaUrl);

	// 弹簧物理与指针拖拽状态完全保存在 ref 中，rAF 驱动零 React re-render
	const physicsRef = useRef({
		rx: 0,
		ry: 0,
		targetRx: 0,
		targetRy: 0,
		flipAngle: 0,
		targetFlipAngle: 0,
		flipVelocity: 0,
		dragging: false,
		activePointerId: -1,
		dragCardWidth: 320,
		dragCardHeight: 480,
		dragStartX: 0,
		dragStartY: 0,
		dragStartFlip: 0,
		dragLastX: 0,
		dragVelocityX: 0,
		movedDuringDrag: false,
		fx: 50,
		fy: 38,
		lastBackPlaying: false,
	});

	const cleanupWindowDragRef = useRef<(() => void) | null>(null);

	const finalizeDrag = useCallback((cancelled: boolean) => {
		const p = physicsRef.current;
		if (!p.dragging) return;
		p.dragging = false;
		p.activePointerId = -1;
		cleanupWindowDragRef.current?.();
		cleanupWindowDragRef.current = null;

		if (cancelled) {
			// 窗口外松手或系统取消：平滑回正到最近的 180° 面，绝不粘滞或误触发点击翻面
			p.targetFlipAngle = Math.round(p.flipAngle / 180) * 180;
			p.flipVelocity = 0;
			p.targetRx = 0;
			p.targetRy = 0;
			p.fx = 50;
			p.fy = 38;
			return;
		}

		if (!p.movedDuringDrag) {
			const currentFace = Math.round(p.targetFlipAngle / 180);
			p.targetFlipAngle = (currentFace + 1) * 180;
			p.flipVelocity = 220;
			onFlipSoundRef.current?.();
		} else {
			const projected = p.flipAngle + p.dragVelocityX * 0.12;
			const snapped = Math.round(projected / 180) * 180;
			if (Math.round(snapped / 180) !== Math.round(p.dragStartFlip / 180)) {
				onFlipSoundRef.current?.();
			}
			p.targetFlipAngle = snapped;
			p.flipVelocity = Math.max(-420, Math.min(420, p.dragVelocityX));
		}
		p.targetRx = 0;
	}, []);

	useEffect(() => {
		return () => {
			cleanupWindowDragRef.current?.();
			cleanupWindowDragRef.current = null;
		};
	}, []);

	// 挂载 WebGL2 渲染器并同步分层贴图或实时视频纹理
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

		if (frontIsVideo) {
			renderer.setVideo(frontVideoRef.current);
		} else {
			renderer.setVideo(null);
			renderer.setLayers({ imageUrl, zonesUrl, distantUrl });
		}

		const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncSize) : null;
		ro?.observe(canvas);

		return () => {
			ro?.disconnect();
			renderer.dispose();
			rendererRef.current = null;
		};
	}, [distantUrl, frontIsVideo, imageUrl, interactive, zonesUrl]);

	// 独立 120fps 物理与 WebGL 渲染循环（同时控制背面视频随翻面自动播停）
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

			const tiltEase = 1 - Math.exp(-14 * dt);
			p.rx += (p.targetRx - p.rx) * tiltEase;
			p.ry += (p.targetRy - p.ry) * tiltEase;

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

			const normalizedFlip = ((p.flipAngle % 360) + 360) % 360;
			const isFrontVisible = normalizedFlip < 95 || normalizedFlip > 265;
			const isBackVisible = normalizedFlip > 85 && normalizedFlip < 275;

			if (isFrontVisible && rendererRef.current) {
				const angleX = Math.max(-1, Math.min(1, p.ry / 22));
				const angleY = Math.max(-1, Math.min(1, -p.rx / 22));
				rendererRef.current.render(angleX, angleY, elapsed, highlight ? 1.05 : 0.78);
			}

			// 翻转到背面时自动播放背面动态视频，翻回正面时自动暂停省电
			const backVid = backVideoRef.current;
			if (backVid && isBackVisible !== p.lastBackPlaying) {
				p.lastBackPlaying = isBackVisible;
				if (isBackVisible) {
					backVid.play().catch(() => {});
				} else {
					backVid.pause();
				}
			}

			rafId = window.requestAnimationFrame(tick);
		};

		rafId = window.requestAnimationFrame(tick);
		return () => window.cancelAnimationFrame(rafId);
	}, [highlight, interactive]);

	const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!interactive) return;
		const p = physicsRef.current;

		// 铁律兜底：若鼠标在窗口外松开后移回，buttons===0 立即结束拖拽状态
		if (p.dragging && event.pointerType === "mouse" && event.buttons === 0) {
			finalizeDrag(true);
			return;
		}

		const rect = event.currentTarget.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return;

		if (p.dragging) {
			if (event.pointerId !== p.activePointerId) return;
			const dx = event.clientX - p.dragStartX;
			const dy = event.clientY - p.dragStartY;
			if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
				p.movedDuringDrag = true;
			}
			const stepDx = event.clientX - p.dragLastX;
			p.dragLastX = event.clientX;
			p.dragVelocityX = stepDx * 10;
			// 使用按下时锁定的静态卡片宽度换算旋转角度，经过 90° 侧立面绝不因投影宽度塌缩而暴走
			p.flipAngle = p.dragStartFlip + (dx / p.dragCardWidth) * 195;
			p.targetFlipAngle = p.flipAngle;
			p.targetRx = Math.max(-20, Math.min(20, (-dy / p.dragCardHeight) * 26));
			p.targetRy = 0;
			return;
		}

		const px = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
		const py = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
		const maxAngleX = graded ? 20 : 22;
		const maxAngleY = graded ? 24 : 26;
		const normalizedFlip = ((p.targetFlipAngle % 360) + 360) % 360;
		const isBack = normalizedFlip > 90 && normalizedFlip < 270;
		p.targetRx = (0.5 - py) * maxAngleX;
		p.targetRy = (px - 0.5) * maxAngleY * (isBack ? -1 : 1);
		p.fx = px * 100;
		p.fy = py * 100;
	};

	const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!interactive || !enableFlip) return;
		if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
		const p = physicsRef.current;
		try {
			event.currentTarget.setPointerCapture(event.pointerId);
		} catch {
			// 部分触摸或测试环境可能拒绝 pointer capture，由全局 window 监听兜底
		}
		const rect = event.currentTarget.getBoundingClientRect();
		p.dragging = true;
		p.activePointerId = event.pointerId;
		p.dragCardWidth = Math.max(220, rect.width || 320);
		p.dragCardHeight = Math.max(300, rect.height || 480);
		p.dragStartX = event.clientX;
		p.dragStartY = event.clientY;
		p.dragLastX = event.clientX;
		p.dragStartFlip = p.flipAngle;
		p.dragVelocityX = 0;
		p.movedDuringDrag = false;

		cleanupWindowDragRef.current?.();
		const onWinUp = (ev: PointerEvent) => {
			if (ev.pointerId === p.activePointerId) finalizeDrag(false);
		};
		const onWinCancel = () => finalizeDrag(true);
		window.addEventListener("pointerup", onWinUp);
		window.addEventListener("pointercancel", onWinCancel);
		window.addEventListener("blur", onWinCancel);
		cleanupWindowDragRef.current = () => {
			window.removeEventListener("pointerup", onWinUp);
			window.removeEventListener("pointercancel", onWinCancel);
			window.removeEventListener("blur", onWinCancel);
		};
	};

	const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!interactive || !enableFlip) return;
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
		finalizeDrag(event.type === "pointercancel");
	};

	const handleLostPointerCapture = () => {
		if (physicsRef.current.dragging) {
			finalizeDrag(true);
		}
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

	/** 卡牌正面画面：支持静态高清图、真分层 WebGL2 深度视差与动态循环视频。 */
	const frontArtwork = (
		<div className="v-holo-foil-edge relative h-full w-full rounded-[15px] p-[3px] shadow-soft">
			<div className="relative h-full w-full overflow-hidden rounded-[12px] bg-foreground select-none">
				{frontIsVideo ? (
					<video
						ref={frontVideoRef}
						src={imageUrl}
						autoPlay
						loop
						muted
						playsInline
						className="pointer-events-none h-full w-full object-cover"
					/>
				) : (
					<img
						src={imageUrl}
						alt={title}
						className="pointer-events-none h-full w-full object-cover"
						draggable={false}
					/>
				)}

				{/* WebGL2 GPU 真分层视差 + 微米全息星尘 + 飘升粒子画布 */}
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

	/**
	 * 精致全息收藏卡背（翻转 180° 后可见）：
	 * 1) 配置了背面视频 → 自动播放高清循环动态视频；
	 * 2) 配置了自定义卡背图 → 全幅展示自定义背面插画；
	 * 3) 默认态 → 展示角色头像徽章、社区人设标签、角色语录与抽签认证钢印。
	 */
	const backArtwork = (
		<div className="v-holo-foil-edge relative h-full w-full rounded-[15px] p-[3px] shadow-soft">
			{backMediaUrl ? (
				<div className="relative h-full w-full overflow-hidden rounded-[12px] bg-foreground select-none">
					{backIsVideo ? (
						<video
							ref={backVideoRef}
							src={backMediaUrl}
							loop
							muted
							playsInline
							preload="metadata"
							className="pointer-events-none h-full w-full object-cover"
						/>
					) : (
						<img
							src={backMediaUrl}
							alt={`${title} 背面`}
							className="pointer-events-none h-full w-full object-cover"
							draggable={false}
						/>
					)}
					<div className="pointer-events-none absolute inset-x-3.5 top-3.5 z-20 flex items-center justify-between gap-2">
						<span className="rounded-full bg-foreground/65 px-2.5 py-0.5 font-mono text-[10px] text-background/90 tracking-widest">
							{backIsVideo ? "LIVE BACK" : "REVERSE FOIL"}
						</span>
						<span className="rounded-full bg-foreground/65 px-2.5 py-0.5 font-mono text-[10px] text-background/90 tracking-widest tabular-nums">
							#{serial}
						</span>
					</div>
					<div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-linear-to-t from-foreground/95 via-foreground/55 to-transparent px-4 pt-12 pb-4 text-left">
						<span className="block truncate font-mono text-[10px] text-background/75 tracking-widest">
							{personaLabel ?? badge}
						</span>
						<p className="truncate font-semibold text-background text-lg tracking-tight">
							{title}
						</p>
					</div>
					<div className="v-card-sheen-lite absolute inset-0 z-10" />
				</div>
			) : (
				<div className="v-card-back-surface relative flex h-full w-full flex-col justify-between overflow-hidden rounded-[12px] p-4 text-left text-background select-none">
					{/* 顶部档案编号栏 */}
					<div className="flex w-full items-center justify-between border-b border-background/15 pb-2 font-mono text-[10px] text-background/75 tracking-[0.18em]">
						<span>CHARACTER ARCHIVE</span>
						<span className="tabular-nums">NO.{serial}</span>
					</div>

					{/* 中部角色立绘圆徽 + 人设简介 */}
					<div className="flex flex-1 flex-col items-center justify-center gap-3 py-2 text-center">
						<div className="v-holo-foil-edge rounded-full p-[2.5px] shadow-soft">
							<div className="size-24 overflow-hidden rounded-full bg-foreground">
								{frontIsVideo ? (
									<video
										src={imageUrl}
										muted
										playsInline
										className="h-full w-full object-cover object-top"
									/>
								) : (
									<img
										src={imageUrl}
										alt={personaLabel ?? title}
										className="h-full w-full object-cover object-top"
										draggable={false}
									/>
								)}
							</div>
						</div>

						<div className="flex flex-col items-center gap-1">
							<span className="font-semibold text-background text-lg tracking-tight">
								{personaLabel ?? title}
							</span>
							{archetype ? (
								<span className="rounded-full border border-background/25 bg-background/10 px-2.5 py-0.5 font-mono text-[10px] text-background/85 tracking-wide">
									{archetype}
								</span>
							) : null}
						</div>

						{lore ? (
							<p className="line-clamp-3 rounded-xl border border-background/15 bg-background/8 px-3 py-2 text-background/85 text-xs leading-relaxed">
								{lore}
							</p>
						) : null}
					</div>

					{/* 底部中签归属与评级认证钢印 */}
					<div className="flex flex-col gap-1.5 border-t border-background/15 pt-2.5">
						<div className="flex items-center justify-between gap-2">
							<span className="truncate font-semibold text-background text-sm">
								{title}
							</span>
							<span className="shrink-0 font-mono text-[10px] text-background/70 tracking-wider">
								{subtitle ?? badge}
							</span>
						</div>
						<div className="flex items-center justify-between font-mono text-[10px] text-background/60 tracking-widest">
							<span>{badge}</span>
							<span>GEM MT 10</span>
						</div>
					</div>

					<div className="v-card-sheen-lite absolute inset-0" />
				</div>
			)}
		</div>
	);

	// —— 立体 3D 双面亚克力评级保护壳（Graded Slab，外层静止热区承接指针，内层 3D 旋转绝不丢焦点） ——
	if (graded) {
		return (
			<div
				onPointerMove={handlePointerMove}
				onPointerDown={handlePointerDown}
				onPointerUp={handlePointerUp}
				onPointerCancel={handlePointerUp}
				onLostPointerCapture={handleLostPointerCapture}
				onPointerLeave={handlePointerLeave}
				className={cn(
					"relative h-116 w-76 touch-none select-none sm:h-128 sm:w-84",
					interactive && enableFlip && "cursor-grab active:cursor-grabbing",
					className,
				)}
			>
				<div ref={rootRef} className="v-card-3d-root h-full w-full">
					{SLAB_THICKNESS_Z.map((z) => (
						<div
							key={z}
							aria-hidden="true"
							style={{ transform: `translateZ(${z}px)` }}
							className="v-slab-thickness"
						/>
					))}

					{/* 评级壳正面（Z=+0.5px） */}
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

					{/* 评级壳背面（与正面一体封装，翻转 180° 露出透明背壳与收藏档案/视频卡背） */}
					<div
						style={{ transform: "rotateY(180deg) translateZ(10px)" }}
						className="v-card-face v-slab-body flex flex-col gap-2.5 p-3"
					>
						<div className="v-slab-recess flex h-12 shrink-0 items-center justify-between rounded-lg bg-foreground/95 px-3.5 font-mono text-[10px] text-background/80 tracking-[0.2em]">
							<span>CERTIFIED SLAB</span>
							<span>{gradeCaption}</span>
						</div>
						<div className="v-slab-recess min-h-0 flex-1 rounded-xl p-1">
							{backArtwork}
						</div>
						<div
							style={{ transform: "translateZ(4px)" }}
							className="v-slab-acrylic-glare absolute inset-0 z-30 rounded-[1.125rem]"
						/>
					</div>
				</div>
			</div>
		);
	}

	// —— 双面裸卡态（外层静止热区承接指针，内层 3D 旋转） ——
	return (
		<div
			onPointerMove={handlePointerMove}
			onPointerDown={handlePointerDown}
			onPointerUp={handlePointerUp}
			onPointerCancel={handlePointerUp}
			onLostPointerCapture={handleLostPointerCapture}
			onPointerLeave={handlePointerLeave}
			className={cn(
				"relative h-102 w-70 touch-none select-none sm:h-112 sm:w-76",
				interactive && enableFlip && "cursor-grab active:cursor-grabbing",
				className,
			)}
		>
			<div ref={rootRef} className="v-card-3d-root h-full w-full">
				<div aria-hidden="true" className="v-card-core-edge v-holo-foil-edge opacity-80" />
				<div className="v-card-face">{frontArtwork}</div>
				<div className="v-card-face v-card-face--back">{backArtwork}</div>
			</div>
		</div>
	);
}
