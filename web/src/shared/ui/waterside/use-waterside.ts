import { parseCrop } from "@shared/lib/crop-url";
import { contentImageUrl } from "@shared/lib/image-url";
import { prefersReducedMotion } from "@shared/lib/spring";
import { useWaterScene, useWaterStage } from "@shared/ui/water-stage";
import { type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { type CoverMotion, createCoverMotion } from "./cover-motion";
import { createMirrorPainter, MIRROR_DEPTH, type MirrorItem } from "./mirror-painter";

/** 倒影在水里晃，用小图就够。 */
const MIRROR_WIDTH = 480;
/** 水线露出视口这么多才算滚到。 */
const REACH = "0px 0px -10% 0px";
/** 倒影的上沿比水线高出这么多，晃动时不露底。 */
const MIRROR_OVERLAP = 6;

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** 立在水边的一张封面。 */
export interface WatersideCover {
	/** 与元素上的 `data-cover` 对应。 */
	key: string;
	/** 封面地址，没有封面为空串。 */
	image: string;
}

export interface WatersideOptions {
	/** 封面所在的容器，里面带 `data-cover` 的元素底边都站在水线上。容器里可以有好几排，各用各的一份。 */
	rowRef: RefObject<HTMLElement | null>;
	/** 倒影铺在这里，左边对齐这一排，水线在它上沿往下 6px。 */
	mirrorRef: RefObject<HTMLElement | null>;
	covers: readonly WatersideCover[];
	/** 各张站的位置，变了就弹到新位置。 */
	arrangement: string;
	/**
	 * 倒影最深多少像素。
	 *
	 * @default 188
	 */
	depth?: number;
	/** 还没滚到的先沉在水里，滚到才升起来。传字符串时是判断滚到用的 `rootMargin`。 */
	riseOnReach?: boolean | string;
}

/**
 * 一排立在水边的封面：刚打开时从水里升起，换位时弹过去，水里有跟着动的倒影。
 * 位置和大小由样式决定，脚本没就绪时靠样式动画升起。要放在 `WaterStageProvider` 里。
 */
export function useWaterside({
	rowRef,
	mirrorRef,
	covers,
	arrangement,
	depth = MIRROR_DEPTH,
	riseOnReach = false,
}: WatersideOptions): RefObject<CoverMotion | null> {
	const motionRef = useRef<CoverMotion | null>(null);
	const stage = useWaterStage();

	const mirrored = (): MirrorItem[] =>
		covers.flatMap(({ key, image }) => {
			const pose = motionRef.current?.pose(key);
			if (!pose) return [];
			return {
				key,
				source: image ? contentImageUrl(image, { width: MIRROR_WIDTH }) : null,
				crop: parseCrop(image),
				x: pose.x,
				width: pose.width,
				height: pose.height,
				sunk: Math.min(pose.height, Math.max(0, pose.sunk)),
			};
		});
	// 每帧重新读，换了封面也不用重开画布
	const readItems = useEffectEvent(mirrored);
	const readDepth = useEffectEvent(() => depth);
	const mirrorScene = useWaterScene(mirrorRef, {
		open: (gl, redraw) => createMirrorPainter(gl, redraw, readItems, readDepth),
		maxRatio: 2,
	});

	const splash = useEffectEvent((x: number, strength: number) => {
		const mirror = mirrorRef.current?.getBoundingClientRect();
		if (mirror) stage?.drop(mirror.left + x, mirror.top + MIRROR_OVERLAP, strength);
	});

	const owns = useEffectEvent((key: string) => covers.some((cover) => cover.key === key));

	useIsomorphicLayoutEffect(() => {
		const row = rowRef.current;
		const mirror = mirrorRef.current;
		if (!row || !mirror) return;
		const sunken =
			riseOnReach !== false &&
			!prefersReducedMotion() &&
			typeof IntersectionObserver !== "undefined" &&
			mirror.getBoundingClientRect().top > window.innerHeight;
		const motion = createCoverMotion(row, {
			onMove: () => mirrorScene.current?.redraw(),
			splash: (x, strength) => splash(x, strength),
			owns: (key) => owns(key),
			sunken,
		});
		motionRef.current = motion;
		motion.sync();
		const resized = new ResizeObserver(() => motion.resize());
		resized.observe(row);
		const reached = sunken
			? new IntersectionObserver(
					([entry]) => {
						if (!entry?.isIntersecting) return;
						reached?.disconnect();
						motion.rise();
					},
					{ rootMargin: riseOnReach === true ? REACH : riseOnReach },
				)
			: null;
		// 倒影的上沿就是水线，水线进了视口封面才从那里升起来
		reached?.observe(mirror);
		return () => {
			resized.disconnect();
			reached?.disconnect();
			motion.dispose();
			motionRef.current = null;
		};
	}, [rowRef, mirrorRef, mirrorScene, riseOnReach]);

	useIsomorphicLayoutEffect(() => {
		motionRef.current?.sync();
	}, [arrangement]);

	return motionRef;
}
