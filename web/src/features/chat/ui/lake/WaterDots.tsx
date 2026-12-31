import { prefersReducedMotion } from "@shared/lib/spring";
import { type Drop, dropPath, linkPath } from "@shared/lib/water/water-path";
import { cn } from "cn";
import { useLayoutEffect, useRef } from "react";

/** 三滴水不需要跟满帧率，毫秒。 */
const FRAME = 33;

const paths = new Set<SVGPathElement>();
let timer = 0;

/** `time` 秒时三滴水的外形，靠近的两滴之间拉出水颈。 */
function dotsPath(time: number) {
	const drops = [0, 1, 2].map((index): Drop => {
		const rise = Math.max(0, Math.sin(time * 4.2 - index * 0.9));
		return {
			x: 6 + index * 11 + Math.sin(time * 2.1 + index) * 1.6,
			y: 9 - rise * 4.5,
			radius: 3.2 + rise * 0.9,
		};
	});
	return drops
		.map(
			(drop, index) => dropPath(drop) + (index ? linkPath(drops[index - 1], drop, 1.75) : ""),
		)
		.join("");
}

function draw() {
	if (document.hidden) return;
	const path = dotsPath(performance.now() / 1000);
	for (const element of paths) element.setAttribute("d", path);
}

/** 等待时的三滴水。同时出现多处时共用一个计时器，节奏一致。 */
export function WaterDots({ className }: { className?: string }) {
	const ref = useRef<SVGPathElement>(null);
	useLayoutEffect(() => {
		const path = ref.current;
		if (!path || prefersReducedMotion()) return;
		paths.add(path);
		draw();
		timer ||= window.setInterval(draw, FRAME);
		return () => {
			paths.delete(path);
			if (paths.size > 0) return;
			window.clearInterval(timer);
			timer = 0;
		};
	}, []);
	return (
		<svg
			aria-hidden="true"
			data-chat-dots=""
			viewBox="0 0 34 16"
			className={cn("h-4 w-8.5 shrink-0", className)}
		>
			<path ref={ref} d={STILL} fill="currentColor" />
		</svg>
	);
}

const STILL = dotsPath(0);
