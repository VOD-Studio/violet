export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Point = [number, number];
/** 每个图形抹圆多少，由 inkSvg 落笔时使用。 */
export type Corners = Map<Element, number>;

const NS = "http://www.w3.org/2000/svg";
/** 抹成胶囊；实际半径由边长封顶。 */
export const CAPSULE = 999;

export const center = (b: Box): Point => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
export const hits = (a: Box, b: Box, pad = 0) =>
	a.x0 - pad < b.x1 && a.x1 + pad > b.x0 && a.y0 - pad < b.y1 && a.y1 + pad > b.y0;

/** 图形相对整张 SVG 的包围盒。 */
export function boxIn(svg: SVGSVGElement, element: SVGGraphicsElement): Box {
	const b = element.getBBox();
	// 最外层 svg 的 getCTM 各浏览器不一致，屏幕矩阵一致
	const root = svg.getScreenCTM();
	const own = element.getScreenCTM();
	if (!root || !own) return { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height };
	const m = root.inverse().multiply(own);
	const xs = [b.x, b.x + b.width].map((x) => m.a * x + m.e);
	const ys = [b.y, b.y + b.height].map((y) => m.d * y + m.f);
	return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

export function make(
	svg: SVGSVGElement,
	name: string,
	attributes: Record<string, string | number>,
): SVGElement {
	const element = svg.ownerDocument.createElementNS(NS, name);
	for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
	return element;
}

/** 元素自身的位移；Mermaid 在这里只用 translate。 */
export function offset(element: Element): Point {
	const at = /translate\(\s*(-?[\d.e-]+)(?:[,\s]+(-?[\d.e-]+))?/.exec(
		element.getAttribute("transform") ?? "",
	);
	return [Number(at?.[1] ?? 0), Number(at?.[2] ?? 0)];
}

export function cssColor(svg: SVGSVGElement, value: string): string {
	const probe = svg.ownerDocument.createElement("i");
	probe.style.color = value;
	return probe.style.color || value;
}
