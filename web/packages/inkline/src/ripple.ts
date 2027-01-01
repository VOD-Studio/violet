import type { Style } from "./core/types.ts";
import { solidFill } from "./fill/patterns.ts";
import { createRippleHand } from "./hand/ripple.ts";
import { createRibbonPen } from "./pen/ribbon-pen.ts";

/** 水纹笔：圆笔尖，粗细完全跟着压力走，不设上限，箭头因此能从线身里长出来。 */
export const ripplePen = /* @__PURE__ */ createRibbonPen({
	id: "ripple",
	weight: 1,
	minScale: 0,
	maxScale: 1,
});

/**
 * 水纹：填了色的图形不描边，连线像平静的水，箭头与线是同一笔。适合流程图一类以连线为主的图。
 *
 * @remarks 不放进 `styles`，原因同 {@link import("./line-wash.ts").lineWashStyle}：对象属性无法单独摇树。
 *
 * @example
 * ```ts
 * draw(
 * 	{
 * 		width: 220,
 * 		height: 60,
 * 		items: [
 * 			{ id: "a", path: rect(10, 12, 70, 36, 18), fillRole: "card" },
 * 			{ id: "b", path: rect(140, 12, 70, 36, 18), fillRole: "card" },
 * 			{ id: "ab", path: line(83, 30, 137, 30), arrow: "end" },
 * 		],
 * 	},
 * 	{ style: rippleStyle, width: 2 },
 * );
 * ```
 */
export const rippleStyle: Style = {
	hand: /* @__PURE__ */ createRippleHand(),
	pen: ripplePen,
	fill: solidFill,
	outline: "unfilled",
};
