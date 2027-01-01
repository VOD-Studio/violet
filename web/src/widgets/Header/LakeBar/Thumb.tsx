import { springSet, springStop, springTo } from "@shared/lib/spring";
import { boxPath } from "@shared/lib/water/water-path";
import { type RefObject, useEffect, useRef } from "react";
import styles from "./LakeBar.module.css";

/** 先到的一边快、后到的一边慢，水珠被拉长再收回。 */
const LEAD = { stiffness: 620, damping: 40 };
const TRAIL = { stiffness: 300, damping: 31 };
const FADE = { stiffness: 500, damping: 40 };

/**
 * 垫在一排按钮后面的水珠，指到哪个就滑到哪个，移开以后回到当前页那个。
 *
 * @param hostRef - 按钮的定位祖先；里面带 `data-thumb` 的元素能被指到，同时带 `aria-current` 或 `data-current` 的是当前页
 * @param rest - 当前页变了就换一个值，水珠跟着过去
 */
export function Thumb({ hostRef, rest }: { hostRef: RefObject<HTMLElement | null>; rest: string }) {
	const pathRef = useRef<SVGPathElement>(null);
	const settleRef = useRef<() => void>(undefined);

	useEffect(() => {
		const host = hostRef.current;
		if (!host) return;
		const drop = {
			left: 0,
			right: 0,
			top: 0,
			height: 0,
			shown: 0,
			paint() {
				const path = pathRef.current;
				if (!path) return;
				const { left, right, top, height, shown } = drop;
				const width = Math.max(0, right - left);
				const radius = Math.min(width, height) / 2;
				path.style.opacity = Math.min(1, Math.max(0, shown)).toFixed(2);
				path.setAttribute(
					"d",
					boxPath({ x: left, y: top, width, height }, [radius, radius, radius, radius]),
				);
			},
		};
		const go = (target: HTMLElement | null) => {
			if (!target) {
				springTo(drop, "shown", 0, FADE);
				return;
			}
			const left = target.offsetLeft;
			const right = left + target.offsetWidth;
			drop.top = target.offsetTop;
			drop.height = target.offsetHeight;
			if (drop.shown < 0.05) {
				springSet(drop, "left", left);
				springSet(drop, "right", right);
			}
			const rightwards = right > drop.right;
			springTo(drop, "right", right, rightwards ? LEAD : TRAIL);
			springTo(drop, "left", left, rightwards ? TRAIL : LEAD);
			springTo(drop, "shown", 1, FADE);
		};
		const onOver = (event: PointerEvent) => {
			if (event.pointerType === "touch") return;
			const target = (event.target as Element).closest<HTMLElement>("[data-thumb]");
			if (target) go(target);
		};
		const settle = () =>
			go(host.querySelector<HTMLElement>("[data-thumb]:is([aria-current], [data-current])"));
		settleRef.current = settle;
		host.addEventListener("pointerover", onOver);
		host.addEventListener("pointerleave", settle);
		return () => {
			host.removeEventListener("pointerover", onOver);
			host.removeEventListener("pointerleave", settle);
			springStop(drop);
		};
	}, [hostRef]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 只在当前页变化时重新落位
	useEffect(() => settleRef.current?.(), [rest]);

	return (
		<svg aria-hidden="true" className={styles.thumb}>
			<path ref={pathRef} />
		</svg>
	);
}
