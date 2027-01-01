import { expect, it } from "vitest";
import type { PublicActivity } from "../model/public-profile";
import { dayLabel, groupByDay } from "./activity-days";

const at = (id: string, created_at: string) => ({ id, created_at }) as PublicActivity;

it("按站点时区分天，跨 UTC 零点的收在同一天", () => {
	const days = groupByDay([
		at("a", "2026-12-31T20:00:00Z"),
		at("b", "2026-12-31T16:30:00Z"),
		at("c", "2026-12-31T15:30:00Z"),
	]);
	expect(days.map(({ day, items }) => [day, items.map((item) => item.id)])).toEqual([
		["2027-01-01", ["a", "b"]],
		["2026-12-31", ["c"]],
	]);
});

it("近两天说今天昨天，往年带年份", () => {
	const now = new Date("2027-01-01T02:00:00Z");
	expect(dayLabel("2027-01-01", now)).toBe("今天");
	expect(dayLabel("2026-12-31", now)).toBe("昨天");
	expect(dayLabel("2026-12-23", now)).toBe("2026 年 12 月 23 日");
	expect(dayLabel("2026-12-03", new Date("2026-12-23T02:00:00Z"))).toBe("12 月 3 日");
});
