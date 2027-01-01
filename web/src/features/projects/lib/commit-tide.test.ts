import { describe, expect, it } from "vitest";
import { commitTide } from "./commit-tide";

const slots = (filled: Record<number, number> = {}) =>
	Array.from({ length: 48 }, (_, index) => filled[index] ?? 0);

/** 某一分钟的水面离图顶多远，越小水越高。 */
const levelAt = (path: string, minute: number) =>
	Number(new RegExp(`L${minute} ([\\d.]+)`).exec(path)?.[1]);

describe("commitTide", () => {
	it("提交多的钟点水面高，别的时候平着", () => {
		const path = commitTide(slots({ 20: 5, 30: 1 }), 6);
		const [busy, some, calm] = [616, 912, 200].map((minute) => levelAt(path, minute));
		expect(busy).toBeLessThan(some);
		expect(some).toBeLessThan(calm);
	});

	it("没有提交时也有一层水", () => {
		const path = commitTide(slots(), 0);
		expect(levelAt(path, 720)).toBeGreaterThan(60);
		expect(path).not.toContain("NaN");
		expect(path.endsWith("V92Z")).toBe(true);
	});
});
