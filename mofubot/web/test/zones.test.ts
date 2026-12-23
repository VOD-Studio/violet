import assert from "node:assert/strict";
import { test } from "node:test";
import { zones } from "../src/admin/zones.ts";

test("时区按时差排列，自己所在的排在最前，常用城市能搜到", () => {
	const [here, ...rest] = zones();
	assert.equal(here?.value, Intl.DateTimeFormat().resolvedOptions().timeZone);
	assert.equal(rest[0]?.group, "UTC-11:00");
	assert.equal(new Set([here, ...rest].map((z) => z?.value)).size, rest.length + 1);
	const shanghai = [here, ...rest].find((z) => z?.value === "Asia/Shanghai");
	assert.match(shanghai?.also ?? "", /上海.*\+8/);
});
