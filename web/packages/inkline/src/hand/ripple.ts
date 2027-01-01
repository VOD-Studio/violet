import { pointAt } from "../core/flatten.ts";
import { channel } from "../core/rng.ts";
import type { Contour, DrawContext, Hand, Stroke } from "../core/types.ts";

const SWELL = /* @__PURE__ */ channel("inkline:ripple:swell");
const SWAY = /* @__PURE__ */ channel("inkline:ripple:sway");
const OFFSET = /* @__PURE__ */ channel("inkline:ripple:offset");
const GLINT = /* @__PURE__ */ channel("inkline:ripple:glint");

/** 水纹手法的参数；长度除注明外均为场景单位。 */
export interface RippleOptions {
	/** 线条左右荡开的最大幅度；短线按长度收小，两端始终为 0。 @default 0.9 */
	sway?: number;
	/** 粗细起伏的幅度，[0, 1)。 @default 0.3 */
	swell?: number;
	/** 转弯抹圆的范围：折线像水一样绕过去，不留尖角。 @default 9 */
	bend?: number;
	/** 两端收细的长度，单位为名义线宽。 @default 9 */
	taper?: number;
	/** 两端收到的粗细，相对名义线宽。 @default 0.35 */
	tip?: number;
	/** 箭头最宽处，单位为名义线宽；粗线自动收敛，不会长成大三角。 @default 4.4 */
	head?: number;
}

// 直线上两个控制点的间距；箭头附近另外加密
const STEP = 9;
// 起伏的波长：比节点宽，比整条长连线短，看上去是一缓一急而不是抖动
const WAVE = 74;
// 粗于该值的线不再按比例放大箭头，并整条从粗收到细，像河汊
const THICK = 4;
// 线身荡开成箭头翼的长度，相对箭头长
const FLARE = 0.5;
const LIFT_PAUSE = 30;

// 箭头轮廓的控制点，相对箭头长：翼尖附近最密
const HEAD_STOPS = [0.2, 0.4, 0.6, 0.8, 0.92, 1, 1.03, 1.07, 1.12, 1.19, 1.28, 1.4, 1.55];

const pos = new Float64Array(4);

function smooth(x: number): number {
	const t = Math.max(0, Math.min(1, x));
	return t * t * (3 - 2 * t);
}

/** 取弧长 s 处的位置与切线；在 ±reach 内取加权平均，折角被抹圆而直线与端点不动。 */
function glide(contour: Contour, s: number, reach: number, out: Float64Array): void {
	const h = contour.closed ? reach : Math.min(reach, s, contour.length - s);
	pointAt(contour, s, pos);
	if (h < 0.5) {
		out.set(pos);
		return;
	}
	let x = pos[0] * 3;
	let y = pos[1] * 3;
	let tx = pos[2] * 3;
	let ty = pos[3] * 3;
	for (let k = 1; k <= 2; k++) {
		const weight = 3 - k;
		for (const side of [-1, 1]) {
			pointAt(contour, s + (side * h * k) / 2, pos);
			x += pos[0] * weight;
			y += pos[1] * weight;
			tx += pos[2] * weight;
			ty += pos[3] * weight;
		}
	}
	const l = Math.hypot(tx, ty) || 1;
	out[0] = x / 9;
	out[1] = y / 9;
	out[2] = tx / l;
	out[3] = ty / l;
}

/**
 * 创建水纹手法：一条线一笔到底，粗细缓缓起伏，折角绕成弯；箭头不是另贴的三角，
 * 而是笔尖在末端压下去再提起来。断续线画成一串两头尖的短光。
 *
 * @remarks 压力可以超过 1（箭头处约为线身的四倍），要配响应压感的笔才看得到，见 {@link import("../ripple.ts").rippleStyle}。
 * 首尾始终落在原位置上，不受 `pinEnds` 影响。
 *
 * @example
 * ```ts
 * const still = createRippleHand({ sway: 0, swell: 0.15 });
 * ```
 */
export function createRippleHand(options: RippleOptions = {}, id = "ripple"): Hand {
	const sway = options.sway ?? 0.9;
	const swell = options.swell ?? 0.3;
	const bend = options.bend ?? 9;
	const taper = options.taper ?? 9;
	const tip = options.tip ?? 0.35;
	const head = options.head ?? 4.4;
	const at = new Float64Array(4);

	const trace = (contour: Contour, index: number, ctx: DrawContext, time: number): Stroke[] => {
		const L = contour.length;
		if (L <= 1e-9) return [];
		const w = ctx.width;
		const thick = w >= THICK;
		const phase = ctx.random(OFFSET, index) * 1000;
		const amplitude = contour.closed
			? 0
			: sway * Math.min(1.3, Math.max(0, (L - 24) / 150)) * (thick ? 0.6 : 1);
		// 箭头宽度：细线按倍率，粗线只比线身宽出固定的一圈
		const headWidth = Math.min(head, 2 + 4.8 / w);
		const headLength = Math.min(headWidth * w * 1.42, L * 0.6);
		const arrowStart = !contour.closed && (ctx.arrow === "start" || ctx.arrow === "both");
		const arrowEnd = !contour.closed && (ctx.arrow === "end" || ctx.arrow === "both");

		// d 为到尖端的距离。线身先缓后急地荡开成翼，再直直收到尖上，两侧都微微内收
		const headAt = (d: number, body: number) => {
			const t = d / headLength;
			if (t <= 1) return headWidth * t ** 1.12;
			if (t >= 1 + FLARE) return body;
			return body + (headWidth - body) * (1 - (t - 1) / FLARE) ** 4;
		};
		const reach = Math.min(taper * w, L * 0.4) || 1;
		const width = (s: number) => {
			let body = 1 - swell * (0.5 - 0.5 * ctx.noise(SWELL ^ index, s / WAVE + phase));
			if (thick && !arrowStart && !arrowEnd && !contour.closed)
				return body * (1 - 0.5 * (s / L));
			if (contour.closed) return body;
			body *= arrowStart ? 1 : tip + (1 - tip) * smooth(s / reach);
			body *= arrowEnd ? 1 : tip + (1 - tip) * smooth((L - s) / reach);
			if (arrowStart) body = headAt(s, body);
			if (arrowEnd) body = headAt(L - s, body);
			return body;
		};

		const stroke = (from: number, to: number, pressure: (s: number) => number): Stroke => {
			const stops = new Set<number>([from, to]);
			const n = Math.max(3, Math.ceil((to - from) / STEP));
			for (let i = 1; i < n; i++) stops.add(from + ((to - from) * i) / n);
			// 箭头的轮廓变化快，在它的长度里加密
			for (const [on, edge, sign] of [
				[arrowStart, 0, 1],
				[arrowEnd, L, -1],
			] as const)
				if (on)
					for (let k = 1; k <= HEAD_STOPS.length; k++) {
						const s = edge + sign * headLength * HEAD_STOPS[k - 1];
						if (s > from && s < to) stops.add(s);
					}
			const order = [...stops].sort((a, b) => a - b);
			const points = new Float32Array(order.length * 4);
			order.forEach((s, i) => {
				glide(contour, s, bend, at);
				const calm = smooth(s / 46) * smooth((L - s) / 46);
				const d = amplitude * calm * ctx.noise(SWAY ^ index, s / WAVE + phase);
				points[i * 4] = at[0] - at[3] * d;
				points[i * 4 + 1] = at[1] + at[2] * d;
				points[i * 4 + 2] = pressure(s);
				points[i * 4 + 3] = time + s;
			});
			return { points, curve: true, closed: false, pass: 0 };
		};

		if (contour.closed) {
			// 首尾各收细并交叠一小段，圈看不出接头
			const over = Math.min(16, L * 0.12);
			return [
				stroke(0, L + over, (s) => {
					const edge = Math.min(s, L + over - s) / over;
					return width(s) * (tip + (1 - tip) * smooth(edge));
				}),
			];
		}
		if (!ctx.dashed) return [stroke(0, L, width)];

		// 断续：长短不一的短光，两头收尖；带箭头的一端留出完整的箭头
		const strokes: Stroke[] = [];
		const unit = Math.max(1.6, w);
		const lead = arrowStart ? headLength * 1.5 + 5 * unit : 0;
		const tail = arrowEnd ? headLength * 1.5 + 5 * unit : 0;
		const body = Math.max(0, L - lead - tail);
		const count = Math.max(1, Math.round(body / (9.5 * unit)));
		const gap = 3.4 * unit;
		const cell = body / count;
		const pointed = (a: number, b: number, left: boolean, right: boolean) =>
			stroke(a, b, (s) => {
				const rise = Math.min(4 * unit, (b - a) * 0.5);
				const k = Math.min(
					left ? smooth((s - a) / rise) : 1,
					right ? smooth((b - s) / rise) : 1,
				);
				return Math.max(0.12, width(s) * k * 1.12);
			});
		if (arrowStart) strokes.push(pointed(0, lead, false, true));
		for (let i = 0; i < count; i++) {
			const slip = (ctx.random(GLINT ^ index, i) - 0.5) * gap * 0.5;
			const a = lead + cell * i + (i || arrowStart ? gap / 2 : 0);
			const b = lead + cell * (i + 1) - (i < count - 1 || arrowEnd ? gap / 2 + slip : 0);
			if (b - a > unit) strokes.push(pointed(a, b, true, true));
		}
		if (arrowEnd) strokes.push(pointed(L - tail, L, true, false));
		return strokes;
	};

	return {
		id,
		draws: { arrow: true, dash: true },
		strokes(skeleton, ctx) {
			const strokes: Stroke[] = [];
			let time = 0;
			skeleton.contours.forEach((contour, index) => {
				strokes.push(...trace(contour, index, ctx, time));
				time += contour.length + LIFT_PAUSE;
			});
			return strokes;
		},
	};
}
