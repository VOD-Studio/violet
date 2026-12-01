import { describe, expect, it } from "vitest";
import { computeDelta, formatOverviewDelta, sumOverviewDays } from "../metrics";

describe("computeDelta", () => {
	it("正增长给 up + 百分比", () => {
		expect(computeDelta(120, 100)).toEqual({ direction: "up", percent: 20 });
	});

	it("下降给 down + 百分比", () => {
		expect(computeDelta(80, 100)).toEqual({ direction: "down", percent: 20 });
	});

	it("持平给 flat 0", () => {
		expect(computeDelta(100, 100)).toEqual({ direction: "flat", percent: 0 });
	});

	it("基数为 0 返回 null（首日无对比）", () => {
		expect(computeDelta(5, 0)).toBeNull();
	});

	it("两期均为 0 返回 null", () => {
		expect(computeDelta(0, 0)).toBeNull();
	});

	it("负基数返回 null（脏数据防御）", () => {
		expect(computeDelta(5, -1)).toBeNull();
	});

	it("百分比保留一位小数", () => {
		expect(computeDelta(113, 100)?.percent).toBe(13);
		expect(computeDelta(111, 100)?.percent).toBe(11);
	});
});

it("上一周期为零时不制造无穷增长；下降保留方向", () => {
	expect(formatOverviewDelta(8, 0)).toBe("无对比");
	expect(formatOverviewDelta(7, 8)).toBe("−12.5%");
});

it("没有授权的日数据不归零或混入部分总数", () => {
	const days = [
		{ date: "2026-01-01", views: 0, comments: 2, published: 0, titles: [] },
		{ date: "2026-01-02", views: 5, published: 0, titles: [] },
	];
	expect(sumOverviewDays(days, "comments")).toBeUndefined();
	expect(sumOverviewDays(days, "views")).toBe(5);
});
