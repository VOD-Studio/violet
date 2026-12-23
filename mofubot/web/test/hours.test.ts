import assert from "node:assert/strict";
import { test } from "node:test";
import { hoursFrom, levelOf, periodsFrom } from "../src/admin/hours.ts";

test("跨过零点的时段展开成小时", () => {
	const hours = hoursFrom([{ from: "23:00", to: "02:00", factor: 0 }]);
	assert.deepEqual(
		hours.flatMap((v, i) => (v === 0 ? [i] : [])),
		[0, 1, 23],
	);
});

test("合并后的时段还原成同样的小时", () => {
	for (const hours of [
		Array.from({ length: 24 }, () => 1),
		Array.from({ length: 24 }, () => 2),
		Array.from({ length: 24 }, (_, i) => (i % 2 ? 0 : 1.5)),
		Array.from({ length: 24 }, (_, i) => (i < 7 || i > 22 ? 0 : i > 18 ? 2 : 1)),
	]) {
		const periods = periodsFrom(hours);
		assert.ok(periods.length <= 24);
		assert.ok(periods.every((p) => p.from !== p.to));
		assert.deepEqual(hoursFrom(periods), hours);
	}
});

test("倍数归到最近的一档", () => {
	assert.deepEqual([0, 0.4, 1, 1.4, 5].map(levelOf), [0, 1, 2, 2, 3]);
});
