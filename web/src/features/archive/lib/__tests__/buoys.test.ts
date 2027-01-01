import { expect, it } from "vitest";
import { layoutBuoys } from "../buoys";

it("同一年的水珠挨着并连上，换年隔开，篇数多的更大", () => {
	const { buoys, height } = layoutBuoys([
		{ year: 2026, month: 8, count: 9 },
		{ year: 2026, month: 7, count: 1 },
		{ year: 2025, month: 12, count: 1 },
	]);
	const gap = (index: number) =>
		buoys[index + 1].y - buoys[index + 1].radius - (buoys[index].y + buoys[index].radius);
	expect(buoys.map(({ linked }) => linked)).toEqual([true, false, false]);
	expect(buoys[0].radius).toBeGreaterThan(buoys[1].radius);
	expect(gap(0)).toBeCloseTo(7);
	expect(gap(1)).toBeCloseTo(34);
	expect(height).toBeGreaterThan(buoys[2].y + buoys[2].radius);
});

it("没有文章时什么都不画", () => {
	expect(layoutBuoys([])).toEqual({ buoys: [], height: 0 });
});
