// @vitest-environment node

import { describe, expect, it } from "vitest";
import { getAdminSections } from "../../model/navigation";
import { matchEntry } from "../AdminPanelLinks";

const management = getAdminSections(["*"]).find(({ id }) => id === "management")?.entries ?? [];
const content = getAdminSections(["*"]).find(({ id }) => id === "content")?.entries ?? [];

describe("侧栏当前栏目", () => {
	it.each([
		["/admin/presence", "/admin/settings"],
		["/admin/mcp", "/admin/settings"],
		["/admin/settings/llm", "/admin/settings"],
		["/admin/system", "/admin/system"],
		["/admin/logs", "/admin/system"],
		["/admin/users", "/admin/users"],
	])("%s 高亮 %s 所在的栏目", (pathname, to) => {
		expect(matchEntry(management, pathname)).toBe(to);
	});

	it("系列页归在文章栏目，详情页也算", () => {
		expect(matchEntry(content, "/admin/series")).toBe("/admin/posts");
		expect(matchEntry(content, "/admin/series/abc")).toBe("/admin/posts");
		expect(matchEntry(content, "/admin/posts/abc")).toBe("/admin/posts");
	});
});
