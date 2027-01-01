/** 水道上的一个拐点：横坐标跟着标题深浅，纵坐标在这一行的中线。 */
export type ChannelPoint = readonly [x: number, y: number];

/** 水道两头比首末两行的中线多出这么多。 */
const OVERHANG = 10;
const WATER_HALF = 4;
const HEAD_RADIUS = 7;
/** 每隔多远取一个点，水头才圆。 */
const STEP = 4;
const BEND_STEPS = 9;

const round = (value: number) => Math.round(value * 10) / 10;
const mix = (from: number, to: number, t: number) => from + (to - from) * t;
const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const ease = (t: number) => t * t * (3 - 2 * t);
const at = ([x, y]: ChannelPoint) => `${round(x)} ${round(y)}`;

/** 沿着各条标题的左边走一条弯弯的水道，深浅变化处拐一个缓弯。 */
export function channelLine(points: readonly ChannelPoint[]): ChannelPoint[] {
	if (points.length === 0) return [];
	const first = points[0];
	const last = points[points.length - 1];
	const line: ChannelPoint[] = [[first[0], Math.max(WATER_HALF, first[1] - OVERHANG)]];
	for (const [index, point] of points.entries()) {
		line.push(point);
		const next = points[index + 1];
		if (!next || Math.abs(next[0] - point[0]) < 0.1) continue;
		for (let step = 1; step < BEND_STEPS; step++) {
			const t = step / BEND_STEPS;
			line.push([mix(point[0], next[0], ease(t)), mix(point[1], next[1], t)]);
		}
	}
	line.push([last[0], last[1] + OVERHANG]);
	return line;
}

export const channelPath = (line: readonly ChannelPoint[]) =>
	line.length > 0 ? `M${line.map(at).join("L")}` : "";

/** 读到第几条标题、这一节读了几成，对应水道上的哪个高度。 */
export function waterLevel(
	line: readonly ChannelPoint[],
	centers: readonly number[],
	progress: number,
): number {
	const top = line[0][1];
	const bottom = line[line.length - 1][1];
	const index = Math.floor(progress);
	const center = (k: number) =>
		k < 0 ? top : k >= centers.length ? bottom : (centers[k] ?? bottom);
	return clamp(mix(center(index), center(index + 1), progress - index), top + 1, bottom);
}

/**
 * 水漫到 `level` 时的形状：一条带子，前头鼓成一滴。
 *
 * @param stretch - 水头被滚动拉长多少，0 到 1
 */
export function waterPath(line: readonly ChannelPoint[], level: number, stretch: number): string {
	const filled: ChannelPoint[] = [];
	for (const [index, point] of line.entries()) {
		if (point[1] < level) {
			filled.push(point);
			continue;
		}
		const before = line[index - 1] ?? point;
		const t = (level - before[1]) / Math.max(0.01, point[1] - before[1]);
		filled.push([mix(before[0], point[0], clamp(t)), level]);
		break;
	}
	const even: ChannelPoint[] = [];
	for (let index = 0; index < filled.length - 1; index++) {
		const from = filled[index];
		const to = filled[index + 1];
		const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / STEP));
		for (let step = 0; step < steps; step++) {
			even.push([mix(from[0], to[0], step / steps), mix(from[1], to[1], step / steps)]);
		}
	}
	even.push(filled[filled.length - 1]);

	const neck = 11 + stretch * 13;
	const radius = HEAD_RADIUS - stretch * 1.6;
	const left: ChannelPoint[] = [];
	const right: ChannelPoint[] = [];
	for (const [index, [x, y]] of even.entries()) {
		const before = even[Math.max(0, index - 1)];
		const after = even[Math.min(even.length - 1, index + 1)];
		const length = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1;
		const nx = -(after[1] - before[1]) / length;
		const ny = (after[0] - before[0]) / length;
		const swell = (radius - WATER_HALF) * ease(clamp(1 - (level - y) / neck));
		const half = index === 0 ? WATER_HALF : WATER_HALF + swell;
		left.push([x - nx * half, y - ny * half]);
		right.push([x + nx * half, y + ny * half]);
	}
	const head = round(radius);
	return [
		`M${at(right[0])}A${WATER_HALF} ${WATER_HALF} 0 0 1 ${at(left[0])}`,
		`L${left.map(at).join("L")}`,
		`A${head} ${head} 0 0 1 ${at(right[right.length - 1])}`,
		`L${right.reverse().map(at).join("L")}Z`,
	].join("");
}
