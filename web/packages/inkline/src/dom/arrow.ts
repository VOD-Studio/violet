import { flatten } from "../core/flatten.ts";
import { pathFromSvg } from "../core/path.ts";

/** 带有该属性的 marker 保留原样，不画进笔画；用于同一张图里箭头样式本身有含义的场合。 */
const KEEP = "data-inkline-keep";

function numbers(value: string | null): number[] {
	return (value?.match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
}

/**
 * 判断一个 marker 是不是普通的实心箭头，是则返回箭头尖超出路径端点的距离（SVG 单位）。
 *
 * @returns 空心三角、菱形、圆点、叉、鸦脚等有特定含义的标记返回 undefined，继续由 marker 承担
 */
export function arrowTip(
	svg: SVGSVGElement,
	reference: string,
	atStart: boolean,
	strokeWidth: number,
	view: Window,
): number | undefined {
	const id = /#([^"')]+)/.exec(reference)?.[1];
	const marker = id ? svg.querySelector(`[id="${id}"]`) : null;
	if (marker?.localName !== "marker" || marker.hasAttribute(KEEP)) return undefined;
	if (marker.children.length !== 1) return undefined;
	const shape = marker.children[0];
	const style = view.getComputedStyle(shape);
	const fill = style.getPropertyValue("fill");
	if (fill === "none" || fill === "transparent" || /,\s*0\s*\)$/.test(fill)) return undefined;
	let points: number[];
	if (shape.localName === "polygon") points = numbers(shape.getAttribute("points"));
	else if (shape.localName === "path" && /z\s*$/i.test(shape.getAttribute("d") ?? "")) {
		const contours = flatten(pathFromSvg(shape.getAttribute("d") ?? ""), 0.25).contours;
		if (contours.length !== 1) return undefined;
		points = Array.from(contours[0].points);
	} else return undefined;
	const n = points.length / 2;
	if (n !== 3 && n !== 4) return undefined;
	// 四个顶点的只认凹进去的燕尾箭头；凸四边形是菱形
	if (n === 4) {
		let signs = 0;
		for (let i = 0; i < n; i++) {
			const [a, b, c] = [i, (i + 1) % n, (i + 2) % n].map((k) => [
				points[k * 2],
				points[k * 2 + 1],
			]);
			signs += Math.sign((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]));
		}
		if (Math.abs(signs) === 4) return undefined;
	}
	const xs = points.filter((_, i) => !(i % 2));
	const reversed = marker.getAttribute("orient") === "auto-start-reverse";
	const forward = !atStart || reversed;
	const tip = forward ? Math.max(...xs) : Math.min(...xs);
	// 尖端只能有一个顶点，否则是朝里的箭头或平头
	if (xs.filter((x) => Math.abs(x - tip) < 1e-6).length !== 1) return undefined;
	const box = numbers(marker.getAttribute("viewBox"));
	const width = Number.parseFloat(marker.getAttribute("markerWidth") ?? "3");
	const height = Number.parseFloat(marker.getAttribute("markerHeight") ?? "3");
	const scale = box.length === 4 ? Math.min(width / box[2], height / box[3]) : 1;
	const unit = marker.getAttribute("markerUnits") === "userSpaceOnUse" ? 1 : strokeWidth;
	const reference0 = Number.parseFloat(marker.getAttribute("refX") ?? "0");
	return (forward ? tip - reference0 : reference0 - tip) * scale * unit;
}
