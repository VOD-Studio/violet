import { describe, expect, it } from "vitest";
import { type Inlet, shorePath } from "../shore-line";

const SIZE = { width: 640, height: 720, left: 120 };
const inlet = (fields: Partial<Inlet> = {}): Inlet => ({
	y: 360,
	half: 40,
	depth: 0,
	slosh: 0,
	...fields,
});

/** 路径里每一段曲线的落点。 */
const ends = (path: string) =>
	[...path.matchAll(/([\d.-]+) ([\d.-]+)(?=[A-Z]|$)/g)].map(([, x, y]) => [Number(x), Number(y)]);
/** 水线在这一行的横坐标，取最靠左的一点。 */
const lineAt = (path: string, y: number) =>
	Math.min(
		...ends(path)
			.filter(([x, at]) => x > 0 && Math.abs(at - y) < 12)
			.map(([x]) => x),
	);

describe("shorePath", () => {
	it("没有水漫进来时与平静的岸一样", () => {
		expect(shorePath(SIZE, [inlet()])).toBe(shorePath(SIZE, []));
	});

	it("水漫进这一行，别的行还在原处", () => {
		const calm = shorePath(SIZE, []);
		const flooded = shorePath(SIZE, [inlet({ depth: 1 })]);
		expect(lineAt(flooded, 360)).toBeLessThan(120);
		expect(Math.abs(lineAt(flooded, 200) - lineAt(calm, 200))).toBeLessThan(12);
		expect(Math.abs(lineAt(flooded, 560) - lineAt(calm, 560))).toBeLessThan(12);
	});

	it("退过了头时岸往外鼓，但不会鼓出一截", () => {
		const calm = lineAt(shorePath(SIZE, []), 360);
		const bulged = lineAt(shorePath(SIZE, [inlet({ depth: -0.2 })]), 360);
		expect(bulged).toBeGreaterThan(calm);
		expect(bulged).toBeLessThanOrEqual(calm + 26);
	});

	it.each([
		["刚开始", [inlet({ depth: 0.001 })]],
		["相邻两行都有水", [inlet({ depth: 1 }), inlet({ y: 440, depth: 0.6 })]],
		["在最上面一行", [inlet({ y: 80, depth: 1 })]],
		["水边还在晃", [inlet({ slosh: 1 })]],
	])("%s时路径闭合且没有坏数", (_, inlets) => {
		const path = shorePath(SIZE, inlets);
		expect(path).not.toMatch(/NaN|Infinity|undefined/);
		expect(path).toMatch(/^M.+Z$/);
	});
});
