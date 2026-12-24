import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { animate } from "motion/react";
import type { PointerEvent as ReactPointerEvent, Ref, RefObject } from "react";
import {
	useCallback,
	useEffect,
	useId,
	useImperativeHandle,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import type { PhotoStackImage } from "./photo-stack";
import { type PhotoStackCardMotion, PhotoStackCards } from "./photo-stack-cards";
import { usePhotoStackFlight } from "./photo-stack-flight";
import {
	type DragSample,
	FLIP_THRESHOLD_RATIO,
	getBoundaryFollowerSlot,
	getDraggedTopSlot,
	getIndexedStackSlot,
	getReleasePeakSlot,
	getScatterSlot,
	getStackCardOpacity,
	getStackSlot,
	interpolateSlot,
	type PhotoStackSlot,
	PULL_THRESHOLD_RATIO,
	RETREAT_CANCEL_RATIO,
	recentVelocity,
	recordSample,
	type StackArrangement,
	type StackDirection,
	setStackSlot,
	shouldFlip,
} from "./photo-stack-motion";
import { SLOT_SPRING, usePhotoStackSlots } from "./use-photo-stack-slots";

export type PhotoStackFormation = "idle" | "scatter" | "assemble";

export interface PhotoStackStageHandle {
	/** 切换 expanded 之前调用，记下卡片当前位置；之后卡片会从这里飞到新布局。 */
	capture: () => void;
}

export interface PhotoStackStageProps {
	ref?: Ref<PhotoStackStageHandle>;
	/** 包住舞台的定位容器，展开与收起时由舞台驱动它的高度。 */
	frameRef: RefObject<HTMLElement | null>;
	images: PhotoStackImage[];
	currentIndex: number;
	aspectClass: string;
	stageClassName?: string;
	/** 后置卡的摆法，默认 fan。 */
	arrangement?: StackArrangement;
	loading?: "eager" | "lazy";
	/** 把卡片铺成网格。 */
	expanded?: boolean;
	/** 是否渲染舞台浮动覆盖层（页码胶囊与翻页钮），默认 true。 */
	overlay?: boolean;
	/** 队形编排：scatter 逐张飞离（展开前），assemble 从散开位收拢（收起后挂载）。 */
	formation?: PhotoStackFormation;
	/** scatter 或 assemble 编排完成后触发。 */
	onFormationSettled?: () => void;
	onIndexChange: (index: number) => void;
	onImageOpen?: (index: number, triggerElement?: HTMLElement | null) => void;
}
const INSERT_MS = 220;
const RELEASE_PEAK_MS = 56;
const FADE_IN_MS = 260;
const TRANSITION_MS = Math.max(INSERT_MS, FADE_IN_MS);
const SCATTER_MS = 340;
const SCATTER_STAGGER_MS = 45;
const ASSEMBLE_STAGGLE_MS = 40;
/** 横向滚动停下这么久后，下一次滚动算新的一划。 */
const WHEEL_IDLE_MS = 120;
const WHEEL_FLIP_DISTANCE = 48;
const FORMATION_EASE = [0.22, 1, 0.36, 1] as const;
type DragCardOrigin = PhotoStackSlot & { opacity: number; rotateY: number };
/** PhotoStack 舞台：负责槽位、插入式拖拽、键盘翻页与队形编排。 */
export function PhotoStackStage({
	ref,
	frameRef,
	images,
	currentIndex,
	aspectClass,
	stageClassName,
	arrangement = "fan",
	loading,
	expanded = false,
	overlay = true,
	formation = "idle",
	onFormationSettled,
	onIndexChange,
	onImageOpen,
}: PhotoStackStageProps) {
	const safeIndex = Math.min(Math.max(currentIndex, 0), Math.max(images.length - 1, 0));
	const state =
		images.length <= 1
			? "only"
			: safeIndex === 0
				? "first"
				: safeIndex === images.length - 1
					? "last"
					: "middle";
	const stackRef = useRef<HTMLDivElement>(null);
	const pointerStartX = useRef<number | null>(null);
	const pointerMaxDelta = useRef(0);
	/** 按下的卡片或箭头，松手时没有拖动就当作点击；step 是要翻的方向，0 为打开顶图。 */
	const pressed = useRef<{ step: -1 | 0 | 1; button: HTMLButtonElement } | null>(null);
	/** 当前方向上拖得最远的位移，换向后重新计。 */
	const dragPeak = useRef(0);
	const suppressClickUntil = useRef(0);
	const suppressClickTimer = useRef(0);
	const settling = useRef(false);
	const thresholdTimer = useRef(0);
	/** 松手后短暂推迟的换张，返回换到的索引。 */
	const pendingCommit = useRef<(() => number) | null>(null);
	const transitionTimers = useRef(new Map<number, number>());
	const dragSamples = useRef<DragSample[]>([]);
	const dragOrigin = useRef({ x: 0, y: 0, rotate: 0, rotateY: 0, scale: 1 });
	const cardDragOrigins = useRef(new Map<number, DragCardOrigin>());
	/** 这一次横向滚动累计的距离；翻过一张后为 null，等惯性结束或再次发力。 */
	const wheelTravel = useRef<number | null>(0);
	const lastWheel = useRef({ time: 0, distance: 0 });
	const [stackWidth, setStackWidth] = useState(0);
	const [dragging, setDragging] = useState(false);
	const [dragDirection, setDragDirection] = useState<StackDirection | null>(null);
	const [currentOffset, setCurrentOffset] = useState(0);
	const [incomingProgress, setIncomingProgress] = useState(0);
	const [isPastThreshold, setIsPastThreshold] = useState(false);
	const layoutPrefix = useId();

	useEffect(() => {
		const stack = stackRef.current;
		// 槽位按堆叠时的宽度计算，铺成网格期间的宽度不算数。
		if (!stack || expanded) return;
		const measure = () => setStackWidth(stack.offsetWidth);
		measure();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		observer.observe(stack);
		return () => observer.disconnect();
	}, [expanded]);

	const isTransitioning = useCallback((index: number) => transitionTimers.current.has(index), []);
	const releaseTransition = useCallback((index: number) => {
		const timer = transitionTimers.current.get(index);
		if (timer !== undefined) window.clearTimeout(timer);
		transitionTimers.current.delete(index);
	}, []);
	const markTransitioning = useCallback(
		(index: number) => {
			releaseTransition(index);
			const timer = window.setTimeout(() => {
				transitionTimers.current.delete(index);
			}, TRANSITION_MS);
			transitionTimers.current.set(index, timer);
		},
		[releaseTransition],
	);
	const { motionOf, resetTop, resetCards, resetBoundary, visibleCards } = usePhotoStackSlots({
		images,
		safeIndex,
		stackWidth,
		arrangement,
		isTransitioning,
	});
	const { capture, flightOf, flying } = usePhotoStackFlight({
		expanded,
		frameRef,
		stageRef: stackRef,
		cardsAt: (width) => [
			...visibleCards.map(({ image, index, depth, axis }) => ({
				index,
				depth,
				motion: motionOf(image, index),
				slot: getStackSlot(axis, depth, width, arrangement),
				opacity: getStackCardOpacity(index, safeIndex, images.length),
			})),
			{
				index: safeIndex,
				depth: 0,
				motion: motionOf(images[safeIndex], safeIndex),
				slot: { x: 0, y: 0, rotate: 0, scale: 1 },
				opacity: 1,
			},
		],
	});
	useImperativeHandle(ref, () => ({ capture }));
	/** 展开、收起和队形编排期间不响应翻页。 */
	const locked = formation !== "idle" || expanded || flying;

	const formationTimer = useRef(0);

	// 队形编排：scatter 逐张飞离（底卡先动、顶卡殿后），assemble 从散开位逐层归位（顶卡先落）。
	useEffect(() => {
		if (formation === "idle") return;
		const width = stackWidth || 280;
		if (formation === "scatter") {
			images.forEach((_, index) => {
				markTransitioning(index);
			});
			settling.current = true;
			let lastEndMs = 0;
			visibleCards.forEach((card, order) => {
				const slot = getScatterSlot(card.axis, card.depth, width);
				const transition = {
					duration: SCATTER_MS / 1000,
					delay: (order * SCATTER_STAGGER_MS) / 1000,
					ease: FORMATION_EASE,
				};
				const value = motionOf(card.image, card.index);
				value.x.stop();
				value.y.stop();
				value.rotate.stop();
				value.rotateY.stop();
				value.scale.stop();
				value.opacity.stop();
				animate(value.x, slot.x, transition);
				animate(value.y, slot.y, transition);
				animate(value.rotate, slot.rotate, transition);
				animate(value.rotateY, 0, transition);
				animate(value.scale, slot.scale, transition);
				animate(value.opacity, 0, transition);
				lastEndMs = order * SCATTER_STAGGER_MS + SCATTER_MS;
			});
			const top = images[safeIndex];
			if (top) {
				const slot = getScatterSlot("top", 0, width);
				const transition = {
					duration: SCATTER_MS / 1000,
					delay: (visibleCards.length * SCATTER_STAGGER_MS) / 1000,
					ease: FORMATION_EASE,
				};
				const value = motionOf(top, safeIndex);
				value.x.stop();
				value.y.stop();
				value.rotate.stop();
				value.rotateY.stop();
				value.scale.stop();
				value.opacity.stop();
				animate(value.x, slot.x, transition);
				animate(value.y, slot.y, transition);
				animate(value.rotate, slot.rotate, transition);
				animate(value.rotateY, 0, transition);
				animate(value.scale, slot.scale, transition);
				animate(value.opacity, 0, transition);
				lastEndMs = visibleCards.length * SCATTER_STAGGER_MS + SCATTER_MS;
			}
			formationTimer.current = window.setTimeout(() => {
				settling.current = false;
				onFormationSettled?.();
			}, lastEndMs + 40);
			return () => window.clearTimeout(formationTimer.current);
		}
		// assemble：等舞台量宽就绪后，把卡片从散开位逐层收拢回静止槽位。
		if (!stackWidth) return;
		images.forEach((_, index) => {
			markTransitioning(index);
		});
		const assembleCard = (
			value: PhotoStackCardMotion,
			start: PhotoStackSlot,
			slot: PhotoStackSlot,
			opacity: number,
			depth: number,
		) => {
			value.x.jump(start.x);
			value.y.jump(start.y);
			value.rotate.jump(start.rotate);
			value.rotateY.jump(0);
			value.scale.jump(start.scale);
			value.opacity.jump(0);
			const transition = {
				...SLOT_SPRING,
				delay: (Math.min(depth, 2) * ASSEMBLE_STAGGLE_MS) / 1000,
			};
			animate(value.x, slot.x, transition);
			animate(value.y, slot.y, transition);
			animate(value.rotate, slot.rotate, transition);
			animate(value.rotateY, 0, transition);
			animate(value.scale, slot.scale, transition);
			animate(value.opacity, opacity, transition);
		};
		const top = images[safeIndex];
		if (top) {
			assembleCard(
				motionOf(top, safeIndex),
				getScatterSlot("top", 0, width),
				{ x: 0, y: 0, rotate: 0, scale: 1 },
				1,
				0,
			);
		}
		visibleCards.forEach((card) => {
			assembleCard(
				motionOf(card.image, card.index),
				getScatterSlot(card.axis, card.depth, width),
				getStackSlot(card.axis, card.depth, width, arrangement),
				getStackCardOpacity(card.index, safeIndex, images.length),
				card.depth,
			);
		});
		formationTimer.current = window.setTimeout(
			() => {
				onFormationSettled?.();
			},
			2 * ASSEMBLE_STAGGLE_MS + 560,
		);
		return () => window.clearTimeout(formationTimer.current);
	}, [
		arrangement,
		formation,
		images,
		markTransitioning,
		motionOf,
		onFormationSettled,
		safeIndex,
		stackWidth,
		visibleCards,
	]);

	useEffect(
		() => () => {
			window.clearTimeout(thresholdTimer.current);
			window.clearTimeout(suppressClickTimer.current);
			window.clearTimeout(formationTimer.current);
			transitionTimers.current.forEach((timer) => {
				window.clearTimeout(timer);
			});
			transitionTimers.current.clear();
		},
		[],
	);

	const insertToSlot = useCallback(
		(
			direction: -1 | 1,
			value: PhotoStackCardMotion,
			releaseVelocity = 0,
			completePullPhase = false,
			releaseDelta = value.x.get(),
		) => {
			const nextIndex = safeIndex + direction;
			if (settling.current) return;
			if (nextIndex < 0 || nextIndex >= images.length) {
				resetTop();
				resetCards();
				return;
			}
			const width = stackWidth || 280;
			const rearSide: StackDirection = direction === 1 ? "left" : "right";
			const targetSlot = getStackSlot(rearSide, 1, width, arrangement);
			const peak = getReleasePeakSlot(releaseDelta, releaseVelocity, width);
			const releaseProgress = Math.min(
				1,
				Math.abs(releaseDelta) / Math.max(1, width * PULL_THRESHOLD_RATIO),
			);
			const fadeDurationMs = Math.max(1, FADE_IN_MS * (1 - releaseProgress));
			const releaseTransition = {
				duration: INSERT_MS / 1000,
				ease: "easeOut" as const,
				times: [0, RELEASE_PEAK_MS / INSERT_MS, 1],
			};
			const settleTransition = {
				duration: INSERT_MS / 1000,
				ease: "easeOut" as const,
			};
			const opacityTransition = {
				duration: fadeDurationMs / 1000,
				ease: "linear" as const,
			};
			images.forEach((_, index) => {
				markTransitioning(index);
			});
			settling.current = true;
			value.x.stop();
			value.y.stop();
			value.rotate.stop();
			value.rotateY.stop();
			value.scale.stop();
			value.opacity.stop();
			animate(
				value.x,
				completePullPhase ? [null, peak.topSlot.x, targetSlot.x] : targetSlot.x,
				completePullPhase ? releaseTransition : settleTransition,
			);
			animate(
				value.y,
				completePullPhase ? [null, peak.topSlot.y, targetSlot.y] : targetSlot.y,
				completePullPhase ? releaseTransition : settleTransition,
			);
			animate(
				value.rotate,
				completePullPhase
					? [null, peak.topSlot.rotate, targetSlot.rotate]
					: targetSlot.rotate,
				completePullPhase ? releaseTransition : settleTransition,
			);
			animate(
				value.rotateY,
				completePullPhase ? [null, peak.rotateY, 0] : 0,
				completePullPhase ? releaseTransition : settleTransition,
			);
			animate(
				value.scale,
				completePullPhase ? [null, peak.topSlot.scale, targetSlot.scale] : targetSlot.scale,
				completePullPhase ? releaseTransition : settleTransition,
			);
			animate(value.opacity, 1, opacityTransition);
			window.clearTimeout(thresholdTimer.current);
			const commitIndex = () => {
				pendingCommit.current = null;
				onIndexChange(nextIndex);
				setDragDirection(null);
				setCurrentOffset(0);
				setIncomingProgress(0);
				setIsPastThreshold(false);
				settling.current = false;
				return nextIndex;
			};
			pendingCommit.current = commitIndex;
			if (completePullPhase) {
				thresholdTimer.current = window.setTimeout(() => {
					commitIndex();
				}, RELEASE_PEAK_MS);
			} else {
				commitIndex();
			}
			// 新顶卡的几何动画在 220ms 内到达中心。
			const nextTop = images[nextIndex];
			if (nextTop) {
				const nextTopMotion = motionOf(nextTop, nextIndex);
				nextTopMotion.x.stop();
				nextTopMotion.y.stop();
				nextTopMotion.rotate.stop();
				nextTopMotion.rotateY.stop();
				nextTopMotion.scale.stop();
				nextTopMotion.opacity.stop();
				animate(nextTopMotion.x, 0, {
					duration: INSERT_MS / 1000,
					ease: "easeOut" as const,
				});
				animate(nextTopMotion.y, 0, {
					duration: INSERT_MS / 1000,
					ease: "easeOut" as const,
				});
				animate(nextTopMotion.rotate, 0, {
					duration: INSERT_MS / 1000,
					ease: "easeOut" as const,
				});
				animate(nextTopMotion.rotateY, 0, {
					duration: INSERT_MS / 1000,
					ease: "easeOut" as const,
				});
				animate(nextTopMotion.scale, 1, {
					duration: INSERT_MS / 1000,
					ease: "easeOut" as const,
				});
				animate(nextTopMotion.opacity, 1, opacityTransition);
			}

			// 后置卡片的几何动画在 220ms 内落位；进入可见集合的卡片单独淡入。
			const maxDepth = images.length - 1;
			for (let depth = maxDepth; depth >= 1; depth -= 1) {
				const prevIdx = nextIndex - depth;
				if (prevIdx >= 0 && prevIdx !== safeIndex) {
					const cardMotion = motionOf(images[prevIdx], prevIdx);
					const slot = getStackSlot("left", depth, width, arrangement);
					cardMotion.x.stop();
					cardMotion.y.stop();
					cardMotion.rotate.stop();
					cardMotion.rotateY.stop();
					cardMotion.scale.stop();
					cardMotion.opacity.stop();
					animate(cardMotion.x, slot.x, {
						duration: INSERT_MS / 1000,
						ease: "easeOut" as const,
					});
					animate(cardMotion.y, slot.y, {
						duration: INSERT_MS / 1000,
						ease: "easeOut" as const,
					});
					animate(cardMotion.rotate, slot.rotate, {
						duration: INSERT_MS / 1000,
						ease: "easeOut" as const,
					});
					animate(cardMotion.rotateY, 0, {
						duration: INSERT_MS / 1000,
						ease: "easeOut" as const,
					});
					animate(cardMotion.scale, slot.scale, {
						duration: INSERT_MS / 1000,
						ease: "easeOut" as const,
					});
					animate(
						cardMotion.opacity,
						getStackCardOpacity(prevIdx, nextIndex, images.length),
						opacityTransition,
					);
				}
				const nextIdx = nextIndex + depth;
				if (nextIdx < images.length) {
					const cardMotion = motionOf(images[nextIdx], nextIdx);
					const slot = getStackSlot("right", depth, width, arrangement);
					cardMotion.x.stop();
					cardMotion.y.stop();
					cardMotion.rotate.stop();
					cardMotion.rotateY.stop();
					cardMotion.scale.stop();
					cardMotion.opacity.stop();
					animate(cardMotion.x, slot.x, {
						duration: INSERT_MS / 1000,
						ease: "easeOut" as const,
					});
					animate(cardMotion.y, slot.y, {
						duration: INSERT_MS / 1000,
						ease: "easeOut" as const,
					});
					animate(cardMotion.rotate, slot.rotate, {
						duration: INSERT_MS / 1000,
						ease: "easeOut" as const,
					});
					animate(cardMotion.rotateY, 0, {
						duration: INSERT_MS / 1000,
						ease: "easeOut" as const,
					});
					animate(cardMotion.scale, slot.scale, {
						duration: INSERT_MS / 1000,
						ease: "easeOut" as const,
					});
					animate(
						cardMotion.opacity,
						getStackCardOpacity(nextIdx, nextIndex, images.length),
						opacityTransition,
					);
				}
			}
		},
		[
			arrangement,
			images,
			markTransitioning,
			motionOf,
			onIndexChange,
			resetCards,
			resetTop,
			safeIndex,
			stackWidth,
		],
	);
	const suppressClick = () => {
		suppressClickUntil.current = Date.now() + 320;
		window.clearTimeout(suppressClickTimer.current);
		suppressClickTimer.current = window.setTimeout(() => {
			suppressClickUntil.current = 0;
		}, 320);
	};

	const stepCard = useCallback(
		(direction: -1 | 1) => {
			if (locked) return;
			const nextIndex = safeIndex + direction;
			if (nextIndex < 0 || nextIndex >= images.length) return;
			const top = images[safeIndex];
			if (!top) return;
			const width = stackWidth || 280;
			insertToSlot(
				direction,
				motionOf(top, safeIndex),
				0,
				true,
				direction === 1 ? -width * 0.28 : width * 0.28,
			);
		},
		[images, insertToSlot, locked, motionOf, safeIndex, stackWidth],
	);

	const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0 || locked) return;
		// 上一次的换张还没提交就又按下时先提交，这一次从新顶卡开始拖。
		let index = safeIndex;
		if (pendingCommit.current) {
			window.clearTimeout(thresholdTimer.current);
			const commit = pendingCommit.current;
			index = flushSync(commit);
		}
		settling.current = false;
		pointerStartX.current = event.clientX;
		pointerMaxDelta.current = 0;
		dragPeak.current = 0;
		const button =
			event.target instanceof Element
				? event.target.closest<HTMLButtonElement>("button[data-stack-step]")
				: null;
		pressed.current = button
			? { step: Number(button.dataset.stackStep) as -1 | 0 | 1, button }
			: null;
		dragSamples.current = [{ t: event.timeStamp, x: event.clientX }];
		cardDragOrigins.current.clear();
		setCurrentOffset(0);
		setIncomingProgress(0);
		setIsPastThreshold(false);
		setDragging(true);
		try {
			stackRef.current?.setPointerCapture(event.pointerId);
		} catch {
			// 没有捕获能力时仍可在舞台范围内回弹。
		}
		const top = images[index];
		if (top) {
			releaseTransition(index);
			const value = motionOf(top, index);
			value.x.stop();
			value.y.stop();
			value.rotate.stop();
			value.rotateY.stop();
			value.scale.stop();
			value.opacity.stop();
			// 回槽尚未完成时保留顶卡活值作为拖拽起点，避免接管瞬间归零闪跳。
			dragOrigin.current = {
				x: value.x.get(),
				y: value.y.get(),
				rotate: value.rotate.get(),
				rotateY: value.rotateY.get(),
				scale: value.scale.get(),
			};
			value.opacity.set(1);
		}
	};
	const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (pointerStartX.current === null || settling.current) return;
		const top = images[safeIndex];
		if (!top) return;
		const value = motionOf(top, safeIndex);
		const rawDelta = event.clientX - pointerStartX.current;
		pointerMaxDelta.current = Math.max(pointerMaxDelta.current, Math.abs(rawDelta));
		if (rawDelta * dragPeak.current <= 0 || Math.abs(rawDelta) > Math.abs(dragPeak.current)) {
			dragPeak.current = rawDelta;
		}
		if (pointerMaxDelta.current > 8) {
			suppressClick();
		}
		const canFlip =
			(rawDelta < 0 && safeIndex < images.length - 1) || (rawDelta > 0 && safeIndex > 0);
		const width = stackWidth || 280;
		const direction: StackDirection = rawDelta < 0 ? "right" : "left";
		const result = getDraggedTopSlot(rawDelta, width, canFlip);
		const { topSlot: rawTopSlot, rotateY, isPastThreshold: past, pullProgress } = result;
		const originWeight = 1 - pullProgress;
		const topSlot: PhotoStackSlot = {
			x: rawTopSlot.x + dragOrigin.current.x,
			y: rawTopSlot.y + dragOrigin.current.y * originWeight,
			rotate: rawTopSlot.rotate + dragOrigin.current.rotate * originWeight,
			scale: rawTopSlot.scale + (dragOrigin.current.scale - 1) * originWeight,
		};
		setCurrentOffset(topSlot.x);
		setIncomingProgress(canFlip ? pullProgress : 0);
		setIsPastThreshold(canFlip && past);
		setDragDirection(direction);
		setStackSlot(value, topSlot);
		value.rotateY.set(rotateY + dragOrigin.current.rotateY * originWeight);
		recordSample(dragSamples.current, event.timeStamp, event.clientX);
		visibleCards.forEach((card) => {
			const cardValue = motionOf(card.image, card.index);
			let cardOrigin = cardDragOrigins.current.get(card.index);
			if (!cardOrigin) {
				releaseTransition(card.index);
				cardValue.x.stop();
				cardValue.y.stop();
				cardValue.rotate.stop();
				cardValue.rotateY.stop();
				cardValue.scale.stop();
				cardValue.opacity.stop();
				// 回槽动画尚未完成时以活值为起点，接管拖拽不发生位置跳变。
				cardOrigin = {
					x: cardValue.x.get(),
					y: cardValue.y.get(),
					rotate: cardValue.rotate.get(),
					rotateY: cardValue.rotateY.get(),
					scale: cardValue.scale.get(),
					opacity: cardValue.opacity.get(),
				};
				cardDragOrigins.current.set(card.index, cardOrigin);
			}
			const nextIndex = safeIndex + (rawDelta < 0 ? 1 : -1);
			const targetSlot = getIndexedStackSlot(card.index, nextIndex, width, arrangement);
			const slot = canFlip
				? interpolateSlot(cardOrigin, targetSlot, pullProgress)
				: getBoundaryFollowerSlot(cardOrigin, topSlot.x, card.depth);
			const targetOpacity = canFlip
				? getStackCardOpacity(card.index, nextIndex, images.length)
				: cardOrigin.opacity;
			const opacity =
				cardOrigin.opacity + (targetOpacity - cardOrigin.opacity) * pullProgress;
			setStackSlot(cardValue, slot, opacity);
			cardValue.rotateY.set(
				canFlip ? cardOrigin.rotateY * (1 - pullProgress) : cardOrigin.rotateY,
			);
		});
	};

	const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (pointerStartX.current === null) return;
		const rawDelta = event.clientX - pointerStartX.current;
		const maxDelta = Math.max(pointerMaxDelta.current, Math.abs(rawDelta));
		const press = pressed.current;
		pointerStartX.current = null;
		pointerMaxDelta.current = 0;
		pressed.current = null;
		setDragging(false);
		const top = images[safeIndex];
		if (!top) return;
		const value = motionOf(top, safeIndex);
		const lastSample = dragSamples.current.at(-1);
		if (!lastSample || lastSample.x !== event.clientX) {
			recordSample(dragSamples.current, event.timeStamp, event.clientX);
		}
		const direction: -1 | 1 = rawDelta < 0 ? 1 : -1;
		const canFlip =
			(direction === 1 && safeIndex < images.length - 1) ||
			(direction === -1 && safeIndex > 0);
		const width = stackWidth || 280;
		const flipThreshold = Math.min(width * FLIP_THRESHOLD_RATIO, 80);
		const retreat =
			rawDelta * dragPeak.current > 0 ? Math.abs(dragPeak.current) - Math.abs(rawDelta) : 0;
		const vel = recentVelocity(dragSamples.current, 160, event.timeStamp);
		const flipped = shouldFlip(
			rawDelta,
			vel,
			flipThreshold,
			canFlip,
			retreat,
			width * RETREAT_CANCEL_RATIO,
		);
		if (flipped) {
			const releaseVelocity = vel;
			const completePullPhase = Math.abs(rawDelta) < width * PULL_THRESHOLD_RATIO;
			if (!completePullPhase) setIsPastThreshold(true);
			insertToSlot(direction, value, releaseVelocity, completePullPhase, rawDelta);
		} else {
			if (canFlip || maxDelta === 0) {
				resetTop();
				resetCards();
			} else {
				resetBoundary();
			}
			setCurrentOffset(0);
			setIncomingProgress(0);
			setIsPastThreshold(false);
		}
		if (!settling.current) setDragDirection(null);
		try {
			if (stackRef.current?.hasPointerCapture(event.pointerId))
				stackRef.current.releasePointerCapture(event.pointerId);
		} catch {
			// 捕获已经失效时无需处理。
		}
		cardDragOrigins.current.clear();
		// setPointerCapture 会把真实浏览器的合成 click 重定向到舞台容器而非卡片按钮；
		// 纯点击（位移 ≤ 8px）在此直接响应并抑制随后的原生 click，避免丢点击或双触发。
		if (!flipped && maxDelta <= 8 && press) {
			suppressClick();
			if (press.step === 0) onImageOpen?.(safeIndex, press.button);
			else stepCard(press.step);
		}
	};

	const onPointerCancel = () => {
		if (pointerStartX.current === null) return;
		pointerStartX.current = null;
		pointerMaxDelta.current = 0;
		pressed.current = null;
		setDragging(false);
		setDragDirection(null);
		setCurrentOffset(0);
		setIncomingProgress(0);
		setIsPastThreshold(false);
		cardDragOrigins.current.clear();
		suppressClick();
		resetTop();
		resetCards();
	};

	const onWheel = (event: WheelEvent) => {
		if (locked || images.length <= 1) return;
		if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) * 1.2) return;
		// 不让浏览器把横向滚动当成前进后退。
		event.preventDefault();
		const distance = Math.abs(event.deltaX);
		const { time, distance: previous } = lastWheel.current;
		const idle = event.timeStamp - time > WHEEL_IDLE_MS;
		// 惯性只会越来越小，变大说明手指又划了一次。
		if (idle || (wheelTravel.current === null && distance > previous * 1.4 + 4)) {
			wheelTravel.current = 0;
		}
		lastWheel.current = { time: event.timeStamp, distance };
		if (wheelTravel.current === null) return;
		wheelTravel.current += event.deltaX;
		if (Math.abs(wheelTravel.current) < WHEEL_FLIP_DISTANCE) return;
		const direction = wheelTravel.current > 0 ? 1 : -1;
		wheelTravel.current = null;
		if (pendingCommit.current) {
			window.clearTimeout(thresholdTimer.current);
			flushSync(pendingCommit.current);
		}
		stepRef.current(direction);
	};
	const wheelRef = useRef(onWheel);
	const stepRef = useRef(stepCard);
	useLayoutEffect(() => {
		wheelRef.current = onWheel;
		stepRef.current = stepCard;
	});
	// React 的 onWheel 是被动监听，不能阻止默认行为。
	useEffect(() => {
		const stack = stackRef.current;
		if (!stack) return;
		const listener = (event: WheelEvent) => wheelRef.current(event);
		stack.addEventListener("wheel", listener, { passive: false });
		return () => stack.removeEventListener("wheel", listener);
	}, []);
	if (images.length === 0) return null;

	return (
		<div
			ref={stackRef}
			role="group"
			// 方向键翻页需要让舞台自身可被键盘聚焦。
			tabIndex={expanded ? undefined : 0}
			aria-label={
				expanded
					? `共 ${images.length} 项`
					: `第 ${safeIndex + 1} 项，共 ${images.length} 项`
			}
			data-stack-state={state}
			data-current-index={safeIndex}
			data-drag-direction={dragDirection ?? "none"}
			data-transition="cover"
			className={cn(
				"relative isolate select-none",
				expanded
					? cn(
							"grid w-full gap-1",
							images.length === 2 || images.length === 4
								? "grid-cols-2"
								: "grid-cols-3",
						)
					: cn(
							"mx-auto w-[72%] touch-pan-y",
							dragging ? "cursor-grabbing" : "cursor-grab",
							aspectClass,
							stageClassName,
						),
				formation !== "idle" && "pointer-events-none",
			)}
			data-current-offset={currentOffset}
			data-incoming-progress={incomingProgress}
			onKeyDown={(event) => {
				if (locked) return;
				if (event.key === "ArrowLeft" && safeIndex > 0) {
					event.preventDefault();
					stepCard(-1);
				}
				if (event.key === "ArrowRight" && safeIndex < images.length - 1) {
					event.preventDefault();
					stepCard(1);
				}
			}}
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerUp}
			onPointerCancel={onPointerCancel}
			onLostPointerCapture={onPointerCancel}
		>
			<PhotoStackCards
				visibleCards={visibleCards}
				current={images[safeIndex]}
				currentIndex={safeIndex}
				stackWidth={stackWidth}
				arrangement={arrangement}
				layoutPrefix={layoutPrefix}
				motionOf={motionOf}
				flightOf={flightOf}
				onCurrentClick={(trigger) => {
					if (Date.now() >= suppressClickUntil.current) onImageOpen?.(safeIndex, trigger);
				}}
				onAdjacentClick={(dir) => {
					if (Date.now() >= suppressClickUntil.current) stepCard(dir);
				}}
				dragDirection={dragDirection}
				isPastThreshold={isPastThreshold}
				currentLoading={loading}
				scattered={formation === "assemble"}
				expanded={expanded}
				flying={flying}
				onGridClick={
					onImageOpen
						? (index, trigger) => {
								onIndexChange(index);
								onImageOpen(index, trigger);
							}
						: undefined
				}
			/>
			{overlay && !expanded && !flying ? (
				<>
					{safeIndex > 0 ? (
						<button
							type="button"
							aria-label="上一张"
							data-stack-step={-1}
							onClick={(event) => {
								// 鼠标和触屏的点击在松手时已经处理，这里只剩键盘和读屏。
								if (event.detail === 0) stepCard(-1);
							}}
							className="absolute inset-s-2 top-1/2 z-110 flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-card/85 text-foreground shadow-sm backdrop-blur-sm transition-opacity duration-200 starting:opacity-0 hover:bg-card focus-visible:outline-2 focus-visible:outline-ring md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
						>
							<ChevronLeft {...iconProps(16)} />
						</button>
					) : null}
					{safeIndex < images.length - 1 ? (
						<button
							type="button"
							aria-label="下一张"
							data-stack-step={1}
							onClick={(event) => {
								// 鼠标和触屏的点击在松手时已经处理，这里只剩键盘和读屏。
								if (event.detail === 0) stepCard(1);
							}}
							className="absolute inset-e-2 top-1/2 z-110 flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-card/85 text-foreground shadow-sm backdrop-blur-sm transition-opacity duration-200 starting:opacity-0 hover:bg-card focus-visible:outline-2 focus-visible:outline-ring md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
						>
							<ChevronRight {...iconProps(16)} />
						</button>
					) : null}
					<div className="pointer-events-none absolute bottom-3 inset-s-3 z-110 rounded-full bg-card/80 px-2 py-0.5 font-mono text-[10px] text-foreground/90 backdrop-blur-sm transition-opacity duration-200 starting:opacity-0">
						{safeIndex + 1} / {images.length}
					</div>
				</>
			) : null}
		</div>
	);
}
