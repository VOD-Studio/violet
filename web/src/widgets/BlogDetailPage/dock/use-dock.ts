import { springStop, springTo } from "@shared/lib/spring";
import { type RefObject, useEffect, useRef } from "react";

/** 朝一个方向滚过这么多像素才算数。 */
const TRAVEL = 40;
/** 离页面顶部这么近时一直浮着。 */
const TOP = 200;
/** 评论露出视口这么多时浮上来。 */
const NEAR = 0.8;
/** 沉到看不见要往下挪多少。 */
const DEPTH = 96;
const UP = { stiffness: 210, damping: 19 };
const DOWN = { stiffness: 300, damping: 34 };

/** 往下读时让出正文沉下去，往回滚、快到评论或者正在用的时候浮上来。沉着时点不到也聚焦不到。 */
export function useDock(
	dockRef: RefObject<HTMLElement | null>,
	commentsRef: RefObject<HTMLElement | null>,
) {
	const motion = useRef({
		up: 1,
		paint() {
			const { up } = motion.current;
			if (!dockRef.current) return;
			dockRef.current.style.transform =
				up === 1 ? "" : `translateY(${((1 - up) * DEPTH).toFixed(1)}px)`;
		},
	});

	useEffect(() => {
		const { current } = motion;
		const dock = dockRef.current;
		if (!dock) return;
		let raised = true;
		let anchor = window.scrollY;
		let frame = 0;
		const raise = (up: boolean) => {
			if (up === raised) return;
			raised = up;
			dock.inert = !up;
			springTo(current, "up", up ? 1 : 0, up ? UP : DOWN);
		};
		const update = () => {
			frame = 0;
			const y = window.scrollY;
			const comments = commentsRef.current?.getBoundingClientRect().top;
			const wanted =
				y < TOP ||
				dock.contains(document.activeElement) ||
				(comments !== undefined && comments < window.innerHeight * NEAR);
			const travel = y - anchor;
			if (wanted) raise(true);
			else if (Math.abs(travel) > TRAVEL) raise(travel < 0);
			// 只攒会让它换样子的那个方向：浮着时往下，沉着时往上；往回走就从转弯处重新量
			if (Math.abs(travel) > TRAVEL || travel > 0 !== raised) anchor = y;
		};
		const schedule = () => {
			frame ||= requestAnimationFrame(update);
		};
		window.addEventListener("scroll", schedule, { passive: true });
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener("scroll", schedule);
			springStop(current);
		};
	}, [dockRef, commentsRef]);
}
