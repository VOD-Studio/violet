import { CoverPicture } from "@shared/ui/waterside";
import { cn } from "cn";
import {
	type ComponentProps,
	type FocusEvent,
	type PointerEvent,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import styles from "./Shore.module.css";
import { createShoreMotion, type ShoreMotion } from "./shore-motion";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export interface ShoreProps extends ComponentProps<"section"> {
	/** 行增减或换过以后要变，岸线据此重新量。高度变了会自己量，不用管。 */
	revision?: string;
}

const rowOf = (target: EventTarget) => (target as Element).closest<HTMLElement>("[data-shore-row]");

/**
 * 一片白色的岸。指到或聚焦到哪一行，湖水就漫进那一行，封面从水里漂过来；手机上是一张普通的圆角纸。
 * 行是带 `data-shore-row` 的元素；有封面的再带 `data-shore-cover`，值是图片地址，没有图传空串，
 * 漂过来的就是一块水色。不带这个属性的行只漫水。
 */
export function Shore({ revision, className, children, ...props }: ShoreProps) {
	const hostRef = useRef<HTMLElement>(null);
	const pathRef = useRef<SVGPathElement>(null);
	const driftRef = useRef<HTMLDivElement>(null);
	const motionRef = useRef<ShoreMotion | null>(null);
	/** 最近指到的封面。离开以后还留着，它要漂回去。 */
	const [cover, setCover] = useState<string | null>(null);

	useIsomorphicLayoutEffect(() => {
		const host = hostRef.current;
		const path = pathRef.current;
		const drift = driftRef.current;
		if (!host || !path || !drift) return;
		const narrow = window.matchMedia("(max-width: 899px)");
		const motion = createShoreMotion({ host, path, drift }, () => narrow.matches);
		motionRef.current = motion;
		motion.measure();
		host.toggleAttribute("data-drawn", true);
		const resized = new ResizeObserver(() => motion.measure());
		resized.observe(host);
		// 岸的左边到视口边的距离只随窗口变
		window.addEventListener("resize", motion.measure);
		return () => {
			resized.disconnect();
			window.removeEventListener("resize", motion.measure);
			motion.dispose();
			motionRef.current = null;
		};
	}, []);

	useIsomorphicLayoutEffect(() => {
		motionRef.current?.measure();
	}, [revision]);

	const flood = (row: HTMLElement | null) => {
		const next = row?.dataset.shoreCover;
		if (next !== undefined) setCover(next);
		motionRef.current?.flood(row);
	};
	return (
		<section
			ref={hostRef}
			className={cn(styles.shore, className)}
			onPointerOver={(event: PointerEvent) => {
				const row = event.pointerType === "touch" ? null : rowOf(event.target);
				if (row) flood(row);
			}}
			onPointerLeave={() => flood(null)}
			onFocus={(event: FocusEvent) => {
				if (event.target.matches(":focus-visible")) flood(rowOf(event.target));
			}}
			onBlur={() => flood(null)}
			{...props}
		>
			<svg aria-hidden="true" className={styles.sheet}>
				<path ref={pathRef} />
			</svg>
			{children}
			<div ref={driftRef} aria-hidden="true" className={styles.drift}>
				{cover !== null && (
					<CoverPicture key={cover} compact title="" src={cover} width={136} />
				)}
			</div>
		</section>
	);
}
