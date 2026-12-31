import { describe, expect, it } from "vitest";
import {
	extractNoteHeadings,
	isLongQuickNote,
	journalClock,
	journalEntryDay,
	splitCommitTitle,
} from "../display";

describe("splitCommitTitle", () => {
	it("拆出 Conventional Commits 类型，忽略作用域与破坏性标记", () => {
		expect(splitCommitTitle("feat(chat): 纯表情放大")).toEqual({
			kind: "feat",
			subject: "纯表情放大",
		});
		expect(splitCommitTitle("Fix!: drop v1")).toEqual({ kind: "fix", subject: "drop v1" });
	});

	it("不符合约定的标题整行保留", () => {
		expect(splitCommitTitle("Merge pull request #1")).toEqual({
			kind: "",
			subject: "Merge pull request #1",
		});
	});
});

describe("journal 时间口径", () => {
	it("时钟与手记日期都按上海时区", () => {
		expect(journalClock("2026-09-01T16:24:00Z")).toBe("00:24");
		expect(journalClock("not-a-date")).toBe("");
		expect(
			journalEntryDay({
				kind: "note",
				note: {
					id: "n",
					title: "",
					content_html: "",
					tags: [],
					published_at: "2026-09-01T17:00:00Z",
					type: "idea",
					project: null,
					pitfall: null,
				},
			}),
		).toBe("2026-09-02");
	});
});

describe("extractNoteHeadings", () => {
	it("提取 H2/H3 标题并按重复文本生成唯一锚点", () => {
		const html = "<h1>跳过</h1><h2>背景</h2><p>正文</p><h3>细节</h3><h2>背景</h2><h4>跳过</h4>";
		expect(extractNoteHeadings(html)).toEqual([
			{ id: "背景", text: "背景", level: 2 },
			{ id: "细节", text: "细节", level: 3 },
			{ id: "背景-1", text: "背景", level: 2 },
		]);
	});
});

describe("isLongQuickNote", () => {
	it("按正文长度和块级元素数量判断是否需要折叠", () => {
		expect(isLongQuickNote({ content_html: "<p>短随记</p>" })).toBe(false);
		expect(isLongQuickNote({ content_html: `<p>${"字".repeat(300)}</p>` })).toBe(true);
		expect(isLongQuickNote({ content_html: "<p>1</p><p>2</p><p>3</p>" })).toBe(false);
		expect(
			isLongQuickNote({
				content_html: "<p>1</p><p>2</p><p>3</p><p>4</p><p>5</p><p>6</p>",
			}),
		).toBe(true);
	});
});
