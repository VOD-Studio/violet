import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NOTE_FORM_DEFAULTS } from "../../model/schema";
import { NoteJournalFields } from "../NoteJournalFields";

const linked = vi.hoisted(() => ({ data: undefined as unknown, args: [] as unknown[] }));
vi.mock("@entities/note/api/queries", () => ({
	noteCommitDay: (value: string | Date) =>
		typeof value === "string" ? value.slice(0, 10) : "2026-12-19",
	useNoteDayCommits: (...args: unknown[]) => {
		linked.args = args;
		return { data: linked.data };
	},
}));
vi.mock("@entities/project/api/queries", () => ({
	useProjects: () => ({ data: [{ id: "p1", title: "violet" }], isLoading: false }),
}));
vi.mock("@features/admin-notes/api/queries", () => ({
	useAdminNotebooks: () => ({
		data: [{ id: "b1", title: "Go 笔记" }],
		isLoading: false,
		isError: false,
	}),
}));

afterEach(cleanup);

function renderFields(projectId: string | null, publishedAt?: string | null) {
	render(
		<NoteJournalFields
			value={{ ...NOTE_FORM_DEFAULTS.journal, project_id: projectId }}
			onChange={vi.fn()}
			publishedAt={publishedAt}
		/>,
	);
}

describe("NoteJournalFields 关联提交", () => {
	it("草稿按今天说明公开页会附上的提交数", () => {
		linked.data = { commit_count: 4 };
		renderFields("p1");
		expect(linked.args).toEqual(["p1", "2026-12-19"]);
		expect(screen.getByText("公开页会附上项目今天的 4 次提交")).toBeTruthy();
	});

	it("已发布手记按发布当天", () => {
		linked.data = { commit_count: 2 };
		renderFields("p1", "2026-10-29T08:00:00Z");
		expect(linked.args).toEqual(["p1", "2026-10-29"]);
		expect(screen.getByText("公开页附上了项目发布当天的 2 次提交")).toBeTruthy();
	});

	it("当天还没有提交时说明之后的提交也会附上", () => {
		linked.data = null;
		renderFields("p1");
		expect(screen.getByText("今天还没有提交，之后的提交也会附在公开页上")).toBeTruthy();
	});

	it("没有关联项目时不提示", () => {
		linked.data = undefined;
		renderFields(null);
		expect(screen.queryByText(/提交/)).toBeNull();
	});
});
