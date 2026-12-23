import assert from "node:assert/strict";
import { test } from "node:test";
import { parseLogs } from "../src/admin/logs.ts";

test("拆开日志的级别，跨行内容跟着前一条", () => {
	assert.deepEqual(
		parseLogs([
			"2026/12/23 08:00:00 INFO 已启动 addr=:8787",
			"2026/12/23 08:00:01 ERROR 失败",
			"第二行",
			"2026/12/23 08:00:02 旧格式",
		]),
		[
			{ time: "08:00:02", level: "info", text: "旧格式" },
			{ time: "08:00:01", level: "error", text: "失败\n第二行" },
			{ time: "08:00:00", level: "info", text: "已启动 addr=:8787" },
		],
	);
});
