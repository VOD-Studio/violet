import { joinPath } from "@shared/lib/water/water-path";
import { cn } from "cn";
import styles from "./WaterNeck.module.css";

/** 两块之间隔多少，用它的列表要把间距设成这么大。 */
const GAP = 4;
const RADIUS = 26;
const NOTCH = 13;
/** 两头各画这么宽，中间是平的，宽度怎么变都不用重新算。 */
const SIDE = 60;
const TALL = RADIUS * 2 + GAP;

const block = { x: 0, y: 0, width: SIDE * 2, height: RADIUS * 4, radius: RADIUS };
const path = joinPath(block, { ...block, y: block.height + GAP }, [NOTCH, NOTCH]);
const top = block.height - RADIUS;

/**
 * 把上下两块同宽的卡片融成一块的水颈。放在下面那块里面，垫在两块底下，只在中间的缝里露出来。
 *
 * @remarks 下面那块要有定位、不能自己成一层（没有 z-index、transform），外面的列表带 `isolate`。
 * 颜色取 `currentColor`，两块的底色都要不透明。
 */
export function WaterNeck({ className }: { className?: string }) {
	return (
		<span aria-hidden="true" className={cn(styles.neck, className)}>
			<svg viewBox={`0 ${top} ${SIDE} ${TALL}`} width={SIDE} height={TALL} aria-hidden="true">
				<path d={path} />
			</svg>
			<i />
			<svg
				viewBox={`${SIDE} ${top} ${SIDE} ${TALL}`}
				width={SIDE}
				height={TALL}
				aria-hidden="true"
			>
				<path d={path} />
			</svg>
		</span>
	);
}
