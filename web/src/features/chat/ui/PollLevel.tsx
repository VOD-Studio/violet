import { springSet, springStop, springTo } from "@shared/lib/spring";
import { useLayoutEffect, useRef } from "react";

const round = (value: number) => Math.round(value * 10) / 10;

/** 选项底下的水：右边缘是水面，票数变化时晃着涨落到新的位置。 */
export function PollLevel({ share }: { share: number }) {
	const pathRef = useRef<SVGPathElement>(null);
	const level = useRef({ at: 0, wave: 0, paint: () => {} });

	useLayoutEffect(() => {
		const water = level.current;
		water.paint = () => {
			const x = water.at * 300;
			const a = water.wave;
			pathRef.current?.setAttribute(
				"d",
				x < 0.5
					? "M0 0"
					: `M0 0H${round(x + a)}C${round(x + 7 + a)} 12 ${round(x - 7 - a)} 18 ${round(x - a / 2)} 23S${round(x + 7 + a)} 34 ${round(x - a)} 46H0Z`,
			);
		};
		return () => springStop(water);
	}, []);

	useLayoutEffect(() => {
		const water = level.current;
		if (water.at === share) return;
		springTo(water, "at", share, { stiffness: 120, damping: 15 });
		springSet(water, "wave", 12);
		springTo(water, "wave", 0, { stiffness: 90, damping: 5 });
	}, [share]);

	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 300 46"
			preserveAspectRatio="none"
			className="absolute inset-0 size-full text-primary/24"
		>
			<path ref={pathRef} fill="currentColor" />
		</svg>
	);
}
