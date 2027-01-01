import type { DiagramPalette } from "../lake-theme";
import { type Box, CAPSULE, type Corners, make } from "./geometry";

/** 时序图：循环框的四条虚线换成一块浅底，异步消息的燕尾箭头保留。 */
export function tidySequence(svg: SVGSVGElement, c: DiagramPalette, corners: Corners): void {
	for (const rect of svg.querySelectorAll("rect.actor")) corners.set(rect, CAPSULE);
	for (const rect of svg.querySelectorAll("rect.note")) corners.set(rect, 12);
	for (const rect of svg.querySelectorAll("[class^='activation']")) corners.set(rect, CAPSULE);
	svg.querySelector("marker[id$='filled-head']")?.setAttribute("data-inkline-keep", "");
	for (const head of svg.querySelectorAll<SVGElement>("marker[id$='filled-head'] path"))
		head.style.setProperty("fill", c.line);
	for (const cross of svg.querySelectorAll<SVGElement>("marker[id$='crosshead'] path")) {
		cross.style.setProperty("stroke", c.kinds[4][0]);
		cross.setAttribute("stroke-width", "1.6");
		cross.setAttribute("stroke-linecap", "round");
	}
	const frames = new Map<Element, Box & { lines: Element[] }>();
	for (const line of svg.querySelectorAll<SVGLineElement>("line.loopLine")) {
		const parent = line.parentElement as Element;
		const n = ["x1", "y1", "x2", "y2"].map((name) => Number(line.getAttribute(name)));
		const f = frames.get(parent) ?? { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9, lines: [] };
		f.x0 = Math.min(f.x0, n[0], n[2]);
		f.x1 = Math.max(f.x1, n[0], n[2]);
		f.y0 = Math.min(f.y0, n[1], n[3]);
		f.y1 = Math.max(f.y1, n[1], n[3]);
		f.lines.push(line);
		frames.set(parent, f);
	}
	const back = svg.querySelector("g");
	for (const [parent, f] of frames) {
		const rect = make(svg, "rect", {
			class: "lake-loop",
			x: f.x0,
			y: f.y0,
			width: f.x1 - f.x0,
			height: f.y1 - f.y0,
			style: `fill:${c.group}`,
		});
		corners.set(rect, 18);
		back?.before(rect);
		// 框的四边去掉；alt / par 的分隔线留着
		for (const line of f.lines) {
			const y = Number(line.getAttribute("y1"));
			const flat = y === Number(line.getAttribute("y2"));
			if (!flat || Math.abs(y - f.y0) < 1 || Math.abs(y - f.y1) < 1) line.remove();
		}
		const tab = parent.querySelector<SVGElement>(".labelBox");
		const word = parent.querySelector<SVGTextElement>(".labelText");
		if (tab && word) {
			const b = word.getBBox();
			const pill = make(svg, "rect", {
				x: f.x0 + 8,
				y: f.y0 + 8,
				width: b.width + 20,
				height: 24,
				style: `fill:${c.ask}`,
			});
			corners.set(pill, CAPSULE);
			tab.replaceWith(pill);
			word.setAttribute("x", String(f.x0 + 18 + b.width / 2));
			word.setAttribute("y", String(f.y0 + 20));
			word.setAttribute("text-anchor", "middle");
			word.setAttribute("dominant-baseline", "central");
			word.style.setProperty("text-anchor", "middle");
		}
	}
}
