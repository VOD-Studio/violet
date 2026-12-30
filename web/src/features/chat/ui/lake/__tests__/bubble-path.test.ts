import { expect, it } from "vitest";
import { neckPath } from "../bubble-path";

const box = (y: number, width: number) => ({ x: 0, y, width, height: 40 });

it("挨着的气泡之间有水颈，隔开或没有重叠时没有", () => {
	expect(neckPath(box(0, 120), box(43, 60), false)).toMatch(/^M.*Z$/);
	expect(neckPath(box(0, 120), box(47, 60), false)).toBe("");
	expect(neckPath(box(0, 120), { ...box(43, 60), x: 115 }, false)).toBe("");
});

it("水颈不超出两个气泡的左右边", () => {
	const path = neckPath(box(0, 300), box(43, 60), false);
	const numbers = path.match(/-?[\d.]+/g)?.map(Number) ?? [];
	const xs = numbers.filter((_, index) => index % 2 === 0);
	expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
	expect(Math.max(...xs)).toBeLessThanOrEqual(300);
});
