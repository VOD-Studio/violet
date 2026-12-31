import { describe, expect, it } from "vitest";
import { type Film, filmPath, glintPath } from "../film-path";

const film = (depth: number, fields: Partial<Film> = {}): Film => ({
	width: 1440,
	height: 60,
	narrow: false,
	bulge: { x: 900, width: 320, depth },
	full: 300,
	...fields,
});
/** 下沿各点的高度。 */
const hem = (path: string) => [...path.matchAll(/L-?[\d.]+ ([\d.]+)/g)].map(([, y]) => Number(y));

describe("filmPath", () => {
	it("没有鼓出来时只有一条薄水，左右都盖到视口外", () => {
		const path = filmPath(film(0));
		expect(path.startsWith("M-20 -90H1460")).toBe(true);
		expect(filmPath(film(-8))).toBe(path);
		for (const y of hem(path)) expect(Math.abs(y - 60)).toBeLessThan(4);
	});

	it("鼓满后底边正好在垂下的高度，途中往下弯一点", () => {
		const bow = (depth: number) => {
			const [, y] = /Q[\d.]+ ([\d.]+) [\d.]+ [\d.]+C/.exec(filmPath(film(depth))) ?? [];
			return Number(y) - 60 - depth;
		};
		expect(bow(300)).toBeCloseTo(0, 0);
		expect(bow(150)).toBeGreaterThan(15);
	});

	it.each([0.6, 4, 40, 300, 320])("垂下 %s 像素时路径闭合且没有坏数", (depth) => {
		for (const narrow of [false, true]) {
			const path = filmPath(film(depth, { narrow }));
			expect(path).not.toMatch(/NaN|Infinity|undefined/);
			expect(path).toMatch(/^M.+Z$/);
		}
	});
});

it("glintPath 同一宽度画出来的粼光总是一样", () => {
	expect(glintPath(1440, 60)).toBe(glintPath(1440, 60));
	expect(glintPath(1440, 60)).not.toMatch(/NaN/);
});
