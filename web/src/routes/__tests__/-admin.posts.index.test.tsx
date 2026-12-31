import type { AdminPostListItem, AdminPostListQuery } from "@entities/post/api/admin-list";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "../admin.posts.index";

const mockNavigate = vi.fn();
let capturedQuery: AdminPostListQuery = {};
let mockPosts: AdminPostListItem[] = [];

vi.mock("@tanstack/react-router", () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		options,
		useSearch: () => ({ status: "all" }),
	}),
	Link: ({
		children,
		to,
		className,
	}: {
		children: React.ReactNode;
		to: string;
		className?: string;
	}) => (
		<a href={to} className={className}>
			{children}
		</a>
	),
	useNavigate: () => mockNavigate,
}));

vi.mock("@entities/post/api/admin-list", () => ({
	adminPostsRootKey: ["admin-posts"],
	useAdminPosts: (query: AdminPostListQuery) => {
		capturedQuery = query;
		return {
			data: {
				data: mockPosts,
				pagination: {
					page: query.page ?? 1,
					limit: query.limit ?? 20,
					total: mockPosts.length,
					total_pages: 1,
				},
			},
			isLoading: false,
			error: null,
			refetch: vi.fn(),
		};
	},
	useAdminPostCounts: () => ({
		data: { all: 12, published: 8, draft: 2, scheduled: 1, archived: 1, trashed: 3 },
	}),
}));

vi.mock("@features/admin-series/api/queries", () => ({
	useAdminSeries: () => ({
		data: {
			data: [{ id: "s1", slug: "rust-book", title: "Rust 全栈笔记" }],
			pagination: { page: 1, limit: 100, total: 4, total_pages: 1 },
		},
	}),
}));

vi.mock("@features/tags/api/queries", () => ({
	useTags: () => ({
		data: [{ id: 1, name: "Rust", slug: "rust" }],
	}),
}));

vi.mock("@features/auth/api/queries", () => ({
	useMe: () => ({ data: { id: "u1" } }),
}));

vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: () => true,
}));

vi.mock("@features/admin-posts/api/mutations", () => ({
	useBatchAction: () => ({ mutate: vi.fn(), isPending: false }),
	useDeletePost: () => ({ mutate: vi.fn(), isPending: false }),
	useHardDeletePost: () => ({ mutate: vi.fn(), isPending: false }),
	useReorderPosts: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useRestorePost: () => ({ mutate: vi.fn(), isPending: false }),
	useSetFeatured: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdatePostStatus: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@features/admin-posts/ui/PostMarkdownImport", () => ({
	PostMarkdownImport: () => <button type="button">导入 Markdown</button>,
}));

const PageComponent = Route.options.component as React.ComponentType;

describe("/admin/posts 文章清单页", () => {
	beforeEach(() => {
		capturedQuery = {};
		mockNavigate.mockReset();
		mockPosts = [
			{
				id: "p1",
				slug: "rust-sse",
				title: "实时推送：让新评论自己出现",
				excerpt: "",
				cover_image: "",
				status: "published",
				is_featured: true,
				reading_minutes: 3,
				view_count: 702,
				comment_count: 6,
				published_at: "2026-10-01T00:00:00Z",
				updated_at: "2026-10-29T12:30:00Z",
				canonical_url: "https://origin.example.com/sse",
				series: { id: "s1", slug: "rust-book", title: "Rust 全栈笔记", chapter_no: 4 },
				tags: ["Rust", "后端", "SSE"],
				author_id: "u1",
			},
		];
	});

	afterEach(() => {
		cleanup();
	});

	it("呈现导入与写文章入口、全部状态计数、独立系列链接及真实列投影", () => {
		render(<PageComponent />);

		expect(screen.getByRole("button", { name: "导入 Markdown" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "写文章" })).toBeTruthy();

		// 6 个文章状态页签（含已归档与回收站）均带真实数量
		expect(screen.getByRole("tab", { name: /全部\s*12/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /已发布\s*8/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /草稿\s*2/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /定时\s*1/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /已归档\s*1/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /回收站\s*3/ })).toBeTruthy();

		// 系列是独立链接而非文章状态页签
		const seriesLink = screen.getByRole("link", { name: /系列\s*4/ });
		expect(seriesLink.getAttribute("href")).toBe("/admin/series");

		// 表格列包含标题、/blog/slug、转载标记、真实系列名、评论数与更新时间
		expect(screen.getByText("实时推送：让新评论自己出现")).toBeTruthy();
		expect(screen.getByText("/blog/rust-sse")).toBeTruthy();
		expect(screen.getByText("转载")).toBeTruthy();
		expect(screen.getByText("Rust 全栈笔记")).toBeTruthy();
		expect(screen.getByText("6")).toBeTruthy();
		expect(screen.getByText("+1")).toBeTruthy();
		expect(capturedQuery.limit).toBe(20);
	});

	it("点击排序表头触发服务端排序并支持恢复默认顺序", async () => {
		const user = userEvent.setup();
		render(<PageComponent />);

		await user.click(screen.getByRole("button", { name: "浏览" }));
		expect(capturedQuery.sort).toBe("view_count");
		expect(capturedQuery.order).toBe("desc");

		await user.click(screen.getByRole("button", { name: "浏览" }));
		expect(capturedQuery.sort).toBe("view_count");
		expect(capturedQuery.order).toBe("asc");

		await user.click(screen.getByRole("button", { name: "浏览" }));
		expect(capturedQuery.sort).toBeUndefined();
	});
});
