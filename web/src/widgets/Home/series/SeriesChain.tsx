import type { SeriesChapter, SeriesDetail } from "@features/series/model/types";
import { springStop, springTo } from "@shared/lib/spring";
import { columnPath } from "@shared/lib/water/water-path";
import type { UseQueryResult } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Skeleton, WaterButton } from "@violet/ui";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { LoadFailed } from "../ui/LoadFailed";
import styles from "./SeriesChain.module.css";

const SHOWN = 3;
/** 收起时一条的高度，与样式里的 `--closed` 一致。 */
const CLOSED = 76;
const GAP = 3;
const RADIUS = 30;
/** 相邻两条之间的水颈，左右各往里收这么多。 */
const NOTCH = [26, 26] as const;

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** 目录里最前面的几篇，分卷的系列按卷接着数。 */
const firstChapters = ({ root_chapters, sections }: SeriesDetail): SeriesChapter[] =>
	[...root_chapters, ...sections.flatMap((section) => section.chapters)]
		.sort((a, b) => a.chapter_no - b.chapter_no)
		.slice(0, SHOWN);

/** 最近在写的系列。一个都没有时整块不出现。 */
export function Series({ series }: { series: UseQueryResult<SeriesDetail | null> }) {
	if (series.data === undefined) {
		return (
			<section aria-label="系列" className={styles.series} aria-busy={!series.isError}>
				{series.isError ? (
					<LoadFailed
						what="系列"
						retrying={series.isFetching}
						onRetry={() => void series.refetch()}
					/>
				) : (
					<>
						<div className="space-y-4">
							<Skeleton className="h-12 w-2/3" />
							<Skeleton className="h-20" />
						</div>
						<Skeleton className="h-79 rounded-[30px]" />
					</>
				)}
			</section>
		);
	}
	if (series.data === null) return null;
	const { slug, title, description, chapter_count: total } = series.data;
	const chapters = firstChapters(series.data);
	if (chapters.length === 0) return null;
	return (
		<section aria-labelledby="home-series" className={styles.series}>
			<div>
				<p className="font-semibold text-[0.9375rem] text-primary">系列</p>
				<h2 id="home-series" className={styles.heading}>
					{title}
				</h2>
				{description && <p className={styles.description}>{description}</p>}
				<div className="flex flex-wrap gap-2.5">
					<WaterButton asChild>
						<Link to="/blog/$slug" params={{ slug: chapters[0].slug }}>
							从第一篇读
						</Link>
					</WaterButton>
					{total > chapters.length && (
						<WaterButton asChild variant="soft">
							<Link to="/blog/series/$slug" params={{ slug }}>
								全部 {total} 篇
							</Link>
						</WaterButton>
					)}
				</div>
			</div>
			<Chain chapters={chapters} />
		</section>
	);
}

interface Droplet {
	element: HTMLElement;
	height: number;
	gap: number;
	/** 摘要露出几成。 */
	shown: number;
	paint: () => void;
}

/** 几篇连成一条，指到哪篇哪篇就鼓起来。 */
function Chain({ chapters }: { chapters: SeriesChapter[] }) {
	const hostRef = useRef<HTMLOListElement>(null);
	const pathRef = useRef<SVGPathElement>(null);
	const [open, setOpen] = useState(0);
	const openRef = useRef(open);
	const moveRef = useRef<((next: number) => void) | null>(null);

	const ids = chapters.map((chapter) => chapter.post_id).join();
	useIsomorphicLayoutEffect(() => {
		const host = hostRef.current;
		if (!host) return;
		let width = 0;
		let queued = false;
		let disposed = false;
		const elements = [...host.querySelectorAll<HTMLElement>("[data-droplet]")];
		const paint = () => {
			if (disposed) return;
			let y = 0;
			const boxes = droplets.map(({ element, height, gap, shown }, index) => {
				const text = element.querySelector<HTMLElement>("[data-excerpt]");
				element.style.height = `${height.toFixed(1)}px`;
				element.style.marginTop = index === 0 ? "" : `${gap.toFixed(1)}px`;
				if (text) text.style.opacity = Math.min(1, Math.max(0, shown)).toFixed(2);
				if (index > 0) y += gap;
				const box = { x: 0, y, width, height, radius: RADIUS };
				y += height;
				return box;
			});
			pathRef.current?.setAttribute("d", columnPath(boxes, NOTCH));
			host.toggleAttribute("data-drawn", true);
		};
		// 几条同时在动，一帧只画一次
		const request = () => {
			if (queued) return;
			queued = true;
			queueMicrotask(() => {
				queued = false;
				paint();
			});
		};
		const droplets = elements.map<Droplet>((element, index) => ({
			element,
			height: CLOSED,
			gap: GAP,
			shown: index === openRef.current ? 1 : 0,
			paint: request,
		}));
		const opened = (index: number) =>
			CLOSED +
			(elements[index].querySelector<HTMLElement>("[data-excerpt]")?.offsetHeight ?? 0);
		const settle = () => {
			width = host.clientWidth;
			for (const [index, droplet] of droplets.entries()) {
				springStop(droplet);
				const on = index === openRef.current;
				droplet.height = on ? opened(index) : CLOSED;
				droplet.gap = GAP;
				droplet.shown = on ? 1 : 0;
			}
			paint();
		};
		moveRef.current = (next) => {
			for (const [index, droplet] of droplets.entries()) {
				const on = index === next;
				springTo(droplet, "height", on ? opened(index) : CLOSED, {
					stiffness: 240,
					damping: 23,
				});
				// 鼓起来的一条把上下两条轻轻推开一下
				if (on || index === next + 1) {
					springTo(droplet, "gap", GAP, { stiffness: 190, damping: 15, velocity: 48 });
				}
				springTo(
					droplet,
					"shown",
					on ? 1 : 0,
					on ? { stiffness: 200, damping: 28 } : { stiffness: 900, damping: 60 },
				);
			}
		};
		settle();
		const resized = new ResizeObserver(() => {
			if (host.clientWidth !== width) settle();
		});
		resized.observe(host);
		return () => {
			disposed = true;
			moveRef.current = null;
			resized.disconnect();
			for (const droplet of droplets) springStop(droplet);
		};
	}, [ids]);

	const show = (index: number) => {
		if (index === openRef.current) return;
		openRef.current = index;
		setOpen(index);
		moveRef.current?.(index);
	};

	return (
		<ol
			ref={hostRef}
			className={styles.chain}
			style={{ "--count": chapters.length } as CSSProperties}
		>
			<svg aria-hidden="true" className={styles.skin}>
				<path ref={pathRef} />
			</svg>
			{chapters.map((chapter, index) => (
				<li
					key={chapter.post_id}
					data-droplet=""
					data-open={index === open || undefined}
					className={styles.droplet}
				>
					<Link
						to="/blog/$slug"
						params={{ slug: chapter.slug }}
						className={styles.link}
						onPointerEnter={(event) => {
							if (event.pointerType !== "touch") show(index);
						}}
						onFocus={() => show(index)}
					>
						<span className={styles.head}>
							<span className={styles.number}>{chapter.chapter_no}</span>
							<b className={styles.title}>{chapter.title}</b>
							<span className={styles.minutes}>{chapter.reading_minutes} 分钟</span>
						</span>
						{chapter.excerpt && (
							<span data-excerpt="" className={styles.excerpt}>
								<span className="line-clamp-3 min-[900px]:line-clamp-2">
									{chapter.excerpt}
								</span>
							</span>
						)}
					</Link>
				</li>
			))}
		</ol>
	);
}
