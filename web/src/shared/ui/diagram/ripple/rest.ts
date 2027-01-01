import type { DiagramPalette } from "../lake-theme";
import { boxIn, CAPSULE, type Corners, make, offset } from "./geometry";

// 甘特图左边留给分组名的宽度
const MARGIN = 75;

/** 状态图、类图、ER、甘特：只管抹圆和主次。 */
export function tidyRest(svg: SVGSVGElement, c: DiagramPalette, corners: Corners): void {
	for (const rect of svg.querySelectorAll(
		".statediagram-state rect.basic, .statediagram-state rect.label-container",
	))
		corners.set(rect, 13);
	for (const rect of svg.querySelectorAll(
		".statediagram-cluster rect.outer, .statediagram-cluster rect.inner",
	))
		corners.set(rect, 18);
	for (const rect of svg.querySelectorAll("rect.task")) corners.set(rect, CAPSULE);
	for (const rect of svg.querySelectorAll("rect.section")) corners.set(rect, 12);
	for (const rect of svg.querySelectorAll(".legend rect")) corners.set(rect, 6);
	for (const path of svg.querySelectorAll(
		".classGroup .outer-path path, .node .outer-path path, .node .basic path",
	))
		if (!corners.has(path)) corners.set(path, 13);
	// 类和数据表：只留横向分栏，两头不顶到边
	for (const divider of svg.querySelectorAll<SVGGElement>(".node .divider")) {
		const b = divider.getBBox();
		const y = (b.y + b.height / 2).toFixed(2);
		const line = make(svg, "path", {
			d: `M${b.x + 14},${y}L${b.x + b.width - 14},${y}`,
			style: `fill:none;stroke:${c.ask};stroke-width:1.6`,
		});
		divider.replaceChildren(...(b.width > b.height ? [line] : []));
	}
	for (const row of svg.querySelectorAll<SVGElement>("[class^='row-rect'] path")) {
		row.style.setProperty("fill", "none", "important");
		row.style.setProperty("stroke", "none", "important");
	}
	for (const key of svg.querySelectorAll<SVGElement>(
		".attribute-type tspan, .attribute-keys tspan",
	))
		key.style.setProperty("fill", c.inkSoft, "important");
	for (const title of svg.querySelectorAll<SVGElement>(".statediagram-cluster .cluster-label")) {
		const [x, y] = offset(title);
		title.setAttribute("transform", `translate(${x}, ${y + 5})`);
	}
	// 甘特：里程碑直接画成菱形，今天的线退到条子后面、只跨网格那一段
	for (const stone of svg.querySelectorAll<SVGRectElement>("rect.milestone")) {
		const b = {
			x: Number(stone.getAttribute("x")),
			y: Number(stone.getAttribute("y")),
			w: Number(stone.getAttribute("width")),
			h: Number(stone.getAttribute("height")),
		};
		const [x, y, r] = [b.x + b.w / 2, b.y + b.h / 2, b.h / 2];
		const gem = make(svg, "polygon", {
			points: `${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`,
			style: `fill:${c.deep}`,
		});
		corners.set(gem, 5);
		// 名字比菱形宽，写在它左边；太靠左就放右边，免得盖住分组名
		const name = svg.ownerDocument.getElementById(`${stone.id}-text`);
		if (name instanceof SVGTextElement) {
			const left = x - r - 8;
			const fits = left - name.getBBox().width > MARGIN;
			name.setAttribute("x", String(fits ? left : x + r + 8));
			name.style.setProperty("text-anchor", fits ? "end" : "start", "important");
			name.style.setProperty("fill", c.ink, "important");
		}
		stone.replaceWith(gem);
	}
	const today = svg.querySelector(".today");
	const bars = svg.querySelector("rect.task")?.parentElement;
	if (today && bars) {
		const grid = svg.querySelector<SVGGElement>(".grid .tick line");
		const line = today.querySelector("line");
		if (grid && line) {
			const g = boxIn(svg, grid);
			line.setAttribute("y1", String(g.y0));
			line.setAttribute("y2", String(g.y1));
		}
		bars.before(today);
	}
	// 状态图的起止：起点带水波，终点是一圈水里沉着的点
	const dot = (r: number) =>
		make(svg, "circle", {
			cx: 0,
			cy: 0,
			r,
			style: `fill:${c.deep} !important;stroke:none !important`,
		});
	const ring = (r: number, from: number, to: number, width: number, opacity: number) => {
		const p = (a: number) => `${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`;
		const full = to - from >= Math.PI * 2;
		const d = full
			? `M${p(0)}A${r},${r} 0 1 1 ${p(Math.PI)}A${r},${r} 0 1 1 ${p(0)}Z`
			: `M${p(from)}A${r},${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${p(to)}`;
		return make(svg, "path", {
			d,
			style: `fill:none !important;stroke:${c.line} !important;stroke-width:${width};opacity:${opacity}`,
		});
	};
	for (const start of svg.querySelectorAll(".node[id*='_start']"))
		start.replaceChildren(
			ring(11.5, -2.7, -0.44, 1.9, 0.9),
			ring(16, -2.25, -0.89, 1.6, 0.5),
			dot(6.5),
		);
	for (const end of svg.querySelectorAll(".node[id*='_end']"))
		end.replaceChildren(ring(9, 0, 7, 2, 1), dot(4.5));
}
