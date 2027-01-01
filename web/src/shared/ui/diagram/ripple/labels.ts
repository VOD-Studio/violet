import { type Box, boxIn, center, hits, offset, type Point } from "./geometry";

const sample = (path: SVGPathElement): Point[] => {
	const length = path.getTotalLength();
	const n = Math.max(2, Math.ceil(length / 6));
	return Array.from({ length: n + 1 }, (_, i) => {
		const p = path.getPointAtLength((length * i) / n);
		return [p.x, p.y];
	});
};

/** 连线上的文字挪到线旁边的空处；四周都挤时留在线上，把线在文字前后断开。 */
export function tidyLabels(svg: SVGSVGElement): void {
	const edges = new Map<string, { path: SVGPathElement; points: Point[] }>();
	for (const path of svg.querySelectorAll<SVGPathElement>("path[data-edge]")) {
		const id = path.getAttribute("data-id");
		if (id) edges.set(id, { path, points: sample(path) });
	}
	if (!edges.size) return;
	const solid = Array.from(svg.querySelectorAll<SVGGraphicsElement>(".node"), (node) =>
		boxIn(svg, node),
	);
	const titles = Array.from(svg.querySelectorAll<SVGGraphicsElement>(".cluster-label"), (label) =>
		boxIn(svg, label),
	);
	const labels = Array.from(
		svg.querySelectorAll<SVGGElement>(".edgeLabel > .label[data-id]"),
	).flatMap((label) => {
		const text = label.querySelector<SVGTextElement>("text");
		const edge = edges.get(label.getAttribute("data-id") ?? "");
		if (!text?.textContent?.trim() || !edge || !label.parentElement) return [];
		return [
			{
				holder: label.parentElement as unknown as SVGGElement,
				text,
				edge,
				box: boxIn(svg, text),
			},
		];
	});
	// 每条线都按同一坐标系比较：嵌套的子图有自己的位移，此时原样保留
	const moved: Box[] = [];
	const crossing = (box: Box, pad: number) => {
		let n = 0;
		for (const { points } of edges.values())
			for (const [x, y] of points)
				if (x > box.x0 - pad && x < box.x1 + pad && y > box.y0 - pad && y < box.y1 + pad)
					n++;
		return n;
	};
	// 离别的线太近会看不出说的是哪一条
	const beside = (box: Box, own: Point[]) => {
		let n = 0;
		for (const { points } of edges.values())
			if (points !== own)
				for (const [x, y] of points)
					if (x > box.x0 - 12 && x < box.x1 + 12 && y > box.y0 - 6 && y < box.y1 + 6) n++;
		return Math.min(n, 4);
	};
	for (const label of labels) {
		const { points, path } = label.edge;
		const nested = path.closest("g[transform]");
		if (nested && nested !== svg) continue;
		const w = label.box.x1 - label.box.x0;
		const h = (label.box.y1 - label.box.y0) * 0.86;
		const [lx, ly] = center(label.box);
		let best: { cost: number; x: number; y: number } | undefined;
		for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) {
			const k = Math.round((points.length - 1) * t);
			const [px, py] = points[k];
			const a = points[Math.max(0, k - 2)];
			const b = points[Math.min(points.length - 1, k + 2)];
			const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
			let nx = (b[1] - a[1]) / l;
			let ny = -(b[0] - a[0]) / l;
			// 首选线的上方或右侧
			if (Math.abs(ny) > 0.5 ? ny > 0 : nx < 0) {
				nx = -nx;
				ny = -ny;
			}
			for (const side of [1, -1]) {
				const reach = (Math.abs(nx) * w) / 2 + (Math.abs(ny) * h) / 2 + 6;
				const x = px + nx * side * reach;
				const y = py + ny * side * reach;
				const box = { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 };
				const blocked =
					solid.filter((s) => hits(box, s, 4)).length +
					titles.filter((s) => hits(box, s, 4)).length +
					moved.filter((s) => hits(box, s, 5)).length;
				const cost =
					blocked * 100 +
					crossing(box, 2) * 12 +
					Math.abs(t - 0.5) * 14 +
					(side < 0 ? 2 : 0) +
					beside(box, label.edge.points) * 2.5;
				if (!best || cost < best.cost) best = { cost, x, y };
			}
		}
		if (best && best.cost < 12) {
			const [ax, ay] = offset(label.holder);
			const dx = best.x - lx;
			const dy = best.y - ly;
			label.holder.setAttribute("transform", `translate(${ax + dx}, ${ay + dy})`);
			moved.push({
				x0: best.x - w / 2,
				y0: best.y - h / 2,
				x1: best.x + w / 2,
				y1: best.y + h / 2,
			});
		} else {
			moved.push(label.box);
			cut(path, points, label.box);
		}
	}
}

/** 把线在文字所占的一段断开，两截各自收尖。 */
function cut(path: SVGPathElement, points: Point[], box: Box): void {
	const inside = points.map(
		([x, y]) => x > box.x0 - 5 && x < box.x1 + 5 && y > box.y0 - 3 && y < box.y1 + 3,
	);
	const from = inside.indexOf(true);
	const to = inside.lastIndexOf(true);
	if (from < 2 || to > points.length - 3) return;
	const d = (part: Point[]) =>
		`M${part.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join("L")}`;
	const head = path.cloneNode(false) as SVGPathElement;
	head.removeAttribute("marker-end");
	head.id = `${path.id}-before`;
	head.setAttribute("d", d(points.slice(0, from)));
	path.removeAttribute("marker-start");
	path.setAttribute("d", d(points.slice(to + 1)));
	path.before(head);
}
