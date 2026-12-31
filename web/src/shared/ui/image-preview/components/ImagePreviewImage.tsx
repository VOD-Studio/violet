import {
	AnimatePresence,
	animate,
	type MotionValue,
	motion,
	useIsPresent,
	useMotionValue,
	useReducedMotion,
	useTransform,
} from "motion/react";
import {
	type PointerEvent,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { MAX_SCALE, MIN_SCALE } from "../hooks/useImagePreviewControls";

/** 单张图片的加载、独立尺寸与手势契约。 */
export interface ImagePreviewImageProps {
	src: string;
	alt: string;
	thumbnail?: string;
	/** -1 向前、1 向后，0 为打开预览。 */
	direction: number;
	triggerRect?: DOMRect | null;
	closeProgress: MotionValue<number>;
	/** 上下拖动的进度，0 到 1，预览层据此淡出。 */
	dismiss: MotionValue<number>;
	/** 底部缩略图列表正在显示，图片给它让出位置。 */
	listVisible: boolean;
	/** 上下拖得够远或够快。 */
	onDismiss: () => void;
	initialNaturalSize?: { w: number; h: number } | null;
	/** 原图尺寸未知时用于预留显示盒，避免缩略图先小后大。 */
	placeholderAspectRatio?: number;
	scale: number;
	rotate: number;
	flipX: boolean;
	flipY: boolean;
	/** 原图解码完成后触发。 */
	onLoad: () => void;
	/** 手势缩放时的倍率，捏合过程中可以暂时超出范围。 */
	onScale: (scale: number) => void;
	/** 图片能放大到的倍率，尺寸确定后给出。 */
	onMaxScale: (scale: number) => void;
	onReset: () => void;
	/** 已换算为像素的垂直滚动增量，由查看场景决定关闭或缩放。 */
	onWheelDelta: (deltaY: number) => void;
	onSwipeLeft?: () => void;
	onSwipeRight?: () => void;
	resetKey: number;
	/** 嵌在容器里时的尺寸基准，省略时按窗口。 */
	frame?: HTMLElement | null;
}

interface Gesture {
	pointerId: number;
	startX: number;
	startY: number;
	originX: number;
	originY: number;
	mode: "pending" | "swipe" | "pan" | "vertical";
	/** 最近一次移动的纵向速度，像素每毫秒。 */
	speed: number;
	lastY: number;
	lastTime: number;
}

interface Point {
	x: number;
	y: number;
}

/** 双指捏合开始时的状态，坐标相对手势区中心。 */
interface Pinch {
	distance: number;
	center: Point;
	/** 两指中点的最新位置。 */
	last: Point;
	scale: number;
	offset: Point;
}

/** 上下拖过这么远，或松手时有这么快就关闭。 */
const DISMISS_PX = 110;
const DISMISS_SPEED = 0.7;
/** 拖到这么远时背景淡到底。 */
const DISMISS_FADE_PX = 420;

/** 双击放大的倍率。 */
const TAP_SCALE = 2.5;

/** 超出范围的部分只跟随一小段，松手后回到范围内。 */
const resist = (scale: number, max: number) =>
	scale < 1 ? 1 - (1 - scale) * 0.4 : scale > max ? max * (scale / max) ** 0.3 : scale;

/** 以 point 为不动点缩放后的位移。 */
const zoomAround = (offset: number, point: number, ratio: number) =>
	point - (point - offset) * ratio;

const slideVariants = {
	enter: (direction: number) => ({ x: `${direction * 100}%` }),
	center: { x: "0%" },
	exit: (direction: number) => ({ x: `${-direction * 100}%` }),
};

/** 图片适配的可用尺寸：嵌在容器里时按容器，全屏时按窗口。 */
function measureViewport(frame: HTMLElement | null | undefined) {
	if (!frame) return { width: window.innerWidth, height: window.innerHeight };
	const rect = frame.getBoundingClientRect();
	return {
		width: rect.width || frame.clientWidth || window.innerWidth,
		height: rect.height || frame.clientHeight || window.innerHeight,
	};
}

/** 每张图独立持有加载状态和显示盒，退场期间不接收下一张的尺寸。 */
export function ImagePreviewImage({
	src,
	alt,
	thumbnail,
	direction,
	triggerRect,
	closeProgress,
	dismiss,
	listVisible,
	onDismiss,
	initialNaturalSize,
	placeholderAspectRatio,
	scale,
	rotate,
	flipX,
	flipY,
	onLoad,
	onScale,
	onMaxScale,
	onReset,
	onWheelDelta,
	onSwipeLeft,
	onSwipeRight,
	resetKey,
	frame,
}: ImagePreviewImageProps) {
	const isPresent = useIsPresent();
	const reducedMotion = useReducedMotion();
	const [probedSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
	const naturalSize = initialNaturalSize ?? probedSize;
	const [ready, setReady] = useState(false);
	const [failed, setFailed] = useState(false);
	const [full, setViewport] = useState(() => measureViewport(frame));
	const listHeight = listVisible ? (full.width < 640 ? 132 : 92) : 0;
	const viewport = useMemo(
		() => ({ width: full.width, height: full.height - listHeight }),
		[full, listHeight],
	);
	const imgRef = useRef<HTMLImageElement>(null);
	const stageRef = useRef<HTMLDivElement>(null);
	const decodingImage = useRef<HTMLImageElement | null>(null);
	const active = useRef(true);
	const gesture = useRef<Gesture | null>(null);
	const pointers = useRef(new Map<number, Point>());
	const pinch = useRef<Pinch | null>(null);
	const [pinching, setPinching] = useState(false);
	/** 下一次缩放的不动点，为空时以中心缩放。 */
	const anchor = useRef<Point | null>(null);
	const dragged = useRef(false);
	const imagePressed = useRef(false);
	const offsetX = useMotionValue(0);
	const offsetY = useMotionValue(0);

	const locate = useCallback((event: { clientX: number; clientY: number }): Point => {
		const rect = stageRef.current?.getBoundingClientRect();
		return {
			x: event.clientX - (rect ? rect.left + rect.width / 2 : 0),
			y: event.clientY - (rect ? rect.top + rect.height / 2 : 0),
		};
	}, []);

	useLayoutEffect(() => {
		active.current = isPresent;
		if (isPresent) {
			gesture.current = null;
			pinch.current = null;
			pointers.current.clear();
			offsetX.stop();
			offsetY.stop();
			offsetX.set(0);
			offsetY.set(0);
		}
		return () => {
			active.current = false;
		};
	}, [isPresent, offsetX, offsetY]);

	useEffect(() => {
		if (initialNaturalSize) return;
		const image = new Image();
		image.decoding = "async";
		const handleSize = () => {
			if (image.naturalWidth > 0 && image.naturalHeight > 0) {
				setNaturalSize({ w: image.naturalWidth, h: image.naturalHeight });
			}
		};
		image.onload = handleSize;
		image.onerror = () => setFailed(true);
		image.src = src;
		if (image.complete) handleSize();
		return () => {
			image.onload = null;
			image.onerror = null;
		};
	}, [src, initialNaturalSize]);

	// 页面上找不到对应的 <img> 时，缩略图自身的比例是最可靠的占位依据；
	// 否则原图未到之前缩略图会按它的自然尺寸显示，等原图到了才突然变大。
	const [thumbnailRatio, setThumbnailRatio] = useState<number | null>(null);
	useEffect(() => {
		if (!thumbnail || initialNaturalSize) return;
		const probe = new Image();
		const handleRatio = () => {
			if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
				setThumbnailRatio(probe.naturalWidth / probe.naturalHeight);
			}
		};
		probe.onload = handleRatio;
		probe.src = thumbnail;
		if (probe.complete) handleRatio();
		return () => {
			probe.onload = null;
		};
	}, [thumbnail, initialNaturalSize]);

	useEffect(() => {
		const resize = () => setViewport(measureViewport(frame));
		window.addEventListener("resize", resize);
		const observer =
			frame && typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
		if (frame) observer?.observe(frame);
		return () => {
			window.removeEventListener("resize", resize);
			observer?.disconnect();
		};
	}, [frame]);

	const fallbackAspectRatio =
		placeholderAspectRatio ??
		thumbnailRatio ??
		(triggerRect && triggerRect.width > 0 && triggerRect.height > 0
			? triggerRect.width / triggerRect.height
			: null);
	const sizingBasis =
		naturalSize ??
		(fallbackAspectRatio && Number.isFinite(fallbackAspectRatio)
			? { w: fallbackAspectRatio, h: 1 }
			: null);
	const fit = sizingBasis
		? Math.min(
				naturalSize ? 1 : Number.POSITIVE_INFINITY,
				(viewport.width * 0.9) / sizingBasis.w,
				(viewport.height * 0.9) / sizingBasis.h,
			)
		: 1;
	const box = sizingBasis ? { width: sizingBasis.w * fit, height: sizingBasis.h * fit } : null;

	// 横过来以后宽高对调，按新的方向重新适配
	const turned = Math.abs(Math.round(rotate / 90)) % 2 === 1;
	const turnRatio =
		turned && sizingBasis
			? Math.min(
					naturalSize ? 1 : Number.POSITIVE_INFINITY,
					(viewport.width * 0.9) / sizingBasis.h,
					(viewport.height * 0.9) / sizingBasis.w,
				) / fit
			: 1;
	const shownScale = scale * turnRatio;

	const maxScale =
		naturalSize && box
			? Math.max(MAX_SCALE, naturalSize.w / (box.width * turnRatio))
			: MAX_SCALE;
	useEffect(() => {
		if (isPresent) onMaxScale(maxScale);
	}, [isPresent, maxScale, onMaxScale]);

	useEffect(() => {
		const stage = stageRef.current;
		if (!stage || !isPresent) return;
		const followWheel = (event: WheelEvent) => {
			event.preventDefault();
			// 触控板捏合以带 Ctrl 的滚轮事件送达。
			if (event.ctrlKey) {
				anchor.current = locate(event);
				onScale(
					Math.max(MIN_SCALE, Math.min(maxScale, scale * Math.exp(-event.deltaY * 0.01))),
				);
				return;
			}
			const zooming = event.deltaY < 0 ? scale < maxScale : scale > MIN_SCALE;
			anchor.current = zooming ? locate(event) : null;
			onWheelDelta(
				event.deltaY *
					(event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1),
			);
		};
		stage.addEventListener("wheel", followWheel, { passive: false });
		return () => stage.removeEventListener("wheel", followWheel);
	}, [isPresent, onWheelDelta, onScale, locate, maxScale, scale]);

	const handleLoad = useCallback(() => {
		const image = imgRef.current;
		if (!image || decodingImage.current === image) return;
		decodingImage.current = image;
		const report = () => {
			if (imgRef.current !== image) return;
			setReady(true);
			if (active.current) onLoad();
		};
		// 下载完成不等于像素已就绪，占位层必须等 decode 后才能退场。
		if (image.decode) image.decode().then(report, report);
		else report();
	}, [onLoad]);

	useEffect(() => {
		const image = imgRef.current;
		if (!ready && image?.complete && image.naturalWidth > 0) handleLoad();
	}, [ready, handleLoad]);

	/** 把位移收进图片边缘以内；提供 point 与 ratio 时按刚发生的缩放换算。 */
	const settle = useCallback(
		(point: Point | null = null, ratio = 1) => {
			const radians = (rotate * Math.PI) / 180;
			const width = (box?.width ?? 0) * shownScale;
			const height = (box?.height ?? 0) * shownScale;
			const rotatedWidth =
				Math.abs(width * Math.cos(radians)) + Math.abs(height * Math.sin(radians));
			const rotatedHeight =
				Math.abs(width * Math.sin(radians)) + Math.abs(height * Math.cos(radians));
			const maxX = Math.max(0, (rotatedWidth - viewport.width) / 2);
			const maxY = Math.max(0, (rotatedHeight - viewport.height) / 2);
			// 与图片自身的缩放过渡同步，不动点才不会漂移。
			const transition = { duration: reducedMotion ? 0 : 0.2, ease: "easeOut" as const };
			const x = zoomAround(offsetX.get(), point?.x ?? 0, ratio);
			const y = zoomAround(offsetY.get(), point?.y ?? 0, ratio);
			animate(offsetX, Math.max(-maxX, Math.min(maxX, x)), transition);
			animate(offsetY, Math.max(-maxY, Math.min(maxY, y)), transition);
			if (dismiss.get() > 0) animate(dismiss, 0, transition);
		},
		[
			box?.width,
			box?.height,
			shownScale,
			rotate,
			viewport,
			reducedMotion,
			offsetX,
			offsetY,
			dismiss,
		],
	);

	const previousScale = useRef(scale);
	useEffect(() => {
		const ratio = scale / previousScale.current;
		previousScale.current = scale;
		const point = anchor.current;
		anchor.current = null;
		if (ratio !== 1 && !pinch.current && !gesture.current) settle(point, ratio);
	}, [scale, settle]);

	const previousRotate = useRef(rotate);
	useEffect(() => {
		if (previousRotate.current === rotate) return;
		previousRotate.current = rotate;
		settle();
	}, [rotate, settle]);

	const previousReset = useRef(resetKey);
	useLayoutEffect(() => {
		if (previousReset.current === resetKey) return;
		previousReset.current = resetKey;
		gesture.current = null;
		const transition = { duration: reducedMotion ? 0 : 0.2, ease: "easeOut" as const };
		animate(offsetX, 0, transition);
		animate(offsetY, 0, transition);
	}, [resetKey, reducedMotion, offsetX, offsetY]);

	const startPinch = () => {
		const [a, b] = pointers.current.values();
		gesture.current = null;
		dragged.current = true;
		offsetX.stop();
		offsetY.stop();
		const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
		pinch.current = {
			distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
			center,
			last: center,
			scale,
			offset: { x: offsetX.get(), y: offsetY.get() },
		};
		setPinching(true);
	};

	const endPinch = () => {
		anchor.current = pinch.current?.last ?? null;
		pinch.current = null;
		setPinching(false);
		const next = Math.max(1, Math.min(maxScale, scale));
		const [rest] = pointers.current;
		if (rest && next > 1) {
			// 还剩一根手指时接着平移。
			const [pointerId, point] = rest;
			gesture.current = {
				pointerId,
				startX: point.x,
				startY: point.y,
				originX: offsetX.get(),
				originY: offsetY.get(),
				mode: "pan",
				speed: 0,
				lastY: point.y,
				lastTime: 0,
			};
		}
		if (next !== scale) onScale(next);
		else if (!gesture.current) settle();
	};

	const cancelGesture = (event: PointerEvent<HTMLDivElement>) => {
		if (!pointers.current.delete(event.pointerId)) return;
		if (pinch.current) {
			if (pointers.current.size < 2) endPinch();
		} else if (gesture.current?.pointerId === event.pointerId) {
			gesture.current = null;
			settle();
		}
	};

	const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
		if (event.button !== 0 || !isPresent || pointers.current.size > 1) return;
		pointers.current.set(event.pointerId, locate(event));
		event.currentTarget.setPointerCapture?.(event.pointerId);
		if (pointers.current.size > 1) {
			startPinch();
			return;
		}
		offsetX.stop();
		offsetY.stop();
		dragged.current = false;
		imagePressed.current =
			event.target instanceof Element && !!event.target.closest("[data-preview-frame]");
		const start = locate(event);
		gesture.current = {
			pointerId: event.pointerId,
			startX: start.x,
			startY: start.y,
			originX: offsetX.get(),
			originY: offsetY.get(),
			mode: scale > 1 ? "pan" : "pending",
			speed: 0,
			lastY: start.y,
			lastTime: event.timeStamp,
		};
	};

	const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
		if (!pointers.current.has(event.pointerId)) return;
		const point = locate(event);
		pointers.current.set(event.pointerId, point);
		const from = pinch.current;
		if (from) {
			const [a, b] = pointers.current.values();
			const next = resist(
				(from.scale * Math.hypot(a.x - b.x, a.y - b.y)) / from.distance,
				maxScale,
			);
			const ratio = next / from.scale;
			const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
			from.last = center;
			// 起始时两指之间的那一点始终跟着两指的中点走。
			offsetX.set(center.x + zoomAround(from.offset.x, from.center.x, ratio) - from.center.x);
			offsetY.set(center.y + zoomAround(from.offset.y, from.center.y, ratio) - from.center.y);
			onScale(next);
			return;
		}
		const current = gesture.current;
		if (!current || current.pointerId !== event.pointerId) return;
		const x = point.x - current.startX;
		const y = point.y - current.startY;
		if (Math.max(Math.abs(x), Math.abs(y)) < 8 && !dragged.current) return;
		dragged.current = true;
		if (current.mode === "pending") {
			current.mode = Math.abs(x) > Math.abs(y) * 1.2 ? "swipe" : "vertical";
		}
		if (current.mode === "pan") {
			offsetX.set(current.originX + x);
			offsetY.set(current.originY + y);
		} else if (current.mode === "swipe" && (onSwipeLeft || onSwipeRight)) {
			offsetX.set(x);
		} else if (current.mode === "vertical") {
			current.speed =
				(point.y - current.lastY) / Math.max(1, event.timeStamp - current.lastTime);
			current.lastY = point.y;
			current.lastTime = event.timeStamp;
			offsetX.set(x);
			offsetY.set(y);
			dismiss.set(Math.min(1, Math.abs(y) / DISMISS_FADE_PX));
		}
	};

	const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
		const current = gesture.current;
		if (pinch.current || !current || current.pointerId !== event.pointerId) {
			cancelGesture(event);
			return;
		}
		pointers.current.delete(event.pointerId);
		gesture.current = null;
		if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
		if (current.mode === "vertical") {
			const deltaY = locate(event).y - current.startY;
			// 停住再松手不算甩出去
			const speed = event.timeStamp - current.lastTime > 90 ? 0 : current.speed;
			if (
				Math.abs(deltaY) > DISMISS_PX ||
				(Math.abs(speed) > DISMISS_SPEED &&
					Math.abs(deltaY) > 24 &&
					Math.sign(speed) === Math.sign(deltaY))
			) {
				onDismiss();
				return;
			}
		}
		const deltaX = locate(event).x - current.startX;
		const threshold = Math.min(80, viewport.width * 0.15);
		if (current.mode === "swipe" && Math.abs(deltaX) >= threshold) {
			const navigate = deltaX < 0 ? onSwipeLeft : onSwipeRight;
			if (navigate) {
				navigate();
				return;
			}
		}
		settle();
	};

	// 嵌在容器里时入场起点相对容器中心，而不是视口中心。
	const frameRect = frame?.getBoundingClientRect();
	const origin =
		box && triggerRect && triggerRect.width > 0 && triggerRect.height > 0
			? {
					x:
						triggerRect.left +
						triggerRect.width / 2 -
						(frameRect?.left ?? 0) -
						viewport.width / 2,
					y:
						triggerRect.top +
						triggerRect.height / 2 -
						(frameRect?.top ?? 0) -
						viewport.height / 2,
					scale: Math.min(triggerRect.width / box.width, triggerRect.height / box.height),
				}
			: { x: 0, y: 0, scale: 1 };

	const imageCloseProgress = useTransform(closeProgress, (progress) =>
		isPresent ? progress : 0,
	);
	const returnX = useTransform(() => {
		const progress = imageCloseProgress.get();
		return offsetX.get() * (1 - progress) + origin.x * progress;
	});
	const returnY = useTransform(() => {
		const progress = imageCloseProgress.get();
		return offsetY.get() * (1 - progress) + origin.y * progress;
	});
	const returnScale = useTransform(() => {
		const progress = imageCloseProgress.get();
		const from = 1 - (isPresent ? dismiss.get() * 0.4 : 0);
		return from + ((triggerRect ? origin.scale : 0.85) - from) * progress;
	});
	const returnOpacity = useTransform(imageCloseProgress, (progress) =>
		triggerRect ? 1 : 1 - progress,
	);
	const imageTransform = useTransform(imageCloseProgress, (progress) => {
		const x = (flipX ? -shownScale : shownScale) * (1 - progress) + progress;
		const y = (flipY ? -shownScale : shownScale) * (1 - progress) + progress;
		return `scale(${x}, ${y}) rotate(${rotate * (1 - progress)}deg)`;
	});
	const imageTransition = useTransform(imageCloseProgress, (progress) =>
		reducedMotion || pinching || progress > 0 ? "none" : "transform 0.2s ease-out",
	);

	// 退场时单独成层，大图只画一次；平时不提升，放大后仍按实际倍率绘制
	const leaving = isPresent ? undefined : "transform, opacity";
	return (
		<motion.div
			ref={stageRef}
			custom={direction}
			variants={slideVariants}
			initial="enter"
			animate="center"
			exit="exit"
			transition={{ duration: reducedMotion ? 0 : 0.25, ease: [0.22, 0.61, 0.36, 1] }}
			className="absolute inset-0 touch-none"
			style={{ pointerEvents: isPresent ? "auto" : "none", bottom: listHeight }}
			aria-hidden={!isPresent}
			inert={!isPresent}
			onPointerDown={handlePointerDown}
			onPointerMove={handlePointerMove}
			onPointerUp={handlePointerUp}
			onPointerCancel={cancelGesture}
			onLostPointerCapture={cancelGesture}
			onClick={(event) => {
				if (
					dragged.current ||
					imagePressed.current ||
					(event.target instanceof Element &&
						event.target.closest("[data-preview-frame]"))
				) {
					event.stopPropagation();
				}
				dragged.current = false;
			}}
			onDoubleClick={(event) => {
				if (
					imagePressed.current ||
					(event.target instanceof Element &&
						event.target.closest("[data-preview-frame]"))
				) {
					// 已经变换过就还原，否则放大双击的位置。
					if (scale !== 1 || rotate !== 0 || flipX || flipY) onReset();
					else {
						anchor.current = locate(event);
						onScale(TAP_SCALE);
					}
				}
			}}
		>
			<motion.div
				className="absolute inset-0 flex items-center justify-center"
				style={{ x: returnX, y: returnY, willChange: leaving }}
			>
				<motion.div
					style={{ scale: returnScale, opacity: returnOpacity, willChange: leaving }}
				>
					{box ? (
						<motion.div
							data-preview-frame
							initial={reducedMotion || direction !== 0 ? false : origin}
							animate={{ x: 0, y: 0, scale: 1 }}
							transition={{ duration: 0.25, ease: [0.22, 0.61, 0.36, 1] }}
							className="relative shrink-0"
							style={{ width: box.width, height: box.height }}
						>
							<motion.img
								ref={imgRef}
								src={src}
								alt={alt}
								onLoad={handleLoad}
								onError={() => setFailed(true)}
								decoding="async"
								draggable={false}
								className="absolute inset-0 h-full w-full rounded-4 object-contain shadow-soft select-none"
								style={{
									opacity: ready ? 1 : 0,
									transform: imageTransform,
									transition: imageTransition,
									cursor: "grab",
								}}
							/>
							<AnimatePresence>
								{thumbnail && !ready ? (
									<motion.div
										className="pointer-events-none absolute inset-0"
										initial={{ opacity: 1 }}
										exit={{ opacity: 0 }}
										transition={{ duration: reducedMotion ? 0 : 0.15 }}
									>
										<img
											src={thumbnail}
											alt=""
											aria-hidden
											draggable={false}
											className="h-full w-full select-none object-contain"
										/>
									</motion.div>
								) : null}
							</AnimatePresence>
						</motion.div>
					) : thumbnail ? (
						<img
							src={thumbnail}
							alt=""
							aria-hidden
							draggable={false}
							data-preview-frame
							className="max-h-[90vh] max-w-[90vw] select-none object-contain"
						/>
					) : null}
				</motion.div>
			</motion.div>
			{failed ? (
				<div
					role="alert"
					className="pointer-events-none absolute inset-0 flex items-center justify-center text-foreground"
				>
					图片加载失败
				</div>
			) : !ready && !thumbnail ? (
				<div
					role="status"
					aria-label="正在加载图片"
					className="pointer-events-none absolute inset-0 flex items-center justify-center"
				>
					<div className="size-10 animate-spin rounded-full border-4 border-foreground/20 border-t-foreground" />
				</div>
			) : null}
		</motion.div>
	);
}
