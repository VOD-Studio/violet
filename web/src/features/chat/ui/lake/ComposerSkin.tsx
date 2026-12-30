import { motion, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useEffect } from "react";
import { COMPOSER_RADIUS, composerInset, composerNeck } from "./composer-neck";

const WIDTH = 120;

/**
 * 输入栏的底：右端平时与圆钮连着，有内容要发时分出去。
 *
 * @remarks 铺满定位父元素，圆钮自己画在右下角。
 */
export function ComposerSkin({ split }: { split: boolean }) {
	const reduced = useReducedMotion();
	const spring = useSpring(split ? 1 : 0, { stiffness: 300, damping: 19 });
	const right = useTransform(spring, composerInset);
	const neck = useTransform(spring, (value) => composerNeck(value, WIDTH));
	useEffect(() => {
		if (reduced) spring.jump(split ? 1 : 0);
		else spring.set(split ? 1 : 0);
	}, [split, reduced, spring]);
	return (
		<div aria-hidden="true" className="pointer-events-none absolute inset-0">
			<motion.div
				style={{ right, borderRadius: COMPOSER_RADIUS }}
				className="absolute inset-y-0 left-0 bg-card shadow-[0_5px_20px_var(--lake-shade)]"
			/>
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
