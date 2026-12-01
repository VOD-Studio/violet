import { useCountUp } from "@shared/hooks/use-count-up";
import { formatOverviewNumber } from "../lib/metrics";

/** 视觉计数从当前值平滑过渡；辅助技术只读取最终读数，不播报动画帧。 */
export function OverviewNumber({ value, decimals = 0 }: { value: number; decimals?: number }) {
	const visible = useCountUp(value, 800, decimals);
	return (
		<span className="tabular-nums">
			<span aria-hidden="true">{formatOverviewNumber(visible)}</span>
			<span className="sr-only">{formatOverviewNumber(value)}</span>
		</span>
	);
}
