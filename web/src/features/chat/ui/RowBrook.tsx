import { useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";
import type { BrookKind } from "../lib/bot-process";
import { rowBrookPaths } from "../lib/row-brook";

/** 隔这么久画一次，毫秒；这么小的水每秒 30 次就够顺。 */
const FRAME_MS = 33;
const WIDTH = 222;

/** 会话列表里，灵伴做事时那行字底下的一道小水波。放进定位过的行里。 */
export function RowBrook({ kind }: { kind: BrookKind }) {
	const still = useReducedMotion();
	const surface = useRef<SVGPathElement>(null);
	const light = useRef<SVGPathElement>(null);
	useEffect(() => {
		const svg = surface.current?.ownerSVGElement;
		const draw = (time: number) => {
			const paths = rowBrookPaths(kind, time, WIDTH);
			surface.current?.setAttribute("d", paths.surface);
			light.current?.setAttribute("d", paths.light);
		};
		draw(performance.now() / 1000);
		if (still || kind === "wait" || !svg) return;
		let frame = 0;
		let last = 0;
		const tick = (now: number) => {
			frame = requestAnimationFrame(tick);
			if (now - last < FRAME_MS - 2) return;
			last = now;
			draw(now / 1000);
		};
		const observer = new IntersectionObserver(([entry]) => {
			cancelAnimationFrame(frame);
			if (entry.isIntersecting) frame = requestAnimationFrame(tick);
		});
		observer.observe(svg);
		return () => {
			observer.disconnect();
			cancelAnimationFrame(frame);
		};
	}, [kind, still]);
	return (
		<svg
			data-row-brook={kind}
			aria-hidden="true"
			viewBox={`0 0 ${WIDTH} 14`}
			className="pointer-events-none absolute bottom-0.5 left-20.5 h-3.5 w-55.5 overflow-visible"
		>
			<path ref={surface} className="chat-brook-surface" />
			<path ref={light} className="chat-brook-light" />
		</svg>
	);
}
