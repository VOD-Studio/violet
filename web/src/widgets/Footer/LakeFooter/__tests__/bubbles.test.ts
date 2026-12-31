import { afterEach, describe, expect, it, vi } from "vitest";
import { type Bubbles, createBubbles, type Pond } from "../bubbles";

const POND: Pond = { width: 1200, surface: 200, bottom: 700, narrow: false };
const IDS = Array.from({ length: 12 }, (_, index) => `post-${index}`);

describe("createBubbles", () => {
	let pond: Bubbles | undefined;
	afterEach(() => pond?.dispose());

	it("气泡始终在水面和湖底之间，左右不出界", () => {
		pond = createBubbles(IDS, () => {});
		for (let frame = 0; frame < 600; frame++) {
			pond.move(0.1, POND);
			for (const bubble of pond.bubbles) {
				if (bubble.radius <= 0) continue;
				expect(bubble.y).toBeGreaterThan(POND.surface);
				expect(bubble.y).toBeLessThanOrEqual(POND.bottom);
				expect(bubble.x).toBeGreaterThan(0);
				expect(bubble.x).toBeLessThan(POND.width);
			}
		}
	});

	it("升到水面就破，再从湖底冒出来", () => {
		const popped = vi.fn();
		pond = createBubbles(["one"], popped);
		for (let frame = 0; frame < 1200; frame++) pond.move(0.1, POND);
		expect(popped).toHaveBeenCalled();
		expect(popped.mock.calls[0][0]).toBeGreaterThan(0);
	});

	it("指得到最近的一个，够不着时没有", () => {
		pond = createBubbles(IDS, () => {});
		pond.move(0.1, POND);
		const target = pond.bubbles.find(({ radius, y }) => radius > 10 && y > POND.surface + 30);
		if (!target) throw new Error("池子里应有看得见的气泡");
		expect(pond.at(target.x, target.y, POND.surface)).toBe(target);
		expect(pond.at(-500, target.y, POND.surface)).toBeNull();
	});

	it("页脚还没有高度时不动，也不出坏数", () => {
		pond = createBubbles(IDS, () => {});
		pond.move(0.1, { ...POND, surface: 0, bottom: 0 });
		expect(pond.bubbles.every(({ x, y }) => x === 0 && y === 0)).toBe(true);
	});
});
