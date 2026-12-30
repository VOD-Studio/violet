import { expect, it } from "vitest";
import { shorePath } from "../shore-path";

it("没有选中行时右边是一条直边", () => {
	expect(shorePath(348, 800, 30, null)).toBe("M0 0H318Q348 0 348 30V770Q348 800 318 800H0Z");
});

it("选中行处湖面伸进来，刚开始时还是直边", () => {
	const plain = shorePath(348, 800, 30, null);
	expect(shorePath(348, 800, 30, { top: 200, bottom: 270, open: 0 })).toBe(plain);
	expect(shorePath(348, 800, 30, { top: 200, bottom: 270, open: 1 })).toContain("Q10 200 10 224");
});

it("选中行滚出视口时凹口消失", () => {
	expect(shorePath(348, 800, 30, { top: 200, bottom: 190, open: 1 })).toBe(
		shorePath(348, 800, 30, null),
	);
});
