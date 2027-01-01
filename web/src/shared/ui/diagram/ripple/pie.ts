import type { DiagramPalette } from "../lake-theme";
import { cssColor, make } from "./geometry";

/** 饼图：扇形之间用几道底色的水隔开，不描边。 */
export function tidyPie(svg: SVGSVGElement, c: DiagramPalette): void {
	const slices = Array.from(svg.querySelectorAll<SVGPathElement>("path.pieCircle"));
	if (slices.length > 1) {
		for (const slice of slices) {
			const n =
				(slice.getAttribute("d") ?? "").match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? [];
			slices[slices.length - 1].after(
				make(svg, "path", {
					d: `M${n[0] * 1.02},${n[1] * 1.02}L0,0`,
					class: "lake-split",
					style: `fill:none;stroke:${c.panel};stroke-width:3.4`,
				}),
			);
		}
	}
	const view = svg.ownerDocument.defaultView as Window;
	const texts = svg.querySelectorAll<SVGElement>("text.slice");
	slices.forEach((slice, i) => {
		const fill = cssColor(svg, view.getComputedStyle(slice).getPropertyValue("fill"));
		const kind = c.kinds.find(([color]) => cssColor(svg, color) === fill);
		if (kind) texts[i]?.style.setProperty("fill", kind[1], "important");
	});
}
