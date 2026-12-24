import {
	type AnimationPlaybackControls,
	animate,
	type MotionValue,
	motionValue,
} from "motion/react";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MotionBundle, PhotoStackSlot } from "./photo-stack-motion";

/** 卡片内层在展开与收起途中的位移和尺寸，尺寸为 "100%" 时与卡片重合。 */
export interface CardFlight {
	x: MotionValue<number>;
	y: MotionValue<number>;
	rotate: MotionValue<number>;
	width: MotionValue<number | string>;
	height: MotionValue<number | string>;
	opacity: MotionValue<number>;
}

/** 卡片占位的几何，不含任何 transform。 */
export interface CardBox {
	left: number;
	top: number;
	width: number;
	height: number;
}

/** 卡片在容器坐标系里看上去的样子，x、y 为中心点。 */
export interface CardPose {
	x: number;
	y: number;
	width: number;
	height: number;
	rotate: number;
}

/** 内层相对卡片左上角的几何。 */
export type InnerPose = CardPose;

const RAD = Math.PI / 180;
const STILL_SLOT: PhotoStackSlot = { x: 0, y: 0, rotate: 0, scale: 1 };

const turn = (x: number, y: number, degrees: number) => {
	const cos = Math.cos(degrees * RAD);
	const sin = Math.sin(degrees * RAD);
	return { x: x * cos - y * sin, y: x * sin + y * cos };
};

/** 由占位、堆叠槽位和内层几何得到卡片看上去的位置。 */
export function toPose(box: CardBox, slot: PhotoStackSlot, inner?: InnerPose): CardPose {
	const { width, height } = inner ?? box;
	const offset = turn(
		((inner?.x ?? 0) + width / 2 - box.width / 2) * slot.scale,
		((inner?.y ?? 0) + height / 2 - box.height / 2) * slot.scale,
		slot.rotate,
	);
	return {
		x: box.left + box.width / 2 + slot.x + offset.x,
		y: box.top + box.height / 2 + slot.y + offset.y,
		width: width * slot.scale,
		height: height * slot.scale,
		rotate: slot.rotate + (inner?.rotate ?? 0),
	};
}

/** toPose 的逆运算：要让卡片看上去停在 pose，内层应该怎么摆。 */
export function toInner(box: CardBox, slot: PhotoStackSlot, pose: CardPose): InnerPose {
	const width = pose.width / slot.scale;
	const height = pose.height / slot.scale;
	const offset = turn(
		pose.x - box.left - box.width / 2 - slot.x,
		pose.y - box.top - box.height / 2 - slot.y,
		-slot.rotate,
	);
	return {
		x: offset.x / slot.scale + (box.width - width) / 2,
		y: offset.y / slot.scale + (box.height - height) / 2,
		width,
		height,
		rotate: pose.rotate - slot.rotate,
	};
}

/** 进度从 0 到 1，差千分之几已看不出来，早些收尾才能尽快恢复翻页。 */
const FLIGHT_SPRING = {
	type: "spring",
	visualDuration: 0.36,
	bounce: 0.14,
	restDelta: 0.004,
	restSpeed: 0.05,
} as const;
/** 容器高度不回弹，否则下方内容会跟着上下抖动。 */
const HEIGHT_SPRING = { type: "spring", visualDuration: 0.36, bounce: 0, restDelta: 0.5 } as const;
const STAGGER_S = 0.022;

const slotOf = (value: MotionBundle): PhotoStackSlot => ({
	x: value.x.get(),
	y: value.y.get(),
	rotate: value.rotate.get(),
	scale: value.scale.get(),
});

function rest(flight: CardFlight) {
	flight.x.jump(0);
	flight.y.jump(0);
	flight.rotate.jump(0);
	flight.width.jump("100%");
	flight.height.jump("100%");
	flight.opacity.jump(1);
}

export interface FlightCard {
	index: number;
	/** 离顶卡越近越先出发。 */
	depth: number;
	motion: MotionBundle;
	/** 收起后停在的堆叠槽位与透明度。 */
	slot: PhotoStackSlot;
	opacity: number;
}

export interface UsePhotoStackFlightOptions {
	expanded: boolean;
	/** 高度随展开、收起变化的容器，须为舞台的定位父级。 */
	frameRef: RefObject<HTMLElement | null>;
	stageRef: RefObject<HTMLElement | null>;
	/** 按收起后的舞台宽度给出全部卡片。 */
	cardsAt: (stageWidth: number) => FlightCard[];
}

/**
 * 让每张照片在堆叠与网格之间直接飞过去。
 *
 * 切换 expanded 之前先调用 capture 记下当前画面；布局变化后，卡片从记下的位置飞到新位置。
 * 途中可以再次切换，从看到的位置折返。没有调用 capture 时直接到位。
 */
export function usePhotoStackFlight({
	expanded,
	frameRef,
	stageRef,
	cardsAt,
}: UsePhotoStackFlightOptions) {
	const flights = useRef(new Map<number, CardFlight>());
	const captured = useRef<{
		height: number;
		poses: Map<number, CardPose & { opacity: number }>;
	} | null>(null);
	const running = useRef<AnimationPlaybackControls[]>([]);
	const [flying, setFlying] = useState(false);

	const flightOf = useCallback((index: number) => {
		let flight = flights.current.get(index);
		if (!flight) {
			flight = {
				x: motionValue(0),
				y: motionValue(0),
				rotate: motionValue(0),
				width: motionValue<number | string>("100%"),
				height: motionValue<number | string>("100%"),
				opacity: motionValue(1),
			};
			flights.current.set(index, flight);
		}
		return flight;
	}, []);

	const boxOf = (index: number): CardBox | null => {
		const stage = stageRef.current;
		const card = stage?.querySelector<HTMLElement>(`[data-card-index="${index}"]`);
		if (!stage || !card) return null;
		return {
			left: stage.offsetLeft + card.offsetLeft,
			top: stage.offsetTop + card.offsetTop,
			width: card.offsetWidth,
			height: card.offsetHeight,
		};
	};

	const stop = () => {
		for (const controls of running.current) controls.stop();
		running.current = [];
	};

	const capture = () => {
		const frame = frameRef.current;
		const stage = stageRef.current;
		if (!frame || !stage) return;
		stop();
		const poses = new Map<number, CardPose & { opacity: number }>();
		for (const { index, motion } of cardsAt(stage.offsetWidth)) {
			const box = boxOf(index);
			if (!box) continue;
			const flight = flightOf(index);
			const width = flight.width.get();
			const height = flight.height.get();
			const inner =
				typeof width === "number" && typeof height === "number"
					? {
							x: flight.x.get(),
							y: flight.y.get(),
							rotate: flight.rotate.get(),
							width,
							height,
						}
					: undefined;
			poses.set(index, {
				...toPose(box, expanded ? STILL_SLOT : slotOf(motion), inner),
				opacity: flight.opacity.get() * (expanded ? 1 : motion.opacity.get()),
			});
		}
		captured.current = { height: frame.offsetHeight, poses };
		setFlying(true);
	};

	// biome-ignore lint/correctness/useExhaustiveDependencies: 只在展开状态变化后起飞，其余取当次渲染的值。
	useLayoutEffect(() => {
		const from = captured.current;
		const frame = frameRef.current;
		const stage = stageRef.current;
		captured.current = null;
		if (!from || !frame || !stage) return;
		frame.style.height = "";
		const targetHeight = frame.offsetHeight;
		const controls: AnimationPlaybackControls[] = [];
		const fades: AnimationPlaybackControls[] = [];
		for (const { index, depth, motion, slot, opacity } of cardsAt(stage.offsetWidth)) {
			const box = boxOf(index);
			const pose = from.poses.get(index);
			const flight = flightOf(index);
			if (!box || !pose) {
				rest(flight);
				continue;
			}
			const transition = { ...FLIGHT_SPRING, delay: Math.min(depth, 6) * STAGGER_S };
			if (expanded) {
				flight.opacity.jump(pose.opacity);
				fades.push(animate(flight.opacity, 1, { duration: 0.12 }));
			} else {
				motion.x.jump(slot.x);
				motion.y.jump(slot.y);
				motion.rotate.jump(slot.rotate);
				motion.rotateY.jump(0);
				motion.scale.jump(slot.scale);
				motion.opacity.jump(pose.opacity);
				flight.opacity.jump(1);
				// 不露边的卡片贴近堆叠后才淡出，否则像是凭空消失。
				fades.push(
					animate(
						motion.opacity,
						opacity,
						opacity < 1 ? { duration: 0.14, delay: 0.24 } : { duration: 0.12 },
					),
				);
			}
			const start = toInner(box, expanded ? STILL_SLOT : slot, pose);
			const step = (progress: number) => {
				const left = 1 - progress;
				flight.x.set(start.x * left);
				flight.y.set(start.y * left);
				flight.rotate.set(start.rotate * left);
				flight.width.set(start.width * left + box.width * progress);
				flight.height.set(start.height * left + box.height * progress);
			};
			step(0);
			controls.push(
				animate(0, 1, { ...transition, onUpdate: step, onComplete: () => rest(flight) }),
			);
		}
		frame.style.height = `${from.height}px`;
		controls.push(
			animate(from.height, targetHeight, {
				...HEIGHT_SPRING,
				onUpdate: (height) => {
					frame.style.height = `${height}px`;
				},
				onComplete: () => {
					frame.style.height = "";
				},
			}),
		);
		const started = [...controls, ...fades];
		running.current = started;
		// 不等透明度：槽位重算时会接管并停掉它，停掉的动画不会报告完成。
		void Promise.all(controls).then(() => {
			if (running.current === started) setFlying(false);
		});
	}, [expanded]);

	useEffect(
		() => () => {
			for (const controls of running.current) controls.stop();
		},
		[],
	);

	return { capture, flightOf, flying };
}
