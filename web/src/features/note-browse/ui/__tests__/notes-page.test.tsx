import { useNoteSidebar, usePublishedNoteFeed } from "@entities/note/api/queries";
import type { NoteSidebarSummary, PublicNote } from "@entities/note/model/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render as baseRender, cleanup, fireEvent, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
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
	usePublishedNoteFeed: vi.fn(),
	useNoteSidebar: vi.fn(),
}));

vi.mock("@features/tags/api/queries", () => ({
	useTags: () => ({ data: [{ id: 1, name: "Redis 缓存", slug: "redis" }] }),
}));

vi.mock("@shared/ui/markdown-preview/ArticleContent", () => ({
	default: ({ content }: { content: string }) => (
		<div data-testid="article-content">{content.replace(/<[^>]+>/g, "")}</div>
	),
}));

const mockFeed = vi.mocked(usePublishedNoteFeed);
const mockSidebar = vi.mocked(useNoteSidebar);

afterEach(cleanup);

function render(ui: ReactElement) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return baseRender(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

function note(overrides: Partial<PublicNote>): PublicNote {
	return {
		id: "n1",
		title: "",
		content_html: "<p>随手记一条笔记</p>",
		tags: [],
		published_at: "2026-09-02T10:00:00Z",
		updated_at: "2026-09-02T10:00:00Z",
		type: "quick",
		project: null,
		notebook: null,
		section_count: 0,
		pitfall: null,
		...overrides,
	};
}

function setSidebar(summary?: NoteSidebarSummary) {
	mockSidebar.mockReturnValue({
		data: summary ?? {
			counts: { all: 4, quick: 2, topic: 1, pitfall: 1 },
			notebooks: [
				{ id: "b1", title: "Rust 笔记", description: "所有权与异步", note_count: 3 },
			],
			tags: [{ id: 1, name: "Redis 缓存", slug: "redis", count: 2 }],
		},
		isLoading: false,
	} as never);
}

function setFeed(overrides: {
	notes?: PublicNote[];
	isLoading?: boolean;
	isError?: boolean;
	hasMore?: boolean;
}) {
	mockFeed.mockReturnValue({
		notes: overrides.notes ?? [],
		isLoading: overrides.isLoading ?? false,
		isError: overrides.isError ?? false,
		refetch: vi.fn(),
		hasMore: overrides.hasMore ?? false,
		loadingMore: false,
		loadMoreFailed: false,
		loadMore: vi.fn(),
	});
}

describe("NotesPage", () => {
	it("加载时保留左侧筛选控件，不渲染笔记卡片", () => {
		setSidebar();
		setFeed({ isLoading: true });
		render(<NotesPage search={{}} onSearchChange={vi.fn()} />);
		expect(screen.getByRole("heading", { name: "笔记" })).toBeTruthy();
		expect(screen.getByRole("searchbox", { name: "筛选笔记" })).toBeTruthy();
		expect(screen.getByRole("button", { name: /全部\s*4/ }).getAttribute("aria-pressed")).toBe(
			"true",
		);
		expect(screen.getByRole("link", { name: /Rust 笔记\s*3/ }).getAttribute("href")).toBe(
			"/notes/book/b1",
		);
	});

	it("空态渲染占位，带筛选条件时提供清除全部筛选", () => {
		setSidebar();
		setFeed({});
		const { unmount } = render(<NotesPage search={{}} onSearchChange={vi.fn()} />);
		expect(screen.getByText("暂无笔记")).toBeTruthy();
		unmount();

		const onSearchChange = vi.fn();
		render(<NotesPage search={{ q: "redis" }} onSearchChange={onSearchChange} />);
		expect(screen.getByText("没有符合筛选条件的笔记")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "清除全部筛选" }));
		expect(onSearchChange).toHaveBeenCalledWith({});
	});

	it("按上海日历日归档并按形态渲染随记、主题笔记与踩坑", () => {
		setSidebar();
		const longBody = `<p>${"这是一段较长的随记内容，用于验证时间线上的折叠与继续阅读入口。".repeat(12)}</p>`;
		setFeed({
			notes: [
				note({
					id: "q1",
					type: "quick",
					title: "",
					content_html: longBody,
					published_at: "2026-09-02T02:00:00Z",
				}),
				note({
					id: "t1",
					type: "topic",
					title: "Go 并发内存模型",
					content_html: "<h2>Happens-Before</h2><p>通道通信保证可见性。</p>",
					section_count: 3,
					published_at: "2026-09-01T17:00:00Z",
					updated_at: "2026-09-02T08:00:00Z",
					notebook: { id: "b1", title: "Rust 笔记" },
				}),
				note({
					id: "p1",
					type: "pitfall",
					title: "Redis 取整坑",
					published_at: "2026-09-01T15:00:00Z",
					pitfall: {
						symptom: "缓存提前过期",
						cause: "单位混用毫秒与秒",
						remedy: "统一使用 time.Duration",
						resolved: true,
						code: "",
					},
				}),
			],
		});
		render(<NotesPage search={{}} onSearchChange={vi.fn()} />);

		expect(screen.getAllByRole("heading", { name: "2026年9月2日" })).toHaveLength(1);
		expect(screen.getAllByRole("heading", { name: "2026年9月1日" })).toHaveLength(1);

		// 随记：长内容给出「继续阅读」直达详情
		expect(screen.getByRole("link", { name: "继续阅读" }).getAttribute("href")).toBe(
			"/notes/q1",
		);

		// 主题笔记：显示小节数与笔记本上下文参数
		expect(screen.getByRole("link", { name: "Go 并发内存模型" }).getAttribute("href")).toBe(
			"/notes/t1?book=b1",
		);
		expect(screen.getByText(/3 节 · 更新于 09\.02/)).toBeTruthy();

		// 踩坑：显示结构化现象与解决状态
		expect(screen.getByRole("link", { name: "Redis 取整坑" }).getAttribute("href")).toBe(
			"/notes/p1",
		);
		expect(screen.getByText("缓存提前过期")).toBeTruthy();
		expect(screen.getByText("已解决")).toBeTruthy();
	});

	it("侧栏切换类型、点击标签与清除筛选保留其他条件", () => {
		setSidebar();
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
			`/notes?project_id=${projectId}`,
		);
		expect(screen.queryByRole("link", { name: "#无匹配标签" })).toBeNull();

		fireEvent.click(screen.getByRole("button", { name: /踩坑\s*1/ }));
		expect(onSearchChange).toHaveBeenCalledWith({
			tag: "redis",
			type: "pitfall",
			project_id: projectId,
		});

		fireEvent.click(screen.getByRole("button", { name: "清除标签筛选" }));
		expect(onSearchChange).toHaveBeenCalledWith({
			tag: undefined,
			project_id: projectId,
		});
	});
});
