import { expect, it } from "vitest";
import { budNeckPath, columnPath, neckPath } from "../water-path";

const box = (y: number, width: number) => ({ x: 0, y, width, height: 40 });

it("挨着的气泡之间有水颈，隔开或没有重叠时没有", () => {
	expect(neckPath(box(0, 120), box(43, 60), false)).toMatch(/^M.*Z$/);
	expect(neckPath(box(0, 120), box(63, 60), false)).toBe("");
	expect(neckPath(box(0, 120), { ...box(43, 60), x: 115 }, false)).toBe("");
});

it("水颈不超出两个气泡的左右边", () => {
	const path = neckPath(box(0, 300), box(43, 60), false);
	const numbers = path.match(/-?[\d.]+/g)?.map(Number) ?? [];
	const xs = numbers.filter((_, index) => index % 2 === 0);
	expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
	expect(Math.max(...xs)).toBeLessThanOrEqual(300);
});

const numbersOf = (path: string) => path.match(/-?[\d.]+/g)?.map(Number) ?? [];
/** 接缝在气泡上的左右两个端点。 */
const joints = (path: string) => {
	const [left, , right] = numbersOf(path);
	return { left, right };
};
const corners = [18, 18, 18, 18] as const;
const pill = (x: number) => ({ x, y: 35, width: 54, height: 31 });

it("胶囊挂在长气泡下面时，接缝比胶囊两边各宽一点", () => {
	const { left, right } = joints(budNeckPath(box(0, 200), corners, pill(60), 6));
	expect(left).toBeGreaterThan(54);
	expect(left).toBeLessThan(66);
	expect(right).toBeGreaterThan(108);
	expect(right).toBeLessThan(120);
});

it("胶囊伸出短气泡时，接缝的端点仍落在气泡上", () => {
	const { left, right } = joints(budNeckPath(box(0, 44), corners, pill(14), 6));
	expect(left).toBeGreaterThanOrEqual(0);
	expect(right).toBeLessThanOrEqual(44);
	expect(left).toBeLessThan(right);
});

it("完全在气泡外面的胶囊没有接缝", () => {
	expect(budNeckPath(box(0, 44), corners, pill(75), 6)).toBe("");
});

it("挨着的几块连成一整块，隔开的各画各的", () => {
	const row = (y: number) => ({ ...box(y, 200), radius: 20 });
	const parts = (path: string) => path.match(/M/g)?.length;
	expect(parts(columnPath([row(0), row(43), row(86)], [2, 2]))).toBe(5);
	expect(parts(columnPath([row(0), row(80)], [2, 2]))).toBe(2);
});
