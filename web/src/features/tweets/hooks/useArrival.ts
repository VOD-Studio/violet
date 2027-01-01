import { type SpringTarget, springStop, springTo } from "@shared/lib/spring";
import { joinPath } from "@shared/lib/water/water-path";
import { useWaterStage } from "@shared/ui/water-stage";
import { useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef } from "react";
import { tweetKeys } from "../api/keys";

const GAP = 16;
const RADIUS = 26;
/** 水颈拉到这么长就断。 */
const SNAP = 13;
const DROP = { stiffness: 150, damping: 19 };
const LAND = { stiffness: 90, damping: 15, delay: 150 };

interface Arrival extends SpringTarget {
	grown: number;
	apart: number;
}

/**
 * 自己刚发的一条从发布框底下坠下来，拉断，落进时间线，下面的几条跟着让开。
 *
 * 只挪动屏幕里的几条，不逐帧改高度。翻页、切换筛选和刷新整页都不算新发的。
 *
 * @param newest - 当前第一条的 id
 * @returns 放在时间线上；每条带 `data-tweet`，发布框是它的前一个元素
 */
export function useArrival(newest: string | undefined) {
	const feedRef = useRef<HTMLElement>(null);
	const previous = useRef<string | undefined>(undefined);
	const landed = useRef<string | undefined>(undefined);
	const queryClient = useQueryClient();
	const stage = useWaterStage();
	const stageRef = useRef(stage);
	stageRef.current = stage;

	useLayoutEffect(() => {
		const before = previous.current;
		previous.current = newest;
		const feed = feedRef.current;
		if (!feed || !before || !newest || before === newest) return;
		// 换个筛选也可能正好多出一条排在前面，只有刚发的那条才坠，而且只坠一次
		if (newest !== queryClient.getQueryData(tweetKeys.published())) return;
		if (landed.current === newest) return;
		landed.current = newest;
		const items = Array.from(feed.querySelectorAll<HTMLElement>("[data-tweet]"));
		const [fresh, second] = items;
		const from = fresh?.previousElementSibling;
		if (!fresh || second?.dataset.tweet !== before || !from) return;

		const width = fresh.offsetWidth;
		const height = fresh.offsetHeight;
		const room = second.offsetTop - fresh.offsetTop;
		const below = items
			.slice(1)
			.filter((item) => item.getBoundingClientRect().top - room < window.innerHeight);
		const neck = document.createElementNS("http://www.w3.org/2000/svg", "svg");
		const path = neck.appendChild(document.createElementNS(neck.namespaceURI ?? "", "path"));
		neck.setAttribute("aria-hidden", "true");
		neck.style.cssText = `position:absolute;left:0;top:${-GAP}px;width:100%;height:${height}px;overflow:visible;z-index:-1;pointer-events:none;fill:var(--lake-bubble)`;
		// 垫在发布框底下，水颈伸上去时不盖住它的按钮
		fresh.style.position = "relative";
		fresh.style.zIndex = "-1";
		fresh.append(neck);

		const arrival: Arrival = {
			grown: 0,
			apart: 0,
			paint() {
				const grown = Math.min(1, Math.max(0, this.grown));
				const rise = GAP * (1 - this.apart);
				const hidden = height * (1 - grown);
				fresh.style.transform = `translateY(${-rise}px)`;
				fresh.style.opacity = String(Math.min(1, grown * 1.8));
				fresh.style.clipPath = `inset(${-GAP - RADIUS}px 0 ${hidden}px round 0 0 ${RADIUS}px ${RADIUS}px)`;
				for (const item of below) {
					item.style.transform = `translateY(${-(1 - this.grown) * (room - GAP) - rise}px)`;
				}
				const gap = GAP * this.apart;
				const block = { x: 0, width, height: RADIUS * 2, radius: RADIUS };
				path.setAttribute(
					"d",
					gap > SNAP
						? ""
						: joinPath({ ...block, y: rise - RADIUS * 2 }, { ...block, y: GAP }, [
								RADIUS / 2,
								RADIUS / 2,
							]),
				);
			},
		};
		const settle = () => {
			neck.remove();
			for (const item of [fresh, ...below]) item.removeAttribute("style");
		};
		const land = () => {
			settle();
			const box = fresh.getBoundingClientRect();
			stageRef.current?.drop(box.left + box.width / 2, box.top, 7);
		};
		arrival.paint();
		springTo(arrival, "grown", 1, DROP);
		springTo(arrival, "apart", 1, { ...LAND, onDone: land });
		return () => {
			springStop(arrival);
			settle();
		};
	}, [newest, queryClient]);

	return feedRef;
}
