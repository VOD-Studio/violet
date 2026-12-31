import { boxPath } from "@shared/lib/water/water-path";

/** 岸从左边露出视口外，右边是弯弯的水线。单位都是像素，坐标相对这块岸。 */
export interface ShoreSize {
	width: number;
	height: number;
	/** 岸的左边到视口左边还有多远。 */
	left: number;
}

/** 一行里伸进来的一股水。 */
export interface Inlet {
	/** 这一行的中线。 */
	y: number;
	/** 半行高。 */
	half: number;
	/** 伸进来几成；小于零是退过了头，岸往外鼓一点。 */
	depth: number;
	/** 退走后水边还在晃多少。 */
	slosh: number;
}

/** 水边比文字宽出这么多。 */
const REACH = 34;
/** 上下两头的转角各占这么高，水不会漫进去。 */
const HEAD = 74;
const FOOT = 70;
const NARROW_CORNER = 32;
/** 平静的水线隔多远取一个点。 */
const STEP = 17;
const EVEN = 5;
const SMOOTHING = 7;

type Point = [x: number, y: number];

const round = (value: number) => Math.round(value * 10) / 10;
const mix = (from: number, to: number, t: number) => from + (to - from) * t;
const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const ease = (t: number) => t * t * (3 - 2 * t);

/** 平静时的水线。 */
const calm = (width: number, y: number) =>
	width +
	18 * Math.sin(y * 0.0062 + 0.7) +
	9 * Math.sin(y * 0.0151 + 2) +
	4 * Math.sin(y * 0.031);

/**
 * 一股水伸进来的形状。浅的时候是个缓坡，深了才收成一条水道，因此退回去的每一帧都是圆的。
 */
function shape({ y, half, depth, slosh }: Inlet, width: number) {
	const length = depth * (width + 12);
	const reach = Math.abs(length);
	const grown = clamp(reach / 420);
	const channel = grown * grown * (3 - 2 * grown);
	return {
		y,
		slosh,
		depth: length < 0 ? Math.max(length * 0.55, -20) : length,
		steep: 1.5 + 8.5 * channel,
		half: half * (0.86 + 0.12 * grown),
		tip: Math.min(42, reach * 0.3) * clamp(reach / 130),
	};
}

/** 沿着岸线等距取点，再揉几遍，拐角都变圆。 */
function soften(points: readonly Point[]): Point[] {
	const even: Point[] = [points[0]];
	let from = points[0];
	let left = EVEN;
	for (const to of points.slice(1)) {
		let distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
		while (distance >= left) {
			const t = left / distance;
			from = [mix(from[0], to[0], t), mix(from[1], to[1], t)];
			even.push(from);
			distance -= left;
			left = EVEN;
		}
		left -= distance;
		from = to;
	}
	even.push(points[points.length - 1]);
	const relax = (values: readonly number[]) =>
		values.map((value, index) =>
			index > 0 && index < values.length - 1
				? (values[index - 1] + 2 * value + values[index + 1]) / 4
				: value,
		);
	let xs = even.map(([x]) => x);
	let ys = even.map(([, y]) => y);
	for (let round = 0; round < SMOOTHING; round++) {
		xs = relax(xs);
		ys = relax(ys);
	}
	return xs.map((x, index) => [x, ys[index]]);
}

/** 窄屏上的岸：一张圆角的纸。 */
export const narrowShorePath = ({ width, height }: Pick<ShoreSize, "width" | "height">) =>
	boxPath({ x: 0, y: 0, width, height }, [
		NARROW_CORNER,
		NARROW_CORNER,
		NARROW_CORNER,
		NARROW_CORNER,
	]);

/** 宽屏上的岸：左边伸出视口，右边是水线，`inlets` 里的每一行有水漫进来。 */
export function shorePath({ width, height, left }: ShoreSize, inlets: readonly Inlet[]): string {
	const shore = width + REACH;
	const edge = -left - 20;
	const end = height - FOOT;
	const waters = inlets
		.filter(({ depth, slosh }) => Math.abs(depth) > 0.0006 || Math.abs(slosh) > 0.004)
		.map((inlet) => shape(inlet, shore));

	const rows = [end];
	for (let y = HEAD; y < end; y += STEP) rows.push(y);
	for (const water of waters) {
		// 两岸陡，点要按高度分，而不是按行分
		for (let index = 1; index < 40; index++) {
			const level = ease(index / 40) * 0.998 + 0.001;
			const offset = (1 / level - 1) ** (0.5 / water.steep) * water.half;
			rows.push(water.y - offset, water.y + offset);
		}
		for (let step = 0; step <= 12; step++) {
			const offset = step * 0.09 * water.half;
			rows.push(water.y - offset, water.y + offset);
		}
	}
	rows.sort((a, b) => a - b);

	const at = (y: number) => {
		let into = 0;
		let out = 0;
		let slosh = 0;
		for (const water of waters) {
			const away = Math.abs(y - water.y);
			const near = (away / water.half) ** 2;
			const tip = water.depth > 0 ? (water.tip * near) / (1 + 0.4 * near) : 0;
			const depth = (water.depth - tip) / (1 + near ** water.steep);
			if (depth >= 0) {
				// 相邻两行都有水时，中间融成一片
				const blend = clamp(0.5 + (depth - into) / 56);
				into =
					mix(into, depth, blend) +
					28 * blend * (1 - blend) * clamp(Math.min(depth, into) / 40);
			} else {
				out += depth;
			}
			if (water.slosh) {
				slosh +=
					water.slosh * 15 * Math.cos(away * 0.034) * Math.exp(-(away * away) / 15000);
			}
		}
		return calm(shore, y) - into - out + slosh;
	};

	let line: Point[] = [];
	let last = Number.NEGATIVE_INFINITY;
	for (const y of rows) {
		if (y > HEAD && y <= end && y - last > 0.04) {
			line.push([at(y), y]);
			last = y;
		}
	}
	if (waters.length > 0) line = soften(line);

	const top = at(HEAD);
	let curve = `L${round(top)} ${HEAD}`;
	for (let index = 0; index < line.length - 1; index++) {
		const [x, y] = line[index];
		const [nextX, nextY] = line[index + 1];
		curve += `Q${round(x)} ${round(y)} ${round((x + nextX) / 2)} ${round((y + nextY) / 2)}`;
	}
	curve += `L${round(at(end))} ${round(end)}`;

	return [
		`M${round(edge)} 58`,
		`C${round(edge * 0.4)} 20 ${round(shore * 0.3)} 2 ${round(shore * 0.55)} 6`,
		`S${round(shore - 70)} -4 ${round(shore - 34)} 14`,
		`Q${round(calm(shore, 60) + 4)} 30 ${round(top)} ${HEAD}`,
		curve,
		`Q${round(calm(shore, end) - 4)} ${round(height - 20)} ${round(shore - 70)} ${round(height - 12)}`,
		`S${round(shore * 0.5)} ${round(height + 8)} ${round(shore * 0.3)} ${round(height - 6)}`,
		`S${round(edge * 0.5)} ${round(height - 24)} ${round(edge)} ${round(height - 40)}Z`,
	].join("");
}
