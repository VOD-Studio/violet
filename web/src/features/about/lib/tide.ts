/** 图的坐标：横竖都按 1000 份画，宽高由样式定。 */
export const TIDE_SIZE = 1000;
const CREST = 200;
const CALM = 670;
// 画到可见范围外面很远，屏幕多宽两边都有水
const SPILL = 4 * TIDE_SIZE;

export interface TidePoint {
	x: number;
	y: number;
}

/** 每周一个点，从左到右均匀排开；提交最多的一周最高，没有提交的停在平时的水位。 */
export function tidePoints(counts: number[], max: number): TidePoint[] {
	return counts.map((count, index) => ({
		x: counts.length > 1 ? (index / (counts.length - 1)) * TIDE_SIZE : TIDE_SIZE / 2,
		y: CALM - (max > 0 ? count / max : 0) * (CALM - CREST),
	}));
}

/** 水面那一层：每个点都是平的，相邻两点之间顺着滑过去。 */
export function tidePath(points: TidePoint[]): string {
	return fill(points);
}

/** 底下深的那一层，只跟着水面微微起伏。 */
export function undertowPath(points: TidePoint[]): string {
	return fill(
		points.map(({ x, y }, index) => ({
			x,
			y: CALM + 94 - (CALM - y) * 0.2 + Math.sin(index * 1.7) * 11,
		})),
	);
}

function fill(points: TidePoint[]): string {
	const first = points[0];
	const last = points.at(-1);
	if (!first || !last) return "";
	let path = `M${-SPILL} ${TIDE_SIZE * 1.1}V${round(first.y)}H${round(first.x)}`;
	for (let i = 1; i < points.length; i++) {
		const from = points[i - 1];
		const to = points[i];
		const middle = round((from.x + to.x) / 2);
		path += `C${middle} ${round(from.y)} ${middle} ${round(to.y)} ${round(to.x)} ${round(to.y)}`;
	}
	return `${path}H${TIDE_SIZE + SPILL}V${TIDE_SIZE * 1.1}Z`;
}

/** 服务端和浏览器算出来的小数末位可能不同，统一到一位。 */
function round(value: number) {
	return Math.round(value * 10) / 10;
}
