import type { PublicNotebookDetail } from "@entities/note/model/types";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NoteDetailPage } from "../NoteDetailPage";

const state = vi.hoisted(() => ({
	note: null as unknown,
	notebook: undefined as PublicNotebookDetail | undefined,
	day: undefined as unknown,
	args: [] as unknown[],
}));
vi.mock("@entities/note/api/queries", () => ({
	usePublishedNote: () => ({ data: state.note, isLoading: false }),
	usePublicNotebook: () => ({ data: state.notebook, isLoading: false }),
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
	Link: ({
		children,
		to,
		params,
		search,
	}: {
		children: ReactNode;
		to?: string;
		params?: Record<string, string>;
		search?: Record<string, string | undefined>;
	}) => {
		const path = (to ?? "/").replace(/\$(\w+)/, (_m, k: string) => params?.[k] ?? "");
		const qs = new URLSearchParams(
			Object.entries(search ?? {}).filter((entry): entry is [string, string] =>
				Boolean(entry[1]),
			),
		).toString();
		return <a href={qs ? `${path}?${qs}` : path}>{children}</a>;
	},
}));

afterEach(() => {
	state.notebook = undefined;
	cleanup();
});

const baseNote = {
	id: "n1",
	title: "评论推送改成 SSE",
	content_html: "<p>正文</p>",
	tags: [],
	published_at: "2026-10-31T04:00:00Z",
	updated_at: "2026-10-31T04:00:00Z",
	type: "quick" as const,
	notebook: null,
	section_count: 0,
	pitfall: null,
};

describe("笔记详情页", () => {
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

	it("没有项目或当天没有提交时不显示关联提交", () => {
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

	it("主题笔记在无笔记本上下文时显示左侧「本篇」小节目录", () => {
		state.note = {
			...baseNote,
			type: "topic",
			project: null,
			content_html: "<h2>设计背景</h2><p>a</p><h3>核心约束</h3><p>b</p>",
		};
		render(<NoteDetailPage noteId="n1" />);
		expect(screen.getByRole("complementary", { name: "本篇目录" })).toBeTruthy();
		expect(screen.getByRole("link", { name: "设计背景" }).getAttribute("href")).toBe(
			"#设计背景",
		);
		expect(screen.getByRole("link", { name: "核心约束" }).getAttribute("href")).toBe(
			"#核心约束",
		);
	});

	it("带 bookId 时显示笔记本目录侧栏与上一篇/下一篇导航", () => {
		const n1 = { ...baseNote, id: "n1", title: "第一章", project: null };
		const n2 = { ...baseNote, id: "n2", title: "第二章", project: null };
		const n3 = { ...baseNote, id: "n3", title: "第三章", project: null };
		state.note = n2;
		state.notebook = {
			id: "b1",
			title: "Go 笔记",
			description: "",
			note_count: 3,
			notes: [n1, n2, n3],
		};
		render(<NoteDetailPage noteId="n2" bookId="b1" />);
		expect(screen.getByRole("complementary", { name: "笔记本目录" })).toBeTruthy();
		expect(screen.getByRole("link", { name: /上一篇.*第一章/ }).getAttribute("href")).toBe(
			"/notes/n1?book=b1",
		);
		expect(screen.getByRole("link", { name: /下一篇.*第三章/ }).getAttribute("href")).toBe(
			"/notes/n3?book=b1",
		);
	});
});
