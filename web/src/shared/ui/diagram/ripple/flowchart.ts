import type { DiagramPalette } from "../lake-theme";
import {
	type Box,
	boxIn,
	CAPSULE,
	type Corners,
	center,
	cssColor,
	make,
	offset,
	type Point,
} from "./geometry";

/** 起点背后的水波：沿胶囊外侧一圈的一段弧，中心朝着 back 方向。 */
function wake(box: Box, offset: number, back: Point, span: number): string {
	const r = (box.y1 - box.y0) / 2 + offset;
	const [cx, cy] = center(box);
	const half = Math.max(0, (box.x1 - box.x0) / 2 + offset - r);
	const sides = half * 2;
	const arc = Math.PI * r;
	const perimeter = 2 * (sides + arc);
	// 从右侧中点起顺时针
	const at = (s: number): Point => {
		let d = ((s % perimeter) + perimeter) % perimeter;
		if (d < arc / 2) return [cx + half + r * Math.cos(d / r), cy + r * Math.sin(d / r)];
		d -= arc / 2;
		if (d < sides) return [cx + half - d, cy + r];
		d -= sides;
		if (d < arc) {
			const a = Math.PI / 2 + d / r;
			return [cx - half + r * Math.cos(a), cy + r * Math.sin(a)];
		}
		d -= arc;
		if (d < sides) return [cx - half + d, cy - r];
		d -= sides;
		const a = -Math.PI / 2 + d / r;
		return [cx + half + r * Math.cos(a), cy + r * Math.sin(a)];
	};
	const vertical = Math.abs(back[1]) > Math.abs(back[0]);
	const middle = vertical
		? back[1] < 0
			? arc / 2 + sides + arc + sides / 2
			: arc / 2 + sides / 2
		: back[0] < 0
			? perimeter / 2
			: 0;
	const length = Math.min(vertical ? sides + arc * span : arc * (0.55 + span), perimeter * 0.72);
	const points: Point[] = [];
	for (let i = 0; i <= 32; i++) points.push(at(middle - length / 2 + (length * i) / 32));
	return `M${points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join("L")}`;
}

/** 流程图：按出入线认出起点、终点和判断，各给一种轮廓。 */
export function tidyNodes(svg: SVGSVGElement, c: DiagramPalette, corners: Corners): void {
	const view = svg.ownerDocument.defaultView as Window;
	const nodes = new Map<string, SVGGElement>();
	for (const node of svg.querySelectorAll<SVGGElement>(".node[id*='flowchart-']")) {
		const id = /flowchart-(.+)-\d+$/.exec(node.id)?.[1];
		if (id) nodes.set(id, node);
	}
	const incoming = new Set<string>();
	const outgoing = new Map<string, SVGPathElement>();
	for (const edge of svg.querySelectorAll<SVGPathElement>("path.flowchart-link")) {
		const pair = /^L_(.+)_\d+$/.exec(edge.getAttribute("data-id") ?? "")?.[1];
		if (!pair) continue;
		for (let i = pair.indexOf("_"); i > 0; i = pair.indexOf("_", i + 1)) {
			const from = pair.slice(0, i);
			const to = pair.slice(i + 1);
			if (!nodes.has(from) || !nodes.has(to)) continue;
			if (!outgoing.has(from)) outgoing.set(from, edge);
			if (from !== to) incoming.add(to);
			break;
		}
	}
	const plain = cssColor(svg, c.node);
	for (const [id, node] of nodes) {
		const shape = node.querySelector<SVGGraphicsElement>(":scope > .label-container");
		if (!shape) continue;
		const painted =
			shape.localName === "g"
				? (shape.querySelector<SVGGraphicsElement>("path") ?? shape)
				: shape;
		const fill = view.getComputedStyle(painted).getPropertyValue("fill");
		const authored = cssColor(svg, fill) !== plain && shape.localName !== "g" && !!fill;
		const first = !incoming.has(id) && outgoing.has(id);
		const last = incoming.has(id) && !outgoing.has(id);
		const b = shape.getBBox();
		const [tx, ty] = offset(shape);
		const x = b.x + tx;
		const y = b.y + ty;
		const boxy = shape.localName === "rect" || (shape.localName === "g" && isStadium(painted));
		const round = shape.localName === "circle" || shape.localName === "ellipse";
		let target = shape;
		if (boxy) {
			target = make(svg, "rect", {
				class: "label-container",
				x,
				y,
				width: b.width,
				height: b.height,
			}) as SVGGraphicsElement;
			const style = shape.getAttribute("style");
			if (style) target.setAttribute("style", style);
			shape.replaceWith(target);
			corners.set(
				target,
				first || last || shape.localName === "g" ? Math.min(CAPSULE, b.height / 2, 30) : 13,
			);
		} else if (shape.localName === "polygon") {
			corners.set(target, isDiamond(shape) ? 15 : 9);
			// 子流程：两侧各留一道细线
			if ((shape.getAttribute("points") ?? "").trim().split(/[\s,]+/).length === 20)
				for (const at of [x + 9, x + b.width - 9])
					shape.after(
						make(svg, "path", {
							d: `M${at},${y + 9}L${at},${y + b.height - 9}`,
							class: "lake-rim",
							style: `fill:none;stroke:${c.line};stroke-width:1.5`,
						}),
					);
		} else if (shape.localName === "path" && /a[\d.]/.test(shape.getAttribute("d") ?? "")) {
			// 圆柱：没有描边就看不出顶面，补一道弧
			const rx = b.width / 2;
			const ry = rx / (2.5 + b.width / 50);
			const rim = make(svg, "path", {
				d: `M${x + 7},${y + ry + 3}A${rx - 4},${ry} 0 0 0 ${x + b.width - 7},${y + ry + 3}`,
				class: "lake-rim",
				style: `fill:none;stroke:${c.line};stroke-width:1.5`,
			});
			shape.after(rim);
		}
		if (!authored) {
			const role = last ? c.deep : isDiamond(shape) ? c.ask : c.node;
			target.style.setProperty("fill", role, "important");
			if (last)
				for (const text of node.querySelectorAll<SVGElement>(".label text, .label tspan"))
					text.style.setProperty("fill", c.onDeep, "important");
		}
		if (first && !round) {
			const edge = outgoing.get(id);
			const own = { x0: x, y0: y, x1: x + b.width, y1: y + b.height };
			const from = boxIn(svg, node);
			const start = edge
				?.getAttribute("d")
				?.match(/-?[\d.]+/g)
				?.slice(0, 2)
				.map(Number) ?? [0, 0];
			const [cx, cy] = center(from);
			// 水波朝连线反方向荡开，不挡出去的线
			const back: Point = [
				(cx - start[0]) / (from.x1 - from.x0),
				(cy - start[1]) / (from.y1 - from.y0),
			];
			for (const [offset, span, width, opacity] of [
				[5, 0.62, 1.9, 0.9],
				[10, 0.3, 1.6, 0.5],
			] as const)
				target.before(
					make(svg, "path", {
						d: wake(own, offset, back, span),
						class: "lake-wake",
						style: `fill:none;stroke:${c.line};stroke-width:${width};opacity:${opacity}`,
					}),
				);
		}
	}
}

/** 手绘引擎拼出来的胶囊：最左边的点都在半高附近。 */
function isStadium(shape: SVGGraphicsElement): boolean {
	const n = (shape.getAttribute("d") ?? "").match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? [];
	const xs = n.filter((_, i) => !(i % 2));
	const ys = n.filter((_, i) => i % 2);
	const left = Math.min(...xs);
	const height = Math.max(...ys) - Math.min(...ys);
	const middle = (Math.max(...ys) + Math.min(...ys)) / 2;
	return (
		xs.length > 8 && xs.every((x, i) => x > left + 1 || Math.abs(ys[i] - middle) < height * 0.3)
	);
}

function isDiamond(shape: Element): boolean {
	const n = (shape.getAttribute("points") ?? "")
		.trim()
		.split(/[\s,]+/)
		.map(Number);
	return shape.localName === "polygon" && n.length === 8 && new Set([n[0], n[4]]).size === 1;
}

export function tidyGroups(svg: SVGSVGElement, corners: Corners): void {
	for (const group of svg.querySelectorAll<SVGGElement>(".cluster:not(.statediagram-cluster)")) {
		const rect = group.querySelector<SVGRectElement>("rect");
		const label = group.querySelector<SVGGElement>(".cluster-label");
		if (!rect) continue;
		corners.set(rect, 20);
		const text = label?.querySelector("text");
		if (!label || !text) continue;
		const box = boxIn(svg, text);
		const frame = boxIn(svg, rect);
		const [ax, ay] = offset(label);
		label.setAttribute(
			"transform",
			`translate(${ax + frame.x0 + 18 - box.x0}, ${ay + frame.y0 + 9 - box.y0})`,
		);
	}
}
