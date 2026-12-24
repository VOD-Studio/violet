import assert from "node:assert/strict";
import { test } from "node:test";
import { type Step, summary } from "../src/widget/steps.ts";

const think = (ms: number, status = "ok"): Step => ({ id: `t${ms}`, kind: "think", status, ms });
const tool = (title: string, urls: string[] = [], status = "ok"): Step => ({
	id: title,
	kind: "tool",
	title,
	detail: "龟背竹",
	status,
	sources: urls.map((url) => ({ title: url, url })),
});

test("收起时说明正在做什么，结束后概括做过什么", () => {
	assert.equal(summary([think(0, "running")], true), "正在想");
	assert.equal(summary([think(900), tool("联网检索", [], "running")], true), "联网检索：龟背竹");
	const steps = [
		think(3200),
		tool("联网检索", ["https://a.example/1", "https://b.example"]),
		think(4900),
		tool("读取网页", ["https://b.example"]),
	];
	assert.equal(summary(steps, false), "想了 8 秒 · 看了 2 个来源");
	assert.equal(summary([tool("画图"), tool("唱歌"), tool("查余额")], false), "画图、唱歌等 3 项");
	assert.equal(summary([tool("读取网页", ["javascript:alert(1)"])], false), "读取网页", "不能打开的网址不算来源");
	assert.equal(summary([think(300)], false), "想了一下");
	assert.equal(summary([tool("联网检索", [], "running")], false), "联网检索", "中途停下时不再显示正在进行");
});
