import { flatten, pointAt } from "../core/flatten.ts";
import { polyline } from "../core/path.ts";
import type { Contour, Path } from "../core/types.ts";

/** 连线可以靠上去的图形边缘：填了色的闭合图形，坐标已换算到整张 SVG。 */
export interface Pond {
	readonly points: Float64Array;
	readonly index: number;
}

/** 取图形在整张 SVG 中的边缘；没有布局能力的环境返回空数组，连线保持原样。 */
export function pondOf(shape: SVGGraphicsElement, path: Path, index: number): Pond[] {
	const m = shape.getCTM?.();
	if (!m) return [];
	return flatten(path, 0.25).contours.map(({ points }) => {
		const moved = new Float64Array(points.length);
		for (let i = 0; i < points.length; i += 2) {
			moved[i] = m.a * points[i] + m.c * points[i + 1] + m.e;
			moved[i + 1] = m.b * points[i] + m.d * points[i + 1] + m.f;
		}
		return { points: moved, index };
	});
}

/** 连线的一端：没有标记、带保留的标记，或箭头已画进笔画；reach 为箭头尖超出端点的距离。 */
export interface End {
	readonly kind: "plain" | "marked" | "arrow";
	readonly reach: number;
}

// 端点离图形边缘超过该距离就当作本来没有相连
const NEAR = 26;
// 端点已在图形里面、且不深于该值时退到边缘；更深的是有意画到中心的线
const SHALLOW = 9;

interface Hit {
	readonly distance: number;
	readonly index: number;
}

/** 沿 (dx, dy) 从 (x, y) 出发，找最近的图形边缘；距离为负表示已经越过边缘，需要往回收。 */
function cast(
	x: number,
	y: number,
	dx: number,
	dy: number,
	ponds: readonly Pond[],
	near: number,
): Hit | undefined {
	let best: Hit | undefined;
	for (const { points, index } of ponds) {
		const n = points.length / 2;
		let inside = false;
		let ahead = Infinity;
		let behind = Infinity;
		for (let i = 0, j = n - 1; i < n; j = i++) {
			const ax = points[j * 2] - x;
			const ay = points[j * 2 + 1] - y;
			const bx = points[i * 2] - x;
			const by = points[i * 2 + 1] - y;
			if (ay > 0 !== by > 0 && 0 < ax + ((bx - ax) * -ay) / (by - ay)) inside = !inside;
			// 以射线为横轴：v 为到射线的有向距离，u 为沿射线的位置
			const va = dx * ay - dy * ax;
			const vb = dx * by - dy * bx;
			if (va > 0 === vb > 0) continue;
			const t = va / (va - vb);
			const u = (ax + (bx - ax) * t) * dx + (ay + (by - ay) * t) * dy;
			// 端点正好压在边缘上时两边都算，免得浮点误差把它判到图形里面去
			if (u > -0.5) ahead = Math.min(ahead, Math.max(0, u));
			if (u < 0.5) behind = Math.min(behind, Math.max(0, -u));
		}
		const distance = inside ? (behind <= SHALLOW ? -behind : undefined) : ahead;
		if (distance === undefined || distance > near) continue;
		if (!best || Math.abs(distance) < Math.abs(best.distance)) best = { distance, index };
	}
	return best;
}

const pos = new Float64Array(4);

/** 截取或顺着切线延长轮廓；head、tail 为两端增加的长度，负值为截短。 */
function stretch(contour: Contour, head: number, tail: number): Path {
	const { points, arc, length } = contour;
	const from = Math.max(0, -head);
	const to = length - Math.max(0, -tail);
	const out: [number, number][] = [];
	const at = (s: number, beyond: number) => {
		pointAt(contour, s, pos);
		out.push([pos[0] + pos[2] * beyond, pos[1] + pos[3] * beyond]);
	};
	at(from, -Math.max(0, head));
	if (head > 0) at(0, 0);
	for (let i = 0; i < arc.length; i++)
		if (arc[i] > from + 0.5 && arc[i] < to - 0.5) out.push([points[i * 2], points[i * 2 + 1]]);
	if (tail > 0) at(length, 0);
	at(to, Math.max(0, tail));
	return polyline(out);
}

/**
 * 让连线两端停在图形边缘外固定的间距上；箭头已画进笔画时，同时把线补到箭头尖。
 *
 * @param gap - 缺省时只补箭头的长度，不找图形
 */
export function settleEnds(
	shape: SVGGraphicsElement,
	path: Path,
	start: End,
	end: End,
	ponds: readonly Pond[],
	gap: number | undefined,
): { path: Path; link?: readonly [number, number] } {
	if (gap === undefined && !start.reach && !end.reach) return { path };
	const { contours } = flatten(path, 0.25);
	if (contours.length !== 1 || contours[0].length < 1) return { path };
	const contour = contours[0];
	const L = contour.length;
	let hits: readonly [Hit | undefined, Hit | undefined] = [undefined, undefined];
	if (gap !== undefined) {
		const m = shape.getCTM?.();
		// 连线与图形都在同一张 SVG 里，按等比缩放换算距离
		const scale = m ? Math.hypot(m.a, m.b) : 0;
		if (m && scale > 0) {
			// 方向取端部一小段的走向，不受最后一个短折线段影响
			const lead = Math.min(6, L / 2);
			const place = (s: number): [number, number] => {
				pointAt(contour, s, pos);
				return [m.a * pos[0] + m.c * pos[1] + m.e, m.b * pos[0] + m.d * pos[1] + m.f];
			};
			const probe = (s: number, inner: number): Hit | undefined => {
				const [ix, iy] = place(inner);
				const [x, y] = place(s);
				const l = Math.hypot(x - ix, y - iy) || 1;
				const hit = cast(x, y, (x - ix) / l, (y - iy) / l, ponds, NEAR * scale);
				return hit && { distance: hit.distance / scale, index: hit.index };
			};
			hits = [probe(0, lead), probe(L, L - lead)];
		}
	}
	const delta = (side: End, hit: Hit | undefined) => {
		if (side.kind === "marked") return 0;
		if (hit && gap !== undefined) return Math.max(hit.distance - gap, -L * 0.3);
		return side.reach;
	};
	const head = delta(start, hits[0]);
	const tail = delta(end, hits[1]);
	return {
		path: Math.abs(head) < 1e-3 && Math.abs(tail) < 1e-3 ? path : stretch(contour, head, tail),
		link: gap === undefined ? undefined : [hits[0]?.index ?? -1, hits[1]?.index ?? -1],
	};
}
