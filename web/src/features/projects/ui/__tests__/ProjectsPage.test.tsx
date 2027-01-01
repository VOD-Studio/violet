import { useJournalFeed } from "@entities/note/api/queries";
import type { Project, ProjectStatus } from "@entities/project/model/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ProjectFilter, ProjectsPage } from "../ProjectsPage";

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children, params }: { children: React.ReactNode; params?: { slug: string } }) => (
		<a href={`/projects/${params?.slug}`}>{children}</a>
	),
}));

vi.mock("@entities/note/api/queries", () => ({
	useJournalFeed: vi.fn(),
	journalDayQueryOptions: (projectId: string, day: string) => ({
		queryKey: ["journal-day", projectId, day],
		queryFn: vi.fn(),
	}),
}));

const mockJournalFeed = vi.mocked(useJournalFeed);

afterEach(cleanup);

const project = (id: string, title: string, status: ProjectStatus = "active"): Project => ({
	id,
	title,
	slug: id,
	description: "",
	url: "",
	github_url: "",
	docs_url: "",
	status,
	image_url: "",
	tech_stack: [],
	sort_order: 0,
	created_at: "2026-08-01T00:00:00Z",
});

const renderPage = (initialData: Project[], filter: ProjectFilter = "all") =>
	render(
		<QueryClientProvider
			client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
		>
			<ProjectsPage initialData={initialData} filter={filter} onFilterChange={vi.fn()} />
		</QueryClientProvider>,
	);

describe("ProjectsPage", () => {
	it("按给出的顺序排列，不按标题或时间重排", () => {
		renderPage([project("c", "Zeta"), project("a", "Alpha"), project("b", "Mid")]);

		expect(
			screen.getAllByRole("heading", { level: 2 }).map((node) => node.textContent),
		).toEqual(["Zeta", "Alpha", "Mid"]);
	});

	it("进行中包含稳定迭代，保留原展示顺序，全部显示未筛选的总数", () => {
		renderPage(
			[
				project("s", "Stable", "stable"),
				project("x", "Archived", "archived"),
				project("a", "Active"),
			],
			"active",
		);

		expect(
			screen.getAllByRole("heading", { level: 2 }).map((node) => node.textContent),
		).toEqual(["Stable", "Active"]);
		expect(screen.getByRole("radio", { name: /全部\s*3/ })).toBeTruthy();
		expect(screen.getByRole("radio", { name: "进行中", checked: true })).toBeTruthy();
	});

	it("当前筛选无结果时仍保留全部的真实项目总数", () => {
		renderPage([project("a", "Active")], "archived");

		expect(screen.getAllByRole("status").at(-1)?.textContent).toContain("没有归档的项目");
		expect(screen.getByRole("radio", { name: /全部\s*1/ })).toBeTruthy();
	});

	it("没有项目时显示空状态", () => {
		renderPage([]);

		expect(screen.getAllByRole("status").at(-1)?.textContent).toContain("还没有项目");
		expect(screen.getByRole("radio", { name: /全部\s*0/, checked: true })).toBeTruthy();
		expect(screen.queryByRole("list", { name: "项目列表" })).toBeNull();
	});

	it("页面标题始终在", () => {
		renderPage([project("a", "Alpha")]);

		expect(screen.getByRole("heading", { level: 1, name: "项目" })).toBeTruthy();
	});

	it("仓库进展按天收在一起，写明次数、时段、新增修复和版本", () => {
		const progress = (slug: string) => ({
			kind: "progress" as const,
			progress: {
				day: "2026-09-02",
				project: { id: slug, title: slug, slug },
				first_at: "2026-09-01T16:24:00Z",
				last_at: "2026-09-02T10:24:00Z",
				commit_count: 2,
				release_count: 1,
				feature_count: 1,
				fix_count: 0,
				commit_slots: Array<number>(48).fill(0),
				summary: "实时状态接入，发布 2.20.0",
				commits: [
					{
						sha: "a1",
						title: "feat(nowbeam): 实现实时状态接收端",
						url: "https://github.com/x/violet/commit/a1",
						occurred_at: "2026-09-02T01:00:00Z",
					},
				],
				releases: [
					{
						tag: "v2.20.0",
						title: "2.20.0",
						url: "https://github.com/x/violet/releases/tag/v2.20.0",
						occurred_at: "2026-09-02T10:24:00Z",
					},
				],
			},
		});
		mockJournalFeed.mockReturnValue({
			entries: [progress("violet"), progress("iris")],
			progress: { state: "ready", reason: null, last_synced_at: null },
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
			hasMore: false,
			loadingMore: false,
			loadMoreFailed: false,
			loadMore: vi.fn(),
		});

		renderPage([project("violet", "violet")], "progress");

		expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("29 月周三");
		const card = screen.getByRole("link", { name: "violet" }).closest("article");
		if (!card) throw new Error("没有这张卡片");
		const view = within(card);
		expect(view.getByText("2 次提交，发了 1 版")).toBeTruthy();
		expect(view.getByText("00:24 到 18:24")).toBeTruthy();
		expect(view.getByRole("heading", { level: 3, name: "1 处新增" })).toBeTruthy();
		expect(view.getByRole("link", { name: "实现实时状态接收端" })).toBeTruthy();
		expect(view.getByRole("button", { name: "另外 1 次提交" })).toBeTruthy();
		expect(view.getByRole("link", { name: "v2.20.0" }).getAttribute("href")).toBe(
			"https://github.com/x/violet/releases/tag/v2.20.0",
		);
	});
});
