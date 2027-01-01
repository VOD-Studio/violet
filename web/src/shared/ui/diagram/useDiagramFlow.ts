import { createPlayer, type Player } from "@violetjs/inkline";
import { createFlow, type Flow } from "@violetjs/inkline/dom";
import { type RefObject, useEffect, useRef } from "react";

// 图表淡入之后再流，两件事不叠在一起
const DELAY = 350;
const SHOWN = 0.55;

/**
 * 图表第一次露出大半时，让一道光顺着连线流一遍。
 *
 * @param holder - 装着 SVG 的容器
 * @param svg - 已经放进容器的 SVG；没放好时为 undefined
 * @remarks 一张图只流一遍：换深浅、重画后不再流，流到一半被重画也不补；光的颜色取 SVG 自己的文字颜色。系统要求减少动态效果时不流。
 */
export function useDiagramFlow(holder: RefObject<HTMLElement | null>, svg: string | undefined) {
	const flowed = useRef(false);

	useEffect(() => {
		const element = holder.current;
		const drawn = element?.querySelector("svg");
		if (!element || !drawn || !svg || flowed.current) return;
		if (typeof IntersectionObserver === "undefined") return;
		if (!drawn.querySelector("[data-ink-link]")) return;
		if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		let flow: Flow | undefined;
		let player: Player | undefined;
		let timer: number | undefined;
		const observer = new IntersectionObserver(
			([entry]) => {
				// 比屏幕还高的图露不出大半，占满大半个屏幕也算
				const tall = entry.intersectionRect.height >= innerHeight * SHOWN;
				if (!tall && entry.intersectionRatio < SHOWN) return;
				observer.disconnect();
				timer = window.setTimeout(() => {
					flowed.current = true;
					flow = createFlow(drawn, {
						// 时序图按消息的先后，其余的走到哪亮到哪
						order:
							drawn.getAttribute("aria-roledescription") === "sequence"
								? "document"
								: "graph",
					});
					player = createPlayer({ duration: flow.duration, onFrame: flow.seek });
					player.play();
				}, DELAY);
			},
			{ threshold: [0.1, 0.2, 0.3, 0.4, SHOWN] },
		);
		observer.observe(element);
		return () => {
			observer.disconnect();
			window.clearTimeout(timer);
			player?.cancel();
			flow?.seek(-1);
		};
	}, [holder, svg]);
}
