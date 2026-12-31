import { describe, expect, it } from "vitest";
import { parseNotesSearch, resolveLegacyJournalTarget } from "../navigation";

describe("resolveLegacyJournalTarget", () => {
	it("将历史仓库进展书签映射到项目页的仓库进展视图并保留锚点", () => {
		expect(resolveLegacyJournalTarget("/journal?type=progress")).toBe(
			"/projects?status=progress",
		);
		expect(resolveLegacyJournalTarget("/journal?type=progress&project_id=123#top")).toBe(
			"/projects?status=progress#top",
		);
	});

	it("将其余历史 /journal 列表与详情链接重定向到 /notes 并保留查询和锚点", () => {
		expect(resolveLegacyJournalTarget("/journal")).toBe("/notes");
		expect(resolveLegacyJournalTarget("/journal?type=pitfall&tag=go#list")).toBe(
			"/notes?type=pitfall&tag=go#list",
		);
		expect(resolveLegacyJournalTarget("/journal/n-1?book=b1#sec", "n-1")).toBe(
			"/notes/n-1?book=b1#sec",
		);
	});
});

describe("parseNotesSearch", () => {
	it("兼容旧笔记类型并归入随记", () => {
		expect(parseNotesSearch({ type: "idea", q: " redis " })).toEqual({
			q: "redis",
			type: "quick",
			notebook_id: undefined,
			tag: undefined,
			project_id: undefined,
		});
	});
});
