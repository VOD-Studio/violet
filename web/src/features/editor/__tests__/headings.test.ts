import { describe, expect, it } from "vitest";
import { extractMarkdownHeadings } from "../hooks/useEditorHeadings";

describe("extractMarkdownHeadings", () => {
	it("按顺序提取 1-4 级标题并忽略围栏代码块中的井号注释", () => {
		const md = [
			"# 标题一",
			"正文段落",
			"## 为什么选 SSE",
			"```rust",
			"# 这不是标题",
			"## 同样不是标题",
			"```",
			"### 心跳与超时 ###",
			"##### 五级标题忽略",
			"#### 四级标题",
		].join("\n");

		const headings = extractMarkdownHeadings(md);
		expect(headings.map(({ level, text, position }) => ({ level, text, position }))).toEqual([
			{ level: 1, text: "标题一", position: 0 },
			{ level: 2, text: "为什么选 SSE", position: 2 },
			{ level: 3, text: "心跳与超时", position: 7 },
			{ level: 4, text: "四级标题", position: 9 },
		]);
	});
});
