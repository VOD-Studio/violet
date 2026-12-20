import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NoteDetailPage } from "../NoteDetailPage";

const state = vi.hoisted(() => ({
	note: null as unknown,
	day: undefined as unknown,
	args: [] as unknown[],
}));
vi.mock("@entities/note/api/queries", () => ({
	usePublishedNote: () => ({ data: state.note, isLoading: false }),
	noteCommitDay: (value: string) => value.slice(0, 10),
	useNoteDayCommits: (...args: unknown[]) => {
		state.args = args;
		return { data: state.day };
	},
}));
vi.mock("@features/tags/api/queries", () => ({ useTags: () => ({ data: [] }) }));
vi.mock("@shared/ui/floating-back", () => ({ FloatingBack: () => null }));
vi.mock("@shared/ui/markdown-preview/ArticleContent", () => ({
	default: ({ content }: { content: string }) => <div>{content}</div>,
}));
vi.mock("@tanstack/react-router", () => ({
	Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
}));

afterEach(cleanup);

const baseNote = {
	id: "n1",
	title: "评论推送改成 SSE",
	content_html: "<p>正文</p>",
	tags: [],
	published_at: "2026-10-31T04:00:00Z",
	type: "unclassified",
	pitfall: null,
};

describe("手记详情的关联提交", () => {
	it("列出所属项目发布当天的提交", () => {
		state.note = { ...baseNote, project: { id: "p1", title: "violet" } };
		state.day = {
			commit_count: 2,
			commits: [
				{ sha: "a1", title: "feat: 评论推送 SSE", url: "https://x/a1", occurred_at: "" },
				{ sha: "a2", title: "fix: 断线重连", url: "https://x/a2", occurred_at: "" },
			],
		};
		render(<NoteDetailPage noteId="n1" />);
		expect(state.args).toEqual(["p1", "2026-10-31"]);
		expect(screen.getByText("violet 当天的 2 次提交")).toBeTruthy();
		expect(screen.getByRole("link", { name: "断线重连" })).toHaveProperty(
			"href",
			"https://x/a2",
		);
	});

	it("没有项目或当天没有提交时不显示", () => {
		state.note = { ...baseNote, project: { id: "p1", title: "violet" } };
		state.day = null;
		const { unmount } = render(<NoteDetailPage noteId="n1" />);
		expect(screen.queryByRole("region", { name: "当天的提交" })).toBeNull();
		unmount();

		state.note = { ...baseNote, project: null };
		state.day = undefined;
		render(<NoteDetailPage noteId="n1" />);
		expect(screen.queryByText(/次提交/)).toBeNull();
	});
});
