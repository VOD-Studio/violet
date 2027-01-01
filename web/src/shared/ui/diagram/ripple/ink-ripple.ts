/**
 * 把 Mermaid 排好版的 SVG 整理成湖面风格，再交给 inkline 的水纹笔。
 * 只动样子和连线旁文字的位置，不动节点位置；作者在图里自己写的颜色保留。
 */
import { createRippleHand, rippleStyle } from "@violetjs/inkline";
import { inkSvg } from "@violetjs/inkline/dom";
import type { DiagramPalette } from "../lake-theme";
import { tidyGroups, tidyNodes } from "./flowchart";
import type { Corners } from "./geometry";
import { tidyLabels } from "./labels";
import { tidyMind } from "./mindmap";
import { tidyPie } from "./pie";
import { tidyRest } from "./rest";
import { tidySequence } from "./sequence";

// 甘特图和饼图看的是长短和比例，只换颜色和圆角，线保持笔直
const STEADY = { ...rippleStyle, hand: createRippleHand({ sway: 0, swell: 0 }, "steady") };

// 网格和隔断比连线细
const HAIR = ".grid line, .grid path, .lake-wake, .lake-rim, .divider path";

/**
 * 在已挂到页面上的 Mermaid SVG 上原地换成水纹画法。
 *
 * @param steady - 线不荡开，用于甘特图和饼图。
 */
export function inkRipple(svg: SVGSVGElement, c: DiagramPalette, steady = false): void {
	const corners: Corners = new Map();
	tidyGroups(svg, corners);
	tidyNodes(svg, c, corners);
	tidyLabels(svg);
	tidySequence(svg, c, corners);
	tidyRest(svg, c, corners);
	tidyPie(svg, c);
	tidyMind(svg, c, corners);
	inkSvg(svg, {
		style: steady ? STEADY : rippleStyle,
		minWidth: (shape) => (shape.matches(HAIR) ? 1.1 : shape.matches(".actor-line") ? 1.5 : 2.2),
		precision: 0.05,
		// 导图的枝条是长在一起的，不留间隙
		lineGap: svg.querySelector(".mindmap-node") ? undefined : 4,
		flow: true,
		corner: (shape) => corners.get(shape),
	});
}
