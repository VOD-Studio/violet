import { handleTocLinkClick, type TocItem, useTocNavigate } from "@shared/hooks/use-toc";
import { cn } from "cn";
import {
	type FocusEvent,
	type RefObject,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { type OutlineRow, outlineOf } from "./outline";
import { READING_LINE, readingAt } from "./reading";
import { createTocMotion, type TocMotion } from "./toc-motion";
import styles from "./WaterToc.module.css";

/** 这些操作说明读者自己在翻，点过的那一条不再按住。 */
const TAKE_OVER = ["wheel", "touchstart", "keydown"] as const;

export interface WaterTocProps {
	items: readonly TocItem[];
	/** 正文容器，标题按 id 在里面找。 */
	contentRef: RefObject<HTMLElement | null>;
	/**
	 * 全部摊开，用于手机上的目录面板。
	 *
	 * @default false
	 */
	expanded?: boolean;
	/** 点了某一条以后调用。 */
	onNavigate?: () => void;
	/** 读到全文的百分之几，滚动时随时通知。 */
	onProgress?: (percent: number) => void;
	className?: string;
}

/** 文章目录：一条顺着标题层级拐弯的水道，读到哪水就漫到哪，只摊开正在读的那一大节。 */
export function WaterToc({
	items,
	contentRef,
	expanded = false,
	onNavigate,
	onProgress,
	className,
}: WaterTocProps) {
	const hostRef = useRef<HTMLElement>(null);
	const trackRef = useRef<SVGPathElement>(null);
	const waterRef = useRef<SVGPathElement>(null);
	const motionRef = useRef<TocMotion | null>(null);
	const heldRef = useRef<number | null>(null);
	const progressRef = useRef(onProgress);
	progressRef.current = onProgress;
	const [active, setActive] = useState(-1);
	const groups = useMemo(() => outlineOf(items), [items]);
	const parents = useMemo(() => parentsOf(items), [items]);

	const hold = useCallback(
		(id: string) => {
			heldRef.current = items.findIndex((item) => item.id === id);
		},
		[items],
	);
	const navigateTo = useTocNavigate(contentRef, hold);

	// 正文排在目录后面，要等它也挂上才量得到
	useEffect(() => {
		const host = hostRef.current;
		const content = contentRef.current;
		const track = trackRef.current;
		const water = waterRef.current;
		if (!host || !content || !track || !water) return;
		const motion = createTocMotion({ host, track, water }, { expanded });
		motionRef.current = motion;
		motion.collect();
		let tops: number[] = [];
		let height = 0;
		let index = -1;
		let lastY = window.scrollY;
		let frame = 0;

		const read = (now = false) => {
			const y = window.innerHeight * READING_LINE - content.getBoundingClientRect().top;
			const next = readingAt(y, tops, height, index, heldRef.current);
			index = next.index;
			setActive(index);
			motion.read(index, next.fraction, now ? 0 : window.scrollY - lastY, now);
			lastY = window.scrollY;
			progressRef.current?.(Math.round(Math.min(1, Math.max(0, y / height)) * 100));
		};
		const measure = () => {
			const { top } = content.getBoundingClientRect();
			height = Math.max(1, content.offsetHeight);
			// 正文可能比目录晚到，每次都重新找；还没出来的当作没读到
			tops = items.map(({ id }) => {
				const heading = document.getElementById(id);
				return heading
					? heading.getBoundingClientRect().top - top
					: Number.POSITIVE_INFINITY;
			});
			motion.measure();
			read(true);
		};
		const schedule = () => {
			frame ||= requestAnimationFrame(() => {
				frame = 0;
				read();
			});
		};
		const release = () => {
			heldRef.current = null;
		};
		measure();
		// 图片和公式陆续撑开正文，折叠也会改变标题的位置
		const resized = new ResizeObserver(measure);
		resized.observe(content);
		resized.observe(host);
		window.addEventListener("scroll", schedule, { passive: true });
		window.addEventListener("resize", measure);
		for (const type of TAKE_OVER) window.addEventListener(type, release, { passive: true });
		return () => {
			cancelAnimationFrame(frame);
			resized.disconnect();
			window.removeEventListener("scroll", schedule);
			window.removeEventListener("resize", measure);
			for (const type of TAKE_OVER) window.removeEventListener(type, release);
			motion.dispose();
			motionRef.current = null;
		};
	}, [items, contentRef, expanded]);

	// 键盘走到哪一大节，那一节就摊开，里面的小标题才走得进去
	const onFocus = (event: FocusEvent<HTMLElement>) => {
		const row = event.target.closest<HTMLElement>("[data-toc-row]");
		if (row?.matches(":focus-visible")) motionRef.current?.pin(Number(row.dataset.index));
	};
	const row = (item: OutlineRow) => (
		<a
			key={item.id}
			href={`#${item.id}`}
			data-toc-row={item.depth}
			data-index={item.index}
			data-within={
				(item.index !== active && parents[active]?.includes(item.index)) || undefined
			}
			aria-current={item.index === active ? "location" : undefined}
			className={styles.row}
			onClick={(event) => {
				motionRef.current?.pin(item.index);
				handleTocLinkClick(event, item.id, (id) => {
					void navigateTo(id);
					onNavigate?.();
				});
			}}
		>
			<span>{item.text}</span>
		</a>
	);
	return (
		<nav
			ref={hostRef}
			aria-label="目录"
			data-expanded={expanded || undefined}
			className={cn(styles.toc, className)}
			onFocus={onFocus}
		>
			<svg aria-hidden="true" className={styles.channel}>
				<path ref={trackRef} className={styles.track} />
				<path ref={waterRef} className={styles.water} />
			</svg>
			{groups.map(({ head, children }, index) => (
				<div key={head.id} data-toc-group="">
					{row(head)}
					{children.length > 0 && (
						<div
							data-toc-fold=""
							data-first={index === 0 || undefined}
							className={styles.fold}
						>
							<div className={styles.children}>{children.map(row)}</div>
						</div>
					)}
				</div>
			))}
		</nav>
	);
}

/** 每条标题往上的各级标题，正在读小标题时上级也要亮着。 */
function parentsOf(items: readonly TocItem[]): number[][] {
	const open: number[] = [];
	return items.map((item, index) => {
		while (open.length > 0 && items[open[open.length - 1]].level >= item.level) open.pop();
		const parents = [...open];
		open.push(index);
		return parents;
	});
}
