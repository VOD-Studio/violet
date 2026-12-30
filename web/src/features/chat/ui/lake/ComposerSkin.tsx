import { motion, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useEffect, useRef } from "react";
import { useChatMotion } from "../../hooks/use-chat-motion";
import { springSet, springStop, springTo } from "../../lib/spring";
import { COMPOSER_RADIUS, composerBump, composerInset, composerNeck } from "./composer-neck";

const WIDTH = 120;

/**
 * 输入栏的底：右端平时与圆钮连着，有内容要发时分出去；消息飞出去时上沿跟着鼓一下。
 *
 * @remarks 铺满定位父元素，圆钮自己画在右下角。
 */
export function ComposerSkin({ split }: { split: boolean }) {
	const reduced = useReducedMotion();
	const chatMotion = useChatMotion();
	const root = useRef<HTMLDivElement>(null);
	const bump = useRef<SVGPathElement>(null);
	const spring = useSpring(split ? 1 : 0, { stiffness: 300, damping: 19 });
	const right = useTransform(spring, composerInset);
	const neck = useTransform(spring, (value) => composerNeck(value, WIDTH));
	useEffect(() => {
		if (reduced) spring.jump(split ? 1 : 0);
		else spring.set(split ? 1 : 0);
	}, [split, reduced, spring]);
	useEffect(() => {
		if (!chatMotion) return;
		const swell = {
			height: 0,
			at: 0,
			width: 0,
			paint: () =>
				bump.current?.setAttribute("d", composerBump(swell.height, swell.at, swell.width)),
		};
		const stop = chatMotion.onLaunch((x) => {
			const box = root.current?.getBoundingClientRect();
			if (!box) return;
			swell.width = box.width - composerInset(1);
			swell.at = x - box.left;
			springSet(swell, "height", 20);
			springTo(swell, "height", 0, { stiffness: 260, damping: 9 });
		});
		return () => {
			stop();
			springStop(swell);
		};
	}, [chatMotion]);
	return (
		<div ref={root} aria-hidden="true" className="pointer-events-none absolute inset-0">
			<motion.div
				style={{ right, borderRadius: COMPOSER_RADIUS }}
				className="absolute inset-y-0 left-0 bg-card shadow-[0_5px_20px_var(--lake-shade)]"
			/>
			<svg
				aria-hidden="true"
				className="absolute top-0 left-0 size-px overflow-visible fill-card"
			>
				<path ref={bump} />
			</svg>
			<svg
				aria-hidden="true"
				width={WIDTH}
				height={COMPOSER_RADIUS * 2}
				className="absolute right-0 bottom-0 fill-card"
			>
				<motion.path d={neck} />
			</svg>
		</div>
	);
}
