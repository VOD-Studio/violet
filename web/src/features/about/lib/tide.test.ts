import { describe, expect, it } from "vitest";
import { TIDE_SIZE, tidePath, tidePoints, undertowPath } from "./tide";

describe("水位图", () => {
	it("提交最多的一周最高，没有提交的停在平时的水位", () => {
		const [none, half, most] = tidePoints([0, 5, 10], 10);
		expect(most.y).toBeLessThan(half.y);
		expect(half.y).toBeLessThan(none.y);
		expect([none.x, half.x, most.x]).toEqual([0, TIDE_SIZE / 2, TIDE_SIZE]);
	});

	it("一直没有提交时水面是平的", () => {
		const points = tidePoints([0, 0, 0], 0);
		expect(new Set(points.map(({ y }) => y)).size).toBe(1);
	});

	it("只有一周时画在中间，两边仍铺满水", () => {
		const points = tidePoints([3], 3);
		expect(points[0].x).toBe(TIDE_SIZE / 2);
		expect(tidePath(points)).toMatch(/^M-4000 .*H5000V1100Z$/);
	});

	it("没有任何一周时不画", () => {
		expect(tidePath([])).toBe("");
		expect(undertowPath([])).toBe("");
	});
});
