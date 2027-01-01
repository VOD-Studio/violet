import type { DiagramPalette } from "../lake-theme";
import { CAPSULE, type Corners, make, offset } from "./geometry";

/** 导图：中心最深，第一层上色，末梢回到浅底，颜色留在枝条上。 */
export function tidyMind(svg: SVGSVGElement, c: DiagramPalette, corners: Corners): void {
	const nodes = svg.querySelectorAll<SVGGElement>(".mindmap-node");
	if (!nodes.length) return;
	const parents = new Set<string>();
	const deep = new Set<string>();
	for (const edge of svg.querySelectorAll("path[data-edge]")) {
		const pair = /^edge_(\d+)_(\d+)$/.exec(edge.getAttribute("data-id") ?? "");
		if (!pair) continue;
		parents.add(pair[1]);
		if (pair[1] !== "0") deep.add(pair[2]);
	}
	for (const node of nodes) {
		const id = /node_(\d+)$/.exec(node.id)?.[1] ?? "";
		const shape = node.querySelector<SVGGraphicsElement>(
			".label-container, .node-bkg, rect, path, circle",
		);
		if (!shape) continue;
		for (const line of node.querySelectorAll("line")) line.remove();
		corners.set(shape, CAPSULE);
		if (shape.localName === "path") {
			// 圆角矩形是拼出来的路径，换成同样大小的矩形再抹圆
			const b = shape.getBBox();
			const [x, y] = offset(shape);
			const rect = make(svg, "rect", {
				class: shape.getAttribute("class") ?? "",
				x: b.x + x,
				y: b.y + y,
				width: b.width,
				height: b.height,
			});
			shape.replaceWith(rect);
			corners.set(rect, CAPSULE);
			if (deep.has(id) && !parents.has(id))
				rect.style.setProperty("fill", c.node, "important");
		}
		if (deep.has(id) && !parents.has(id))
			for (const text of node.querySelectorAll<SVGElement>("text, tspan"))
				text.style.setProperty("fill", c.ink, "important");
	}
}
