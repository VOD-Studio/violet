/** 气泡相对所在组的位置，单位像素。 */
export interface BubbleBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

type Point = [x: number, y: number];

/** 四角圆角依次为左上、右上、右下、左下。 */
type Corners = readonly [number, number, number, number];

const RADIUS = 18;
/** 间隔再大就断开；从贴着到断开，水颈越来越细。 */
const REACH = 22;
const TOUCHING = 3;
/** 两侧收腰的深浅：靠边对齐的一侧几乎不收，宽度不同的一侧收得明显。 */
const ALIGNED_NOTCH = 1.4;

const round = (value: number) => Math.round(value * 100) / 100;
const mix = (from: number, to: number, t: number) => from + (to - from) * t;
const clamp = (value: number) => Math.min(1, Math.max(0, value));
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

/** 带圆角的一块水面，圆角用来定水颈从哪里开始收。 */
export interface RoundedBox extends BubbleBox {
	radius: number;
}

/**
 * 上下两块之间的水颈，把它们连成一整块，离得越远越细。
 *
 * @param notch - 贴着时左右两侧各往里收多少
 * @returns SVG 路径；离得太远或几乎不重叠时为空串
 */
export function joinPath(
	above: RoundedBox,
	below: RoundedBox,
	[notchLeft, notchRight]: readonly [number, number],
): string {
	const bottom = above.y + above.height;
	const overlap =
		Math.min(above.x + above.width, below.x + below.width) - Math.max(above.x, below.x);
	if (below.y - bottom > REACH || overlap < 14) return "";
	const far = clamp((below.y - bottom - TOUCHING) / (REACH - TOUCHING)) ** 0.8;
	const radiusAbove = Math.min(above.radius, above.height / 2);
	const radiusBelow = Math.min(below.radius, below.height / 2);
	const right = side(
		above.x + above.width,
		below.x + below.width,
		bottom,
		below.y,
		radiusAbove,
		radiusBelow,
		mix(notchRight, overlap / 2, far),
		1,
	);
	const left = side(
		above.x,
		below.x,
		bottom,
		below.y,
		radiusAbove,
		radiusBelow,
		mix(notchLeft, overlap / 2, far),
		-1,
	).reverse();
	return `M${format(right.slice(0, 1))}C${format(right.slice(1, 4))}C${format(right.slice(4))}L${format(left.slice(0, 1))}C${format(left.slice(1, 4))}C${format(left.slice(4))}Z`;
}

/**
 * 上下两个气泡之间的水颈。
 *
 * @param mine - 自己的消息靠右对齐，收腰放在左侧
 * @returns SVG 路径；离得太远或几乎不重叠时为空串
 */
export function neckPath(above: BubbleBox, below: BubbleBox, mine: boolean): string {
	const loose = mix(1, 9, clamp(Math.abs(above.width - below.width) / 44));
	return joinPath(
		{ ...above, radius: RADIUS },
		{ ...below, radius: RADIUS },
		mine ? [loose, ALIGNED_NOTCH] : [ALIGNED_NOTCH, loose],
	);
}

/** 自上而下的几块融成一整块。`corners` 省略时四角都用 `radius`。 */
export function columnPath(
	boxes: readonly (RoundedBox & { corners?: Corners })[],
	notch: readonly [left: number, right: number],
): string {
	return boxes
		.map((box, index) => {
			const { radius, corners = [radius, radius, radius, radius] } = box;
			const next = boxes[index + 1];
			return boxPath(box, corners) + (next ? joinPath(box, next, notch) : "");
		})
		.join("");
}

/** 圆角矩形，圆角不会超过短边的一半。 */
export function boxPath({ x, y, width, height }: BubbleBox, radii: Corners): string {
	const limit = Math.max(0, Math.min(width, height) / 2);
	const [a, b, c, d] = radii.map((radius) => Math.min(radius, limit));
	const right = x + width;
	const bottom = y + height;
	const arc = (radius: number, toX: number, toY: number) =>
		`A${round(radius)} ${round(radius)} 0 0 1 ${round(toX)} ${round(toY)}`;
	return `M${round(x + a)} ${round(y)}H${round(right - b)}${arc(b, right, y + b)}V${round(bottom - c)}${arc(c, right - c, bottom)}H${round(x + d)}${arc(d, x, bottom - d)}V${round(y + a)}${arc(a, x + a, y)}Z`;
}

/** 点到圆角矩形边缘的距离，在里面为负。 */
function distanceTo({ x, y, width, height }: BubbleBox, radii: Corners, [px, py]: Point): number {
	const dx = px - (x + width / 2);
	const dy = py - (y + height / 2);
	const corner = dy < 0 ? (dx < 0 ? 0 : 1) : dx < 0 ? 3 : 2;
	const radius = Math.min(radii[corner], width / 2, height / 2);
	const qx = Math.abs(dx) - width / 2 + radius;
	const qy = Math.abs(dy) - height / 2 + radius;
	return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - radius;
}

/** 从 `point` 往圆角矩形走 `distance`，落在它的边上。 */
function towards(box: BubbleBox, radii: Corners, [x, y]: Point, distance: number): Point {
	const step = 0.01;
	const slopeX = distanceTo(box, radii, [x + step, y]) - distanceTo(box, radii, [x - step, y]);
	const slopeY = distanceTo(box, radii, [x, y + step]) - distanceTo(box, radii, [x, y - step]);
	const length = Math.hypot(slopeX, slopeY) || 1;
	return [x - (slopeX / length) * distance, y - (slopeY / length) * distance];
}

/** 沿胶囊上半边外面 `gap` 处从左中走到右中，`t` 从 0 到 1；同时给出胶囊上最近的点。 */
function alongTop({ x, y, width, height }: BubbleBox, gap: number, t: number) {
	const radius = Math.min(width, height) / 2;
	const flat = width - radius * 2;
	const turn = ((radius + gap) * Math.PI) / 2;
	const at = t * (turn * 2 + flat);
	const straight = Math.min(flat, Math.max(0, at - turn));
	const turned = at - straight;
	const angle = Math.PI + (turned / (turn * 2)) * Math.PI;
	const cx = x + radius + straight;
	const on = (r: number): Point => [cx + r * Math.cos(angle), y + radius + r * Math.sin(angle)];
	return { outside: on(radius + gap), touch: on(radius) };
}

const TOP_SAMPLES = 32;

/**
 * 挂在气泡边上的胶囊和气泡之间的弧形接缝。
 *
 * 接缝只长在两者真正挨着的地方：胶囊比气泡宽、伸出气泡的圆角时，弧线从气泡的圆角或侧边接过去。
 *
 * @param fillet - 弧线的半径
 * @returns SVG 路径；挨不着时为空串
 */
export function budNeckPath(
	bubble: BubbleBox,
	radii: Corners,
	pill: BubbleBox,
	fillet: number,
): string {
	if (fillet <= 0) return "";
	const gapAt = (t: number) =>
		distanceTo(bubble, radii, alongTop(pill, fillet, t).outside) - fillet;
	let first = -1;
	let last = -1;
	for (let i = 0; i <= TOP_SAMPLES; i++) {
		if (gapAt(i / TOP_SAMPLES) >= 0) continue;
		if (first < 0) first = i;
		last = i;
	}
	if (first < 0) return "";
	const edge = (inside: number, outside: number) => {
		if (outside < 0 || outside > TOP_SAMPLES) return inside / TOP_SAMPLES;
		let near = inside / TOP_SAMPLES;
		let far = outside / TOP_SAMPLES;
		for (let i = 0; i < 12; i++) {
			const middle = (near + far) / 2;
			if (gapAt(middle) < 0) near = middle;
			else far = middle;
		}
		return near;
	};
	const left = alongTop(pill, fillet, edge(first, first - 1));
	const right = alongTop(pill, fillet, edge(last, last + 1));
	const from = towards(bubble, radii, left.outside, fillet);
	const to = towards(bubble, radii, right.outside, fillet);
	const arc = `A${round(fillet)} ${round(fillet)} 0 0 0 `;
	return `M${format([from])}L${format([to])}${arc}${format([right.touch])}L${format([left.touch])}${arc}${format([from])}Z`;
}

/** 一颗圆水珠。 */
export interface Drop {
	x: number;
	y: number;
	radius: number;
}

export function dropPath({ x, y, radius }: Drop): string {
	if (radius <= 0) return "";
	const r = round(radius);
	return `M${round(x - radius)} ${round(y)}A${r} ${r} 0 1 1 ${round(x + radius)} ${round(y)}A${r} ${r} 0 1 1 ${round(x - radius)} ${round(y)}Z`;
}

/**
 * 两颗水珠之间的水颈。
 *
 * @param reach - 圆心距离超过半径之和的这么多倍就断开
 */
export function linkPath(from: Drop, to: Drop, reach = 1.6): string {
	const distance = Math.hypot(to.x - from.x, to.y - from.y);
	const sum = from.radius + to.radius;
	if (
		from.radius <= 0 ||
		to.radius <= 0 ||
		distance > sum * reach ||
		distance <= Math.abs(from.radius - to.radius)
	) {
		return "";
	}
	const spread = 0.5;
	const quarter = Math.PI / 2;
	const angle = Math.atan2(to.y - from.y, to.x - from.x);
	const tangent = Math.acos(clampCosine((from.radius - to.radius) / distance));
	const crossing = (near: number, far: number) =>
		distance < sum
			? Math.acos(clampCosine((near ** 2 + distance ** 2 - far ** 2) / (2 * near * distance)))
			: 0;
	const cutFrom = crossing(from.radius, to.radius);
	const cutTo = crossing(to.radius, from.radius);
	const openFrom = cutFrom + (tangent - cutFrom) * spread;
	const openTo = cutTo + (Math.PI - cutTo - tangent) * spread;
	const on = (drop: Drop, at: number): Point => [
		drop.x + drop.radius * Math.cos(at),
		drop.y + drop.radius * Math.sin(at),
	];
	const move = ([x, y]: Point, at: number, length: number): Point => [
		x + length * Math.cos(at),
		y + length * Math.sin(at),
	];
	const [a1, a2] = [angle + openFrom, angle - openFrom];
	const [a3, a4] = [angle + Math.PI - openTo, angle - Math.PI + openTo];
	const [p1, p2, p3, p4] = [on(from, a1), on(from, a2), on(to, a3), on(to, a4)];
	const pull =
		Math.min(spread * 2.4, Math.hypot(p1[0] - p3[0], p1[1] - p3[1]) / sum) *
		Math.min(1, (distance * 2) / sum);
	const [h1, h2] = [from.radius * pull, to.radius * pull];
	return `M${format([p2])}C${format([move(p2, a2 + quarter, h1), move(p4, a4 - quarter, h2), p4])}L${format([p3])}C${format([move(p3, a3 + quarter, h2), move(p1, a1 - quarter, h1), p1])}Z`;
}

const clampCosine = (value: number) => Math.min(1, Math.max(-1, value));
