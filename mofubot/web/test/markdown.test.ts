import assert from "node:assert/strict";
import { test } from "node:test";
import { type Block, type Inline, parse } from "../src/shared/markdown.ts";

/** 把语法树还原成易读的标记，便于断言 */
const inline = (nodes: Inline[]): string =>
	nodes
		.map((n) => {
			if (n.type === "text") return n.text;
			if (n.type === "break") return "⏎";
			if (n.type === "code") return `<code>${n.text}</code>`;
			if (n.type === "link") return `<a ${n.href}>${inline(n.children)}</a>`;
			return `<${n.type}>${inline(n.children)}</${n.type}>`;
		})
		.join("");
const show = (nodes: Block[]): string =>
	nodes
		.map((n) => {
			if (n.type === "paragraph") return inline(n.children);
			if (n.type === "heading") return `<h${n.level}>${inline(n.children)}`;
			if (n.type === "code") return `<pre ${n.language}>${n.text}</pre>`;
			if (n.type === "quote") return `<q>${show(n.children)}</q>`;
			if (n.type === "list") return `<${n.ordered ? `ol ${n.start}` : "ul"}>${n.items.map((i) => `[${show(i)}]`).join("")}`;
			if (n.type === "table") return `<table>${[n.head, ...n.rows].map((r) => r.map(inline).join("|")).join("/")}`;
			return "<hr>";
		})
		.join("¶");

const cases: [string, string, string][] = [
	["行内标记", "**重点** 和 `a*b*c`，~~旧~~", "<strong>重点</strong> 和 <code>a*b*c</code>，<del>旧</del>"],
	["链接", "看[这篇](https://e.com/a)。", "看<a https://e.com/a>这篇</a>。"],
	["裸链接不吞中文标点", "在 https://e.com/a，还有", "在 <a https://e.com/a>https://e.com/a</a>，还有"],
	["危险链接只留文字", "[点我](javascript:alert`1`) [外部](//evil.com)", "点我 外部"],
	["标签当作文字", "<img src=x onerror=alert(1)>", "<img src=x onerror=alert(1)>"],
	["嵌套列表", "1. 一\n2. 二\n   - 甲\n   - 乙\n\n结束", "<ol 1>[一][二¶<ul>[甲][乙]]¶结束"],
	["松散列表", "- 一\n\n- 二", "<ul>[一][二]"],
	["未结束的代码块", "说明\n```go\nx := 1", "说明¶<pre go>x := 1</pre>"],
	["表格", "| a | b |\n|---|---|\n| 1 | **2** |", "<table>a|b/1|<strong>2</strong>"],
	["引用与标题", "## 标题\n> 引用\n> 两行", "<h2>标题¶<q>引用⏎两行</q>"],
	["乘号不是强调", "2 * 3 * 4", "2 * 3 * 4"],
];
for (const [name, source, want] of cases) test(name, () => assert.equal(show(parse(source)), want));

test("长文本不会卡住", () => {
	const start = performance.now();
	parse(`${"[".repeat(5000)}${"**".repeat(5000)}${"`".repeat(5000)}`);
	assert.ok(performance.now() - start < 2000);
});
