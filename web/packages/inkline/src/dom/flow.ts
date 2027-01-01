import { pathFromSvg } from "../core/path.ts";
import { MOVE } from "../core/types.ts";

/** {@link createFlow} 的参数。 */
export interface FlowOptions {
	/** 光走过线的速度，SVG 单位每秒。 @default 320 */
	speed?: number;
	/** 光的长度，SVG 单位。 @default 84 */
	length?: number;
	/** 光的颜色。 @default "currentColor" */
	color?: string;
	/** graph：从没有来路的图形出发，走到哪亮到哪；document：按连线在图中的先后一条接一条，适合时序图。 @default "graph" */
	order?: "graph" | "document";
}

/** 可以随意跳转的流动动画；交给 createPlayer 播放。 */
export interface Flow {
	/** 整张图流完一遍的时间，秒；没有带箭头的连线时为 0。 */
	readonly duration: number;
	/** 显示时间 t（秒）的画面；t 小于 0 或不小于 duration 时图恢复原样。 */
	seek(t: number): void;
}

interface Stream {
	readonly group: Element;
	/** 中心线与半宽向量，每点 [x, y, hx, hy, s]；s 为到线起点的长度，断续线在空隙处另起一段。 */
	readonly parts: readonly Float64Array[];
	readonly length: number;
	readonly from: number;
	readonly to: number;
	start: number;
	light?: SVGPathElement;
}

const NS = "http://www.w3.org/2000/svg";
// 光流进图形后停一停再从另一侧出来
const REST = 0.1;
const S = 5;

/** 从条带轮廓还原中心线和半宽；布局见 InkBatch.ribbons。 */
function readStream(group: Element): Stream | undefined {
	const [from, to] = (group.getAttribute("data-ink-link") ?? "").split(" ").map(Number);
	const parts: Float64Array[] = [];
	let length = 0;
	let lastX = 0;
	let lastY = 0;
	for (const element of Array.from(group.children)) {
		const info = element.getAttribute("data-ink-ribbon")?.split(" ").map(Number);
		if (!info) continue;
		const { verbs, coords } = pathFromSvg(element.getAttribute("d") ?? "");
		let index = -1;
		let at = 0;
		for (let v = 0; v < verbs.length; v++) {
			if (verbs[v] !== MOVE) continue;
			index++;
			const n = info[index * 2];
			const c = info[index * 2 + 1];
			const part = new Float64Array(n * S);
			for (let i = 0; i < n; i++) {
				const l = at + i * 2;
				const r = at + (2 * n + c - 1 - i) * 2;
				const x = (coords[l] + coords[r]) / 2;
				const y = (coords[l + 1] + coords[r + 1]) / 2;
				if (i || parts.length) length += Math.hypot(x - lastX, y - lastY);
				part.set(
					[
						x,
						y,
						(coords[l] - coords[r]) / 2,
						(coords[l + 1] - coords[r + 1]) / 2,
						length,
					],
					i * S,
				);
				lastX = x;
				lastY = y;
			}
			parts.push(part);
			at += (2 * n + 2 * c) * 2;
		}
	}
	return parts.length ? { group, parts, length, from, to, start: 0 } : undefined;
}

/** 给每条线排出发时间：到达一个图形后，它出去的线才开始流；回头的线只流一次，不会循环。 */
function arrange(streams: readonly Stream[], speed: number, order: FlowOptions["order"]): number {
	const time = (stream: Stream) => stream.length / speed;
	if (order === "document") {
		let t = 0;
		for (const stream of streams) {
			stream.start = t;
			t += time(stream) + REST;
		}
		return t;
	}
	const arrival = new Map<number, number>();
	const entered = new Set(streams.map((stream) => stream.to));
	for (const { from } of streams) if (from < 0 || !entered.has(from)) arrival.set(from, 0);
	// 整张图是一个环时没有源头，从第一条线出发
	if (!arrival.size && streams.length) arrival.set(streams[0].from, 0);
	const waiting = new Set(streams);
	while (waiting.size) {
		let next: Stream | undefined;
		for (const stream of waiting) {
			const at = arrival.get(stream.from);
			if (at !== undefined && (!next || at < next.start)) {
				stream.start = at;
				next = stream;
			}
		}
		if (!next) {
			// 与源头不相连的环
			const [first] = waiting;
			arrival.set(first.from, 0);
			continue;
		}
		waiting.delete(next);
		const end = next.start + time(next) + REST;
		if (next.to >= 0) arrival.set(next.to, Math.min(arrival.get(next.to) ?? Infinity, end));
	}
	return Math.max(0, ...streams.map((stream) => stream.start + time(stream)));
}

const fixed = (n: number) => Math.round(n * 100) / 100;

/** 光在 [tail, front] 之间的轮廓：沿着线身，前端短促收尖，后端拖长变细。 */
function lightShape(stream: Stream, tail: number, front: number): string {
	const span = front - tail;
	let d = "";
	for (const part of stream.parts) {
		const n = part.length / S;
		if (part[(n - 1) * S + 4] <= tail || part[4] >= front) continue;
		const left: string[] = [];
		const right: string[] = [];
		const put = (x: number, y: number, hx: number, hy: number, s: number) => {
			const u = (s - tail) / span;
			const k = 1.35 * Math.min(1, u / 0.75) ** 1.5 * Math.min(1, (1 - u) / 0.12);
			left.push(`${fixed(x + hx * k)} ${fixed(y + hy * k)}`);
			right.push(`${fixed(x - hx * k)} ${fixed(y - hy * k)}`);
		};
		for (let i = 0; i < n; i++) {
			const o = i * S;
			if (i) {
				const a = o - S;
				// 光的两端落在两点之间时补一个插值点
				for (const edge of [tail, tail + span * 0.75, tail + span * 0.88, front]) {
					if (edge <= part[a + 4] || edge >= part[o + 4]) continue;
					const t = (edge - part[a + 4]) / (part[o + 4] - part[a + 4]);
					const mix = (k: number) => part[a + k] + (part[o + k] - part[a + k]) * t;
					put(mix(0), mix(1), mix(2), mix(3), edge);
				}
			}
			if (part[o + 4] >= tail && part[o + 4] <= front)
				put(part[o], part[o + 1], part[o + 2], part[o + 3], part[o + 4]);
		}
		if (left.length > 1) d += `M${left.join("L")}L${right.reverse().join("L")}Z`;
	}
	return d;
}

/**
 * 让一道光顺着连线流过整张图：从源头出发，流进一个图形，再从它出去的线继续。图本身始终完整可见。
 *
 * @param svg - 由 {@link import("./ink-svg.ts").inkSvg} 以 `flow: true` 与水纹手法画出的 SVG；
 * 序列化后重新挂载的也可以，所需信息都在元素属性里
 * @remarks 每帧只改正在流动的几条线；不需要光时调用 `seek(-1)` 移除全部附加元素。
 *
 * @example
 * ```ts
 * const flow = createFlow(svg, { color: "#0B6C8C" });
 * createPlayer({ duration: flow.duration, onFrame: flow.seek }).play();
 * ```
 */
export function createFlow(svg: SVGSVGElement, options: FlowOptions = {}): Flow {
	const speed = options.speed ?? 320;
	const length = options.length ?? 84;
	const streams = Array.from(svg.querySelectorAll("[data-ink-link]")).flatMap(
		(group) => readStream(group) ?? [],
	);
	const settled = arrange(streams, speed, options.order);
	const duration = streams.length ? settled + length / speed : 0;
	return {
		duration,
		seek(t) {
			for (const stream of streams) {
				const front = (t - stream.start) * speed;
				const tail = front - length;
				const on = t >= 0 && t < duration && front > 0 && tail < stream.length;
				if (!on) {
					stream.light?.remove();
					stream.light = undefined;
					continue;
				}
				if (!stream.light) {
					stream.light = svg.ownerDocument.createElementNS(NS, "path");
					stream.light.setAttribute("aria-hidden", "true");
					stream.light.setAttribute(
						"style",
						`fill:${options.color ?? "currentColor"} !important;stroke:none !important`,
					);
					stream.group.append(stream.light);
				}
				stream.light.setAttribute("d", lightShape(stream, tail, front));
			}
		},
	};
}
