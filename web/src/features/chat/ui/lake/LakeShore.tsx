import { animate, useMotionValue, useReducedMotion } from "motion/react";
import { type RefObject, useEffect, useRef } from "react";
import { shorePath } from "./shore-path";

/** 列表和会话并排的最小视口宽度，与布局的 `md` 断点一致。 */
const WIDE_PX = 768;
const CORNER = 30;
/** 凹口比行上下各短一点，相邻两行不会贴在一起。 */
const INSET = 3;
/** 移动时先到的一边快、后到的一边慢，凹口像水一样被拉长再收回。 */
const LEAD = { type: "spring", stiffness: 420, damping: 33 } as const;
const TRAIL = { type: "spring", stiffness: 210, damping: 24 } as const;

export interface LakeShoreProps {
	/** 会话列表侧栏，轮廓按它的大小画。 */
	hostRef: RefObject<HTMLElement | null>;
	/** 可滚动的行区域；里面 `aria-current="true"` 的那一行就是凹口的位置。 */
	rowsRef: RefObject<HTMLElement | null>;
}

/** 会话列表的底：一张带凹口的纸，选中行处露出后面的湖面。 */
export function LakeShore({ hostRef, rowsRef }: LakeShoreProps) {
	const pathRef = useRef<SVGPathElement>(null);
	const topShift = useMotionValue(0);
	const bottomShift = useMotionValue(0);
	const open = useMotionValue(0);
	const still = useReducedMotion();

	useEffect(() => {
		const host = hostRef.current;
		const rows = rowsRef.current;
		if (!host || !rows) return;
		let shown: { row: Element; top: number } | null = null;

		const draw = () => {
			const width = host.offsetWidth;
			const height = host.offsetHeight;
			const wide = window.innerWidth >= WIDE_PX;
			const row = rows.querySelector<HTMLElement>('[aria-current="true"]');
			const origin = host.getBoundingClientRect().top;
			const bounds = rows.getBoundingClientRect();
			let inlet = null;
			if (row && wide) {
				const rect = row.getBoundingClientRect();
				inlet = {
					top: Math.max(bounds.top - origin, rect.top - origin + INSET + topShift.get()),
					bottom: Math.min(
						bounds.bottom - origin,
						rect.bottom - origin - INSET + bottomShift.get(),
					),
					open: open.get(),
				};
			}
			pathRef.current?.setAttribute("d", shorePath(width, height, wide ? CORNER : 0, inlet));
			return row;
		};

		const settle = () => {
			const row = rows.querySelector<HTMLElement>('[aria-current="true"]');
			if (!row) {
				shown = null;
				open.jump(0);
				draw();
				return;
			}
			const top = row.offsetTop;
			if (shown?.row !== row) {
				const from = shown ? shown.top + topShift.get() - top : 0;
				shown = { row, top };
				if (still) {
					topShift.jump(0);
					bottomShift.jump(0);
					open.jump(1);
				} else {
					topShift.jump(from);
					bottomShift.jump(from);
					animate(topShift, 0, from > 0 ? LEAD : TRAIL);
					animate(bottomShift, 0, from > 0 ? TRAIL : LEAD);
					animate(open, 1, { type: "spring", stiffness: 260, damping: 26 });
				}
			}
			shown.top = top;
			draw();
		};

		settle();
		const stops = [topShift, bottomShift, open].map((value) => value.on("change", draw));
		// 行的增删、选中变化都在这里发现，频道目录这类后到的内容也不会漏
		const changes = new MutationObserver(settle);
		changes.observe(rows, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ["aria-current"],
		});
		const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(draw);
		sizes?.observe(host);
		// scroll 不冒泡，用捕获接住里面的滚动视口
		rows.addEventListener("scroll", draw, { capture: true, passive: true });
		return () => {
			for (const stop of stops) stop();
			changes.disconnect();
			sizes?.disconnect();
			rows.removeEventListener("scroll", draw, { capture: true });
		};
	}, [hostRef, rowsRef, topShift, bottomShift, open, still]);

	return (
		<svg
			aria-hidden="true"
			className="pointer-events-none absolute inset-0 size-full overflow-visible drop-shadow-[0_6px_24px_var(--lake-shade)] forced-colors:hidden"
		>
			<path ref={pathRef} className="fill-card" />
		</svg>
	);
}
