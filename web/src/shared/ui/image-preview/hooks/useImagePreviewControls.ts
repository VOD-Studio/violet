import { useMotionValue } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ImagePreviewProps } from "../types/image-preview-types";

interface UseImagePreviewControlsProps {
	open: boolean;
	images: string[];
	currentIndex: number;
	onIndexChange?: (index: number) => void;
	onClose: () => void;
	wheelAction: NonNullable<ImagePreviewProps["wheelAction"]>;
}

const WHEEL_ZOOM_SENSITIVITY = 0.002;
/** 缩放范围。尺寸比屏幕大得多的图可以放到原始像素，上限由图片给出。 */
export const MIN_SCALE = 1;
export const MAX_SCALE = 6;
const ZOOM_STEP = 1.5;

/** 页面上正在输入时，单个字母的快捷键不接管。 */
const isTyping = (target: EventTarget | null) =>
	target instanceof HTMLElement &&
	(target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/** 预览上面又开了别的弹窗，按键归它。 */
export const inOtherDialog = (target: EventTarget | null) => {
	const dialog = target instanceof Element ? target.closest('[role="dialog"]') : null;
	return dialog !== null && dialog.getAttribute("aria-label") !== "图片预览";
};

/**
 * 管理循环导航、图像变换与预览期间的键盘操作。
 *
 * @returns 当前图像状态与统一的导航、变换操作。
 */
export function useImagePreviewControls({
	open,
	images,
	currentIndex,
	onIndexChange,
	onClose,
	wheelAction,
}: UseImagePreviewControlsProps) {
	const [index, setIndex] = useState(currentIndex);
	const indexRef = useRef(currentIndex);
	const [direction, setDirection] = useState(0);
	const [scale, setScale] = useState(1);
	const scaleRef = useRef(1);
	const closeProgress = useMotionValue(0);
	const wheelClosed = useRef(false);
	const updateScale = useCallback((next: number) => {
		scaleRef.current = next;
		setScale(next);
	}, []);
	const [maxScale, setMaxScale] = useState(MAX_SCALE);
	const maxScaleRef = useRef(maxScale);
	const handleMaxScale = useCallback((next: number) => {
		maxScaleRef.current = next;
		setMaxScale(next);
	}, []);
	const [rotate, setRotate] = useState(0);
	const [flipX, setFlipX] = useState(false);
	const [flipY, setFlipY] = useState(false);
	// 重置缩放/旋转/翻转为初始状态（图片位置在 ImagePreviewImage 内自行重置）
	const handleReset = useCallback(() => {
		closeProgress.set(0);
		wheelClosed.current = false;
		updateScale(1);
		setRotate(0);
		setFlipX(false);
		setFlipY(false);
	}, [closeProgress, updateScale]);

	const [resetKey, setResetKey] = useState(0);
	/** 连同图片位置一起回到刚打开的样子。 */
	const handleRestore = useCallback(() => {
		handleReset();
		setResetKey((current) => current + 1);
	}, [handleReset]);

	const wasOpen = useRef(false);
	useLayoutEffect(() => {
		const opening = open && !wasOpen.current;
		wasOpen.current = open;
		if (!opening && currentIndex === indexRef.current) return;
		setDirection(opening ? 0 : Math.sign(currentIndex - indexRef.current));
		indexRef.current = currentIndex;
		setIndex(currentIndex);
		handleReset();
	}, [open, currentIndex, handleReset]);

	const handleSelect = useCallback(
		(nextIndex: number, nextDirection = Math.sign(nextIndex - indexRef.current)) => {
			if (nextIndex === indexRef.current) return;
			indexRef.current = nextIndex;
			setDirection(nextDirection);
			setIndex(nextIndex);
			handleReset();
			onIndexChange?.(nextIndex);
		},
		[onIndexChange, handleReset],
	);

	const handlePrevious = useCallback(() => {
		if (images.length <= 1) return;
		handleSelect((indexRef.current + images.length - 1) % images.length, -1);
	}, [images.length, handleSelect]);

	const handleNext = useCallback(() => {
		if (images.length <= 1) return;
		handleSelect((indexRef.current + 1) % images.length, 1);
	}, [images.length, handleSelect]);

	const handleZoomIn = useCallback(() => {
		closeProgress.set(0);
		updateScale(Math.min(scaleRef.current * ZOOM_STEP, maxScaleRef.current));
	}, [closeProgress, updateScale]);

	const handleZoomOut = useCallback(() => {
		closeProgress.set(0);
		updateScale(Math.max(scaleRef.current / ZOOM_STEP, MIN_SCALE));
	}, [closeProgress, updateScale]);

	// 转过去以后按新的方向重新适配，不沿用之前的放大
	const handleRotateLeft = useCallback(() => {
		updateScale(1);
		setRotate((prev) => prev - 90);
	}, [updateScale]);

	const handleRotateRight = useCallback(() => {
		updateScale(1);
		setRotate((prev) => prev + 90);
	}, [updateScale]);

	const handleFlipX = useCallback(() => {
		setFlipX((prev) => !prev);
	}, []);

	const handleFlipY = useCallback(() => {
		setFlipY((prev) => !prev);
	}, []);

	const handleWheel = useCallback(
		(delta: number) => {
			if (!open || delta === 0) return;
			if (wheelAction === "zoom") {
				updateScale(
					Math.max(
						MIN_SCALE,
						Math.min(
							maxScaleRef.current,
							scaleRef.current * Math.exp(-delta * WHEEL_ZOOM_SENSITIVITY),
						),
					),
				);
			} else if (!wheelClosed.current) {
				wheelClosed.current = true;
				onClose();
			}
		},
		[open, wheelAction, updateScale, onClose],
	);

	useEffect(() => {
		if (!open) return;

		const handleKeyDown = (e: KeyboardEvent) => {
			// 刷新、页面缩放等浏览器快捷键照常使用
			if (e.ctrlKey || e.metaKey || e.altKey) return;
			if (inOtherDialog(e.target)) return;
			if (e.key !== "Escape" && isTyping(e.target)) return;
			switch (e.key) {
				case "Escape":
					onClose();
					e.preventDefault();
					break;
				case "ArrowLeft":
					e.preventDefault();
					handlePrevious();
					break;
				case "ArrowRight":
					e.preventDefault();
					handleNext();
					break;
				case "+":
				case "=":
					handleZoomIn();
					break;
				case "-":
					handleZoomOut();
					break;
				case "0":
					handleRestore();
					break;
				case "r":
				case "R":
					handleRotateRight();
					break;
				case "h":
				case "H":
					handleFlipX();
					break;
			}
		};

		window.addEventListener("keydown", handleKeyDown);
		return () => {
			window.removeEventListener("keydown", handleKeyDown);
		};
	}, [
		open,
		onClose,
		handlePrevious,
		handleNext,
		handleZoomIn,
		handleZoomOut,
		handleRestore,
		handleRotateRight,
		handleFlipX,
	]);

	return {
		index,
		scale,
		maxScale,
		handleScale: updateScale,
		handleMaxScale,
		closeProgress,
		rotate,
		flipX,
		flipY,
		direction,
		handleSelect,
		handlePrevious,
		handleNext,
		handleZoomIn,
		handleZoomOut,
		handleWheel,
		handleRotateLeft,
		handleRotateRight,
		handleFlipX,
		handleFlipY,
		handleRestore,
		resetKey,
	};
}
