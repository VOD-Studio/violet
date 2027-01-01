import { joinPath } from "@shared/lib/water/water-path";
import { cn } from "cn";
import styles from "./WaterNeck.module.css";

/** 两头各画这么宽，中间是平的，宽度怎么变都不用重新算。 */
const SIDE = 60;

export interface WaterNeckProps {
	/** 两块卡片的圆角。 @default 26 */
	radius?: number;
	/** 两块之间隔多少，和列表的间距一致。 @default 4 */
	gap?: number;
	className?: string;
}

/**
 * 把上下两块同宽的卡片融成一块的水颈。放在下面那块里面，垫在两块底下，只在中间的缝里露出来。
 *
 * @remarks 下面那块要有定位、不能自己成一层（没有 z-index、transform），外面的列表带 `isolate`。
 * 颜色取 `currentColor`，两块的底色都要不透明。
 */
export function WaterNeck({ radius = 26, gap = 4, className }: WaterNeckProps) {
	const block = { x: 0, y: 0, width: SIDE * 2, height: radius * 4, radius };
	const path = joinPath(block, { ...block, y: block.height + gap }, [radius / 2, radius / 2]);
	const top = block.height - radius;
	const height = radius * 2 + gap;
	return (
		<span
			aria-hidden="true"
			className={cn(styles.neck, className)}
			style={{ top: -radius - gap, height }}
		>
			<svg
				aria-hidden="true"
				viewBox={`0 ${top} ${SIDE} ${height}`}
				width={SIDE}
				height={height}
			>
				<path d={path} />
			</svg>
			<i />
			<svg
				aria-hidden="true"
				viewBox={`${SIDE} ${top} ${SIDE} ${height}`}
				width={SIDE}
				height={height}
			>
				<path d={path} />
			</svg>
		</span>
	);
}
