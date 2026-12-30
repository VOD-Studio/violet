/** 气泡相对所在组的位置，单位像素。 */
export interface BubbleBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

type Point = [x: number, y: number];

const RADIUS = 18;
/** 间隔再大就不相连，回应挂在中间时也因此断开。 */
const REACH = 6;
/** 两侧收腰的深浅：靠边对齐的一侧几乎不收，宽度不同的一侧收得明显。 */
const ALIGNED_NOTCH = 1.4;

const round = (value: number) => Math.round(value * 100) / 100;
const format = (points: readonly Point[]) =>
	points.map((point) => point.map(round).join(" ")).join(" ");

/** 一侧的连接曲线，`dir` 为 1 是右侧，-1 是左侧；`above`、`below` 是上下两块在这一侧的边。 */
function side(
	above: number,
	below: number,
	bottom: number,
	top: number,
	radiusAbove: number,
	radiusBelow: number,
	notch: number,
	dir: 1 | -1,
): Point[] {
	const out = (above - below) * dir;
	const waist = (out > 0 ? below : above) - dir * notch;
	const middle = (bottom + top) / 2;
	const wide = Math.max(radiusAbove, radiusBelow) * 1.55;
	if (Math.abs(out) < wide) {
		return [
			[above, bottom - radiusAbove],
			[above, bottom - radiusAbove * 0.35],
			[waist, middle - Math.max(1.5, radiusAbove * 0.28)],
			[waist, middle],
			[waist, middle + Math.max(1.5, radiusBelow * 0.28)],
			[below, top + radiusBelow * 0.35],
			[below, top + radiusBelow],
		];
	}
	// 一块比另一块宽出很多时，窄的一头顺着宽的那条边化开
	const flare = Math.min(13, Math.abs(out) - wide * 0.5);
	if (out < 0) {
		return [
			[above, bottom - radiusAbove],
			[above, bottom - radiusAbove * 0.4],
			[waist, top - flare * 1.2],
			[waist + dir * 1.2, top - flare * 0.8],
			[waist + dir * 2, top - flare * 0.2],
			[waist + dir * flare * 0.5, top],
			[waist + dir * (flare + 2), top + 0.6],
		];
	}
	return [
		[waist + dir * (flare + 2), bottom - 0.6],
		[waist + dir * flare * 0.5, bottom],
		[waist + dir * 2, bottom + flare * 0.2],
		[waist + dir * 1.2, bottom + flare * 0.8],
		[waist, bottom + flare * 1.2],
		[below, top + radiusBelow * 0.4],
		[below, top + radiusBelow],
	];
}

/**
 * 上下两个气泡之间的水颈，把它们连成一整块。
 *
 * @param mine - 自己的消息靠右对齐，收腰放在左侧
 * @returns SVG 路径；离得太远或几乎不重叠时为空串
 */
export function neckPath(above: BubbleBox, below: BubbleBox, mine: boolean): string {
	const bottom = above.y + above.height;
	const overlap =
		Math.min(above.x + above.width, below.x + below.width) - Math.max(above.x, below.x);
	if (below.y - bottom > REACH || overlap < 14) return "";
	const difference = Math.min(1, Math.abs(above.width - below.width) / 44);
	const loose = 1 + 8 * difference;
	const radiusAbove = Math.min(RADIUS, above.height / 2);
	const radiusBelow = Math.min(RADIUS, below.height / 2);
	const right = side(
		above.x + above.width,
		below.x + below.width,
		bottom,
		below.y,
		radiusAbove,
		radiusBelow,
		mine ? ALIGNED_NOTCH : loose,
		1,
	);
	const left = side(
		above.x,
		below.x,
		bottom,
		below.y,
		radiusAbove,
		radiusBelow,
		mine ? loose : ALIGNED_NOTCH,
		-1,
	).reverse();
	return `M${format(right.slice(0, 1))}C${format(right.slice(1, 4))}C${format(right.slice(4))}L${format(left.slice(0, 1))}C${format(left.slice(1, 4))}C${format(left.slice(4))}Z`;
}
