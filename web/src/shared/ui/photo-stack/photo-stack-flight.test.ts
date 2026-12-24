import { describe, expect, it } from "vitest";
import { toInner, toPose } from "./photo-stack-flight";

describe("photo-stack-flight", () => {
	const box = { left: 12, top: 30, width: 200, height: 260 };

	it("静止的卡片就是它的占位", () => {
		expect(toPose(box, { x: 0, y: 0, rotate: 0, scale: 1 })).toEqual({
			x: 112,
			y: 160,
			width: 200,
			height: 260,
			rotate: 0,
		});
	});

	it("在任意槽位里都能摆回指定的位置", () => {
		const slot = { x: -21, y: 8, rotate: 3.4, scale: 0.896 };
		const pose = { x: 40, y: 300, width: 80, height: 80, rotate: -5 };
		const back = toPose(box, slot, toInner(box, slot, pose));
		for (const key of ["x", "y", "width", "height", "rotate"] as const) {
			expect(back[key]).toBeCloseTo(pose[key]);
		}
	});
});
