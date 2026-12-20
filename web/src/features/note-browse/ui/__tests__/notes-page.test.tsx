import { useJournalFeed } from "@entities/note/api/queries";
import type { JournalEntry, JournalProgressDay } from "@entities/note/model/journal";
import type { PublicNote } from "@entities/note/model/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render as baseRender, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { NotesPage } from "../NotesPage";

vi.mock("@tanstack/react-router", () => ({
	Link: ({
		to,
		search,
		params,
		children,
		...props
	}: {
		to: string;
		search?: Record<string, string | undefined>;
		params?: Record<string, string>;
	} & React.ComponentProps<"a">) => {
		const url = new URL(
			to.replace(/\$(\w+)/, (_match, key: string) => params?.[key] ?? ""),
			"https://violet.example",
		);
		for (const [key, value] of Object.entries(search ?? {})) {
			if (value !== undefined) url.searchParams.set(key, value);
		}
		return (
			<a {...props} href={`${url.pathname}${url.search}`}>
				{children}
			</a>
		);
	},
}));

vi.mock("@entities/note/api/queries", () => ({
	useJournalFeed: vi.fn(),
	journalDayQueryOptions: (projectId: string, day: string) => ({
		queryKey: ["journal-day", projectId, day],
		queryFn: () => mockDay(projectId, day),
	}),
}));

const mockDay = vi.fn();

vi.mock("@entities/project/api/queries", () => ({
	useProjects: () => ({ data: [], isLoading: false }),
}));

vi.mock("@features/tags/api/queries", () => ({
	useTags: () => ({ data: [{ id: 1, name: "Redis 缓存", slug: "redis" }] }),
}));

const mockFeed = vi.mocked(useJournalFeed);

function render(ui: ReactElement) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return baseRender(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

function note(overrides: Partial<PublicNote>): PublicNote {
	return {
		id: "n1",
		title: "",
		content_html: "<p>正文</p>",
		tags: [],
		published_at: "2026-09-02T10:00:00Z",
		type: "unclassified",
		project: null,
		pitfall: null,
		...overrides,
	};
}

function progressDay(overrides: Partial<JournalProgressDay> = {}): JournalProgressDay {
	return {
		day: "2026-09-02",
		project: { id: "p1", title: "violet", slug: "violet" },
		first_at: "2026-09-01T16:24:00Z",
		last_at: "2026-09-02T10:24:00Z",
		commit_count: 8,
		release_count: 1,
		summary: "实时状态接入，发布 2.20.0",
		commits: [
			{
				sha: "a1",
				title: "feat(nowbeam): 实现实时状态接收端",
				url: "https://github.com/x/violet/commit/a1",
				occurred_at: "2026-09-02T01:00:00Z",
			},
			{
				sha: "a2",
				title: "Merge branch main",
				url: "https://github.com/x/violet/commit/a2",
				occurred_at: "2026-09-02T02:00:00Z",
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
		...overrides,
	};
}

function setFeed(overrides: {
	notes?: PublicNote[];
	entries?: JournalEntry[];
	isLoading?: boolean;
	progress?: ReturnType<typeof useJournalFeed>["progress"];
}) {
	const { notes = [], entries, ...rest } = overrides;
	mockFeed.mockReturnValue({
		entries: entries ?? notes.map((n) => ({ kind: "note", note: n })),
		progress: null,
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
		hasMore: false,
		loadingMore: false,
		loadMoreFailed: false,
		loadMore: vi.fn(),
		...rest,
	});
}

describe("NotesPage", () => {
	it("加载时保留筛选控件，不渲染条目", () => {
		setFeed({ isLoading: true });
		render(<NotesPage search={{}} onSearchChange={vi.fn()} />);
		expect(screen.getByRole("heading", { name: "手记" })).toBeTruthy();
		expect(screen.getByRole("radio", { name: "全部" }).getAttribute("aria-checked")).toBe(
			"true",
		);
		expect(screen.queryByRole("link")).toBeNull();
	});

	it("空态渲染占位", () => {
		setFeed({});
		render(<NotesPage search={{}} onSearchChange={vi.fn()} />);
		expect(screen.getByText("暂无手记")).toBeTruthy();
	});

	it("条目按上海日历日归档，标题链接到手记详情，无标题手记以正文兜底", () => {
		setFeed({
			notes: [
				note({ id: "a", title: "Redis 取整坑", published_at: "2026-09-02T02:00:00Z" }),
				note({
					content_html: "<p>du &amp; ls 的<strong>取整差异</strong></p>",
					published_at: "2026-09-01T17:00:00Z",
				}),
				note({ id: "c", title: "前一天", published_at: "2026-09-01T15:00:00Z" }),
			],
		});
		render(<NotesPage search={{}} onSearchChange={vi.fn()} />);
		expect(screen.getAllByRole("heading", { name: "2026年9月2日" })).toHaveLength(1);
		expect(screen.getAllByRole("heading", { name: "2026年9月1日" })).toHaveLength(1);
		const link = screen.getByRole("link", { name: "Redis 取整坑" });
		expect(link.getAttribute("href")).toBe("/journal/a");
		expect(screen.getByRole("link", { name: "du & ls 的取整差异" })).toBeTruthy();
	});

	it("已知标签使用真实 slug，清除标签与切换类型保留其他筛选", () => {
		const onSearchChange = vi.fn();
		const projectId = "0e9bc14a-3588-4dc1-9862-02562b6d6ee0";
		setFeed({ notes: [note({ tags: ["Redis 缓存", "无匹配标签"] })] });
		render(
			<NotesPage
				search={{ tag: "redis", project_id: projectId }}
				onSearchChange={onSearchChange}
			/>,
		);
		expect(screen.getByRole("link", { name: "#Redis 缓存" }).getAttribute("href")).toBe(
			`/journal?tag=redis&project_id=${projectId}`,
		);
		expect(screen.queryByRole("link", { name: "#无匹配标签" })).toBeNull();
		expect(screen.getByRole("link", { name: "清除标签筛选" }).getAttribute("href")).toBe(
			`/journal?project_id=${projectId}`,
		);
		fireEvent.click(screen.getByRole("radio", { name: "踩坑" }));
		expect(onSearchChange).toHaveBeenCalledWith({
			tag: "redis",
			type: "pitfall",
			project_id: projectId,
		});
	});

	it("进展日卡在同日手写手记之前，显示摘要、提交、版本与上海时间", () => {
		setFeed({
			entries: [
				{ kind: "progress", progress: progressDay() },
				{ kind: "note", note: note({ id: "a", title: "同日手记" }) },
			],
		});
		render(<NotesPage search={{}} onSearchChange={vi.fn()} />);
		expect(screen.getAllByRole("heading", { name: "2026年9月2日" })).toHaveLength(1);
		const titles = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
		expect(titles).toEqual(["实时状态接入，发布 2.20.0", "同日手记"]);
		expect(screen.getByText("00:24 – 18:24")).toBeTruthy();
		expect(screen.getByText("8 个提交 · 1 次发布")).toBeTruthy();
		expect(screen.getByText("feat")).toBeTruthy();
		expect(screen.getByRole("link", { name: "实现实时状态接收端" }).getAttribute("href")).toBe(
			"https://github.com/x/violet/commit/a1",
		);
		expect(screen.getByRole("link", { name: "Merge branch main" })).toBeTruthy();
		expect(screen.getByRole("link", { name: "v2.20.0" }).getAttribute("href")).toBe(
			"https://github.com/x/violet/releases/tag/v2.20.0",
		);
		expect(screen.getByRole("link", { name: "violet" }).getAttribute("href")).toBe(
			"/projects/violet",
		);
	});

	it("展开日卡时读取当天全部提交", async () => {
		const day = progressDay({ release_count: 0, releases: [] });
		mockDay.mockResolvedValue({
			...day,
			commits: [
				...day.commits,
				{ sha: "a3", title: "fix: 修复插画裁切", url: "https://x/a3", occurred_at: "" },
			],
		});
		setFeed({ entries: [{ kind: "progress", progress: day }] });
		render(<NotesPage search={{}} onSearchChange={vi.fn()} />);
		fireEvent.click(screen.getByRole("button", { name: "另 6 个提交" }));
		await waitFor(() =>
			expect(screen.getByRole("link", { name: "修复插画裁切" })).toBeTruthy(),
		);
		expect(mockDay).toHaveBeenCalledWith("p1", "2026-09-02");
		expect(screen.queryByRole("button", { name: /另 \d+ 个提交/ })).toBeNull();
	});

	it("当天提交已在缓存时重新进入页面直接显示全部", () => {
		const day = progressDay({ release_count: 0, releases: [] });
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(["journal-day", "p1", "2026-09-02"], {
			...day,
			commits: [
				...day.commits,
				{ sha: "a3", title: "fix: 修复插画裁切", url: "https://x/a3", occurred_at: "" },
			],
		});
		setFeed({ entries: [{ kind: "progress", progress: day }] });
		baseRender(
			<QueryClientProvider client={client}>
				<NotesPage search={{}} onSearchChange={vi.fn()} />
			</QueryClientProvider>,
		);
		expect(screen.getByRole("link", { name: "修复插画裁切" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: /另 \d+ 个提交/ })).toBeNull();
	});

	it("全部视图为空但进展读取失败时仍说明同步状态", () => {
		setFeed({ progress: { state: "failed", reason: null, last_synced_at: null } });
		render(<NotesPage search={{}} onSearchChange={vi.fn()} />);
		expect(screen.getByText("暂无手记")).toBeTruthy();
		expect(screen.getByText("仓库进展暂时没有同步到最新，最近几天可能不全。")).toBeTruthy();
	});

	it("切到进展时去掉标签筛选；进展为空时说明同步状态", () => {
		const onSearchChange = vi.fn();
		setFeed({ notes: [note({})] });
		const { unmount } = render(
			<NotesPage search={{ tag: "redis" }} onSearchChange={onSearchChange} />,
		);
		fireEvent.click(screen.getByRole("radio", { name: "进展" }));
		expect(onSearchChange).toHaveBeenCalledWith({ type: "progress", tag: undefined });
		unmount();

		setFeed({ progress: { state: "syncing", reason: null, last_synced_at: null } });
		render(<NotesPage search={{ type: "progress" }} onSearchChange={vi.fn()} />);
		expect(screen.getByText("暂无仓库进展")).toBeTruthy();
		expect(screen.getByText("仓库进展正在首次同步，稍后会补全。")).toBeTruthy();
	});

	it("全部视图在同步落后时提示，没绑仓库时不提示", () => {
		setFeed({
			notes: [note({})],
			progress: { state: "stale", reason: null, last_synced_at: null },
		});
		const { unmount } = render(<NotesPage search={{}} onSearchChange={vi.fn()} />);
		expect(screen.getByText("仓库进展暂时没有同步到最新，最近几天可能不全。")).toBeTruthy();
		unmount();

		setFeed({
			notes: [note({})],
			progress: { state: "unconfigured", reason: null, last_synced_at: null },
		});
		render(<NotesPage search={{}} onSearchChange={vi.fn()} />);
		expect(screen.queryByText("还没有公开项目绑定仓库。")).toBeNull();
	});
});
