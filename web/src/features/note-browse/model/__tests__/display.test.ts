import { describe, expect, it } from "vitest";
import { journalClock, journalEntryDay, splitCommitTitle } from "../display";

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
