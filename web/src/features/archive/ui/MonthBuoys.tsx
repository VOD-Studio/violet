import { prefersReducedMotion, type SpringOptions, springStop, springTo } from "@shared/lib/spring";
import { dropPath, linkPath } from "@shared/lib/water/water-path";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Buoy, layoutBuoys } from "../lib/buoys";
import type { ArchiveMonthCount } from "../model/types";
import styles from "./MonthBuoys.module.css";

const ARRIVE: SpringOptions = { stiffness: 210, damping: 17 };
const LEAVE: SpringOptions = { stiffness: 160, damping: 20 };
const TOUCH: SpringOptions = { stiffness: 260, damping: 15 };
/** 小于这么满就不画里面那颗。 */
const FAINT = 0.32;

/** 归档里某个月那一段的 id。 */
export const monthId = ({ year, month }: Pick<ArchiveMonthCount, "year" | "month">) =>
	`month-${year}-${month}`;

interface Swell {
	/** 里面那颗深色的水珠长到几成，正在读的那个月是 1。 */
	full: number;
	paint: () => void;
}

const behavior = (): ScrollBehavior => (prefersReducedMotion() ? "auto" : "smooth");

const swollen = ({ x, y, radius }: Buoy, full: number) => ({
	x,
	y,
	radius: radius * (1 + 0.1 * full),
});

const skin = (buoys: readonly Buoy[], fullness: (index: number) => number) =>
	buoys
		.map((buoy, index) => {
			const drop = swollen(buoy, fullness(index));
			const next = buoys[index + 1];
			return (
				dropPath(drop) +
				(buoy.linked ? linkPath(drop, swollen(next, fullness(index + 1)), 1.5) : "")
			);
		})
		.join("");

const core = (buoys: readonly Buoy[], fullness: (index: number) => number) =>
	buoys
		.map((buoy, index) => {
			const full = fullness(index);
			if (full <= FAINT) return "";
			const drop = swollen(buoy, full);
			const grown = Math.min(1.1, Math.max(0, (full - 0.1) / 0.9));
			return dropPath({ ...drop, radius: drop.radius * grown });
		})
		.join("");

/** 一串水珠，一颗一个月，写得多的大一点。读到哪个月哪颗就满上，点一下跳过去。宽屏才有。 */
export function MonthBuoys({ months }: { months: readonly ArchiveMonthCount[] }) {
	const { buoys, height } = useMemo(() => layoutBuoys(months), [months]);
	const navRef = useRef<HTMLElement>(null);
	const skinRef = useRef<SVGPathElement>(null);
	const coreRef = useRef<SVGPathElement>(null);
	const swellsRef = useRef<Swell[]>([]);
	const [current, setCurrent] = useState(0);
	const currentRef = useRef(0);

	useEffect(() => {
		let queued = false;
		const paint = () => {
			if (queued) return;
			queued = true;
			queueMicrotask(() => {
				queued = false;
				const fullness = (index: number) => swells[index].full;
				skinRef.current?.setAttribute("d", skin(buoys, fullness));
				coreRef.current?.setAttribute("d", core(buoys, fullness));
			});
		};
		currentRef.current = 0;
		setCurrent(0);
		const swells = buoys.map((_, index): Swell => ({ full: index === 0 ? 1 : 0, paint }));
		swellsRef.current = swells;
		paint();

		// 视口上面四成里露出来的最后一个月，就是正在读的
		const reading = new Set<number>();
		const sections = buoys.map((buoy) => document.getElementById(monthId(buoy)));
		const observer = new IntersectionObserver(
			(entries) => {
				for (const { target, isIntersecting } of entries) {
					const index = sections.indexOf(target as HTMLElement);
					if (isIntersecting) reading.add(index);
					else reading.delete(index);
				}
				const next = Math.max(...reading);
				const last = currentRef.current;
				if (reading.size === 0 || next === last) return;
				currentRef.current = next;
				setCurrent(next);
				springTo(swells[last], "full", 0, LEAVE);
				springTo(swells[next], "full", 1, ARRIVE);
				const nav = navRef.current;
				nav?.scrollTo({
					top: buoys[next].y - nav.clientHeight / 2,
					behavior: behavior(),
				});
			},
			{ rootMargin: "0px 0px -60% 0px" },
		);
		for (const section of sections) if (section) observer.observe(section);
		return () => {
			observer.disconnect();
			for (const swell of swells) springStop(swell);
		};
	}, [buoys]);

	const touch = (index: number, over: boolean) => {
		const swell = swellsRef.current[index];
		if (!swell) return;
		const reading = index === currentRef.current;
		springTo(swell, "full", over ? (reading ? 1.12 : 0.3) : reading ? 1 : 0, TOUCH);
	};
	const first = (index: number) => (index === 0 ? 1 : 0);
	return (
		<nav ref={navRef} aria-label="按月份跳" className={styles.buoys}>
			<div className={styles.chain} style={{ height }}>
				<svg aria-hidden="true" className={styles.water}>
					<path ref={skinRef} d={skin(buoys, first)} />
					<path ref={coreRef} d={core(buoys, first)} className={styles.core} />
				</svg>
				{buoys.map((buoy, index) => (
					<button
						key={monthId(buoy)}
						type="button"
						aria-label={`${buoy.year} 年 ${buoy.month} 月，${buoy.count} 篇`}
						aria-current={index === current || undefined}
						className={styles.month}
						style={{
							transform: `translate(${buoy.x - buoy.radius}px, ${buoy.y - 24}px)`,
							paddingLeft: buoy.radius * 2 + 12,
						}}
						onPointerEnter={() => touch(index, true)}
						onPointerLeave={() => touch(index, false)}
						onClick={() =>
							document
								.getElementById(monthId(buoy))
								?.scrollIntoView({ behavior: behavior() })
						}
					>
						<b>{buoy.month} 月</b>
						<small>{buoy.count} 篇</small>
					</button>
				))}
			</div>
		</nav>
	);
}
