/** 选中的那一行，湖面从右边伸进来的一块；`open` 从 0 到 1 表示伸进来多少。 */
export interface ShoreInlet {
	top: number;
	bottom: number;
	open: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * 会话列表这张纸的轮廓：右侧两个大圆角，选中行处向里凹一块，凹口上下是外翻的小圆角。
 *
 * @param corner - 右上和右下的圆角，窄屏传 0
 */
export function shorePath(
	width: number,
	height: number,
	corner: number,
	inlet: ShoreInlet | null,
): string {
	let path = `M0 0H${width - corner}Q${width} 0 ${width} ${corner}`;
	if (inlet) {
		const { top, bottom } = inlet;
		const tall = bottom - top;
		// 只在快要滚出去时才变浅，否则头像会有一半落在纸上
		const open = inlet.open * Math.min(1, Math.max(0, tall / 20));
		if (tall > 6 && open > 0.03) {
			const left = width - (width - 10) * open;
			const bend = Math.min(24, tall / 2);
			const flare = 15;
			const [a, b, x] = [round(top), round(bottom), round(left)];
			path += `V${round(top - flare)}Q${width} ${a} ${width - flare} ${a}`;
			path += `H${round(left + bend)}Q${x} ${a} ${x} ${round(top + bend)}`;
			path += `V${round(bottom - bend)}Q${x} ${b} ${round(left + bend)} ${b}`;
			path += `H${width - flare}Q${width} ${b} ${width} ${round(bottom + flare)}`;
		}
	}
	return `${path}V${height - corner}Q${width} ${height} ${width - corner} ${height}H0Z`;
}
