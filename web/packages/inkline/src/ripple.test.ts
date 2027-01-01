import { afterEach, describe, expect, it } from "vitest";
import { createFlow, inkSvg } from "./dom/index.ts";
import {
	circle,
	type Drawing,
	draw,
	gpen,
	line,
	pathFromSvg,
	polygon,
	rect,
	rippleStyle,
	roundCorners,
	type SceneItem,
	styles,
} from "./index.ts";

const ink = (items: SceneItem[], seed = 1): Drawing =>
	draw({ width: 300, height: 200, items }, { style: rippleStyle, seed, width: 2 });

/** 条带在每个采样点的中心与全宽。 */
function profile(drawing: Drawing, item = 0) {
	const [batch] = drawing.items[item].batches;
	const [n, c] = batch.ribbons ?? [];
	return Array.from({ length: n }, (_, i) => {
		const l = i * 2;
		const r = (2 * n + c - 1 - i) * 2;
		const [x0, y0, x1, y1] = [l, l + 1, r, r + 1].map((k) => batch.coords[k]);
		return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, width: Math.hypot(x0 - x1, y0 - y1) };
	});
}

describe("ripple hand", () => {
	it("grows the arrowhead out of the same stroke and lands its tip on the end point", () => {
		const points = profile(ink([{ id: "a", path: line(10, 50, 210, 50), arrow: "end" }]));
		const widest = points.reduce((a, b) => (b.width > a.width ? b : a));
		expect(points[0].x).toBeCloseTo(10, 1);
		expect(points.at(-1)?.x).toBeCloseTo(210, 1);
		expect(points.at(-1)?.y).toBeCloseTo(50, 1);
		expect(points.at(-1)?.width).toBeLessThan(0.3);
		expect(widest.x).toBeGreaterThan(190);
		expect(widest.width).toBeGreaterThan(7);
		const body = points.filter((p) => p.x > 60 && p.x < 180);
		for (const p of body) expect(p.width).toBeLessThan(2.4);
	});

	it("tapers both ends of a plain line and never grows a head", () => {
		const points = profile(ink([{ id: "a", path: line(10, 50, 210, 50) }]));
		expect(points[0].width).toBeLessThan(1);
		expect(points.at(-1)?.width).toBeLessThan(1);
		expect(Math.max(...points.map((p) => p.width))).toBeLessThan(2.4);
	});

	it("turns corners in a bend instead of a point", () => {
		const path = pathFromSvg("M10 10L110 10L110 110");
		const near = profile(ink([{ id: "a", path }])).map((p) => Math.hypot(p.x - 110, p.y - 10));
		expect(Math.min(...near)).toBeGreaterThan(1);
	});

	it("breaks a dashed line into short strokes and keeps one whole arrowhead", () => {
		const [batch] = ink([{ id: "a", path: line(10, 50, 210, 50), dashed: true, arrow: "end" }])
			.items[0].batches;
		expect((batch.ribbons?.length ?? 0) / 2).toBeGreaterThan(5);
		const last = batch.coords.subarray(-200);
		const xs = last.filter((_, i) => !(i % 2));
		expect(Math.max(...xs)).toBeCloseTo(210, 0);
	});

	it("leaves filled shapes without an outline but still draws hollow ones", () => {
		const drawing = ink([
			{ id: "card", path: rect(10, 10, 80, 40, 8), fillRole: "card" },
			{ id: "ring", path: circle(200, 60, 20) },
		]);
		expect(drawing.items[0].batches.map((b) => b.role)).toEqual(["card"]);
		expect(drawing.items[1].batches.map((b) => b.role)).toEqual(["ink"]);
	});

	it("is deterministic by seed", () => {
		const items: SceneItem[] = [{ id: "a", path: line(10, 50, 210, 80), arrow: "both" }];
		expect(ink(items, 3).items).toEqual(ink(items, 3).items);
		expect(ink(items, 3).items).not.toEqual(ink(items, 4).items);
	});

	it("does not change hands that cannot draw arrows or dashes", () => {
		const path = line(10, 50, 210, 80);
		const run = (item: SceneItem) =>
			draw({ width: 0, height: 0, items: [item] }, { style: { ...styles.draft, pen: gpen } })
				.items;
		expect(run({ id: "a", path, arrow: "end", dashed: true })).toEqual(run({ id: "a", path }));
	});
});

describe("roundCorners", () => {
	it("rounds straight corners and leaves curves alone", () => {
		const diamond = polygon([
			[50, 0],
			[100, 50],
			[50, 100],
			[0, 50],
		]);
		const soft = roundCorners(diamond, 12);
		expect(soft.verbs.filter((v) => v === 2)).toHaveLength(4);
		const { points } = { points: soft.coords };
		expect(Math.max(...points)).toBeLessThanOrEqual(100);
		const round = circle(50, 50, 20);
		expect(roundCorners(round, 12).coords).toEqual(round.coords);
	});

	it("never cuts more than half a side", () => {
		const capsule = roundCorners(rect(0, 0, 100, 40), Number.POSITIVE_INFINITY);
		for (const value of capsule.coords) {
			expect(value).toBeGreaterThanOrEqual(0);
			expect(value).toBeLessThanOrEqual(100);
		}
		expect(capsule.coords.some(Number.isNaN)).toBe(false);
	});
});

const ARROW =
	'<marker id="arrow" viewBox="0 0 10 10" refX="5" refY="5" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L10 5L0 10z" style="fill:rgb(1,2,3)"/></marker>';
const EDGE =
	'<path id="edge" d="M90 50L206 50" style="fill:none;stroke:rgb(1,2,3);stroke-width:2;marker-end:url(#arrow)"/>';

function mount(content: string): SVGSVGElement {
	document.body.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200">${content}</svg>`;
	return document.body.firstElementChild as SVGSVGElement;
}

/** jsdom 没有布局：所有图形都在同一坐标系里，给一个单位矩阵即可。 */
function flatLayout() {
	const own = SVGElement.prototype as unknown as Record<string, () => unknown>;
	own.getCTM = () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
	own.getBBox = () => ({ x: 0, y: 0, width: 0, height: 0 });
}

const xs = (svg: SVGSVGElement, selector: string) =>
	(
		svg
			.querySelector(selector)
			?.getAttribute("d")
			?.match(/-?[\d.]+/g) ?? []
	)
		.map(Number)
		.filter((_, i) => !(i % 2));

afterEach(() => {
	document.body.replaceChildren();
	const own = SVGElement.prototype as unknown as Record<string, unknown>;
	delete own.getCTM;
	delete own.getBBox;
});

describe("inkSvg with the ripple style", () => {
	it("draws plain arrow markers into the stroke, out to where the marker's tip was", () => {
		const svg = mount(ARROW + EDGE);
		inkSvg(svg, { style: rippleStyle });
		const paths = svg.querySelectorAll("#edge > path");
		expect(paths).toHaveLength(1);
		// 标记尖端在端点外 (10 − 5) × 0.8 = 4
		expect(Math.max(...xs(svg, "#edge > path"))).toBeCloseTo(210, 0);
	});

	it("keeps markers that mean something else, and ones marked to be kept", () => {
		for (const marker of [
			ARROW.replace("fill:rgb(1,2,3)", "fill:none;stroke:red"),
			ARROW.replace("M0 0L10 5L0 10z", "M0 5L5 10L10 5L5 0z"),
			ARROW.replace("<marker", "<marker data-inkline-keep"),
		]) {
			const svg = mount(marker + EDGE);
			inkSvg(svg, { style: rippleStyle });
			const carrier = Array.from(svg.querySelectorAll<SVGPathElement>("#edge > path")).at(-1);
			expect(carrier?.style.getPropertyValue("marker-end")).toContain("#arrow");
		}
	});

	it("stops lines a fixed gap away from shapes, including softened corners drawn later", () => {
		flatLayout();
		const svg = mount(
			`${ARROW}${EDGE}<g><rect x="10" y="30" width="80" height="40" style="fill:white;stroke:none"/></g><polygon id="gem" points="210,50 250,10 290,50 250,90" style="fill:white;stroke:none"/>`,
		);
		inkSvg(svg, { style: rippleStyle, lineGap: 4, corner: 14, flow: true });
		const reach = xs(svg, "#edge > path");
		expect(Math.min(...reach)).toBeCloseTo(94, 0);
		// 半径 14 的圆角让菱形的左尖从 210 退到 210 + 14(√2 − 1)
		expect(Math.max(...reach)).toBeCloseTo(210 + 14 * (Math.SQRT2 - 1) - 4, 0);
		expect(svg.querySelector("#edge")?.getAttribute("data-ink-link")).toBe("1 2");
	});

	it("leaves no flow data unless asked", () => {
		const svg = mount(ARROW + EDGE);
		inkSvg(svg, { style: rippleStyle });
		expect(svg.innerHTML).not.toContain("data-ink-");
	});
});

describe("createFlow", () => {
	it("lights lines in graph order, then restores the drawing", () => {
		flatLayout();
		const box = (x: number) =>
			`<g><rect x="${x}" y="30" width="40" height="40" style="fill:white;stroke:none"/></g>`;
		const edge = (id: string, x: number) =>
			EDGE.replace('id="edge"', `id="${id}"`).replace(
				"M90 50L206 50",
				`M${x} 50L${x + 56} 50`,
			);
		const source = mount(
			ARROW + edge("second", 140) + edge("first", 40) + box(0) + box(100) + box(200),
		);
		inkSvg(source, { style: rippleStyle, lineGap: 4, flow: true });
		// 序列化后重新挂载，动画仍能从属性里恢复
		const svg = mount(source.innerHTML);
		const before = svg.innerHTML;
		const flow = createFlow(svg, { color: "rgb(9,9,9)" });
		const lit = () =>
			Array.from(svg.querySelectorAll("[aria-hidden]"), (e) => e.parentElement?.id);
		flow.seek(0.1);
		expect(lit()).toEqual(["first"]);
		flow.seek(flow.duration - 0.1);
		expect(lit()).toEqual(["second"]);
		flow.seek(flow.duration);
		expect(svg.innerHTML).toBe(before);
	});

	it("reports no duration for a drawing without arrows", () => {
		expect(createFlow(mount("<g/>")).duration).toBe(0);
	});
});
