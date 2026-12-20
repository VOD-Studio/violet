import type { GallerySummary } from "@entities/gallery/model/types";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rows: GallerySummary[] = [
	{
		id: "draft-1",
		author_id: "author-1",
		author_name: "我本人",
		title: "未发布图集",
		summary: "",
		location: "",
		status: "draft",
		slug: null,
		published_at: null,
		version: 1,
		item_count: 2,
		created_at: "2026-08-31T00:00:00Z",
		updated_at: "2026-08-31T00:00:00Z",
	},
	{
		id: "published-1",
		author_id: "author-1",
		author_name: "我本人",
		title: "公开图集",
		summary: "",
		location: "",
		status: "published",
		slug: "public-gallery",
		published_at: "2026-08-31T01:00:00Z",
		version: 2,
		item_count: 3,
		cover_thumbnail: "/uploads/thumb-public.jpg",
		created_at: "2026-08-31T00:00:00Z",
		updated_at: "2026-08-31T01:00:00Z",
	},
	{
		id: "modified-1",
		author_id: "author-2",
		author_name: "另一位作者",
		title: "修改中的图集",
		summary: "",
		location: "",
		status: "modified",
		slug: "modified-gallery",
		published_at: "2026-08-31T01:00:00Z",
		version: 3,
		item_count: 3,
		created_at: "2026-08-31T00:00:00Z",
		updated_at: "2026-08-31T02:00:00Z",
	},
	{
		id: "unpublished-1",
		author_id: "author-1",
		author_name: "我本人",
		title: "已撤回图集",
		summary: "",
		location: "",
		status: "unpublished",
		slug: "unpublished-gallery",
		published_at: "2026-08-31T01:00:00Z",
		version: 4,
		item_count: 3,
		created_at: "2026-08-31T00:00:00Z",
		updated_at: "2026-08-31T03:00:00Z",
	},
];

const paged = vi.hoisted(() => ({
	page: 1,
	total: undefined as number | undefined,
	setPage: vi.fn(),
}));

vi.mock("@features/admin-shared/ui/data-table", () => ({
	usePagedQuery: (
		useList: (query: Record<string, unknown>) => unknown,
		baseQuery: Record<string, unknown>,
	) => {
		// 复刻真实行为:把筛选合并进查询并交给列表 hook,供断言
		useList({ ...baseQuery, page: 1, limit: 24 });
		return {
			data: { data: rows, pagination: { total: paged.total ?? rows.length, limit: 24 } },
			isLoading: false,
			error: null,
			refetch: vi.fn(),
			page: paged.page,
			pageSize: 24,
			setPage: paged.setPage,
		};
	},
}));

vi.mock("@features/admin-layout/ui/PageShell", () => ({
	PageShell: ({ children, sticky }: { children: ReactNode; sticky?: ReactNode }) => (
		<div>
			{sticky}
			{children}
		</div>
	),
}));

vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: () => true,
}));

vi.mock("@features/auth/api/queries", () => ({
	useMe: () => ({ data: { id: "author-1" } }),
}));

vi.mock("@features/gallery-editor/api/mutations", () => ({
	useCreateGalleryDraft: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useDeleteGallery: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
const COUNTS: Record<string, number> = { all: 4, public: 2, private: 2 };
const useAdminGalleries = vi.fn((query?: Record<string, unknown>) => ({
	data: {
		data: rows,
		pagination: { total: COUNTS[(query?.visibility as string | undefined) ?? "all"], limit: 1 },
	},
}));

vi.mock("@features/gallery-editor/api/queries", () => ({
	useAdminGalleries: (query: Record<string, unknown>) => useAdminGalleries(query ?? {}),
}));

vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => vi.fn(),
}));

import { GalleryDraftListPage } from "../GalleryDraftListPage";

describe("GalleryDraftListPage", () => {
	beforeEach(() => {
		useAdminGalleries.mockClear();
		paged.page = 1;
		paged.total = undefined;
		paged.setPage.mockClear();
	});

	it("删掉末页最后一项后总页数变少时，页码收回到最后一页", () => {
		paged.page = 2;
		paged.total = 24;
		render(<GalleryDraftListPage />);
		expect(paged.setPage).toHaveBeenCalledWith(1);
	});

	it("页码在范围内时不改动", () => {
		paged.page = 2;
		paged.total = 30;
		render(<GalleryDraftListPage />);
		expect(paged.setPage).not.toHaveBeenCalled();
	});

	it("按服务端状态显示四种维护状态与作者名", () => {
		render(<GalleryDraftListPage />);

		expect(screen.getByText("工作稿")).toBeTruthy();
		expect(screen.getByText("已发布")).toBeTruthy();
		expect(screen.getByText("有未发布修改")).toBeTruthy();
		expect(screen.getByText("已撤回")).toBeTruthy();
		expect(screen.getByText("另一位作者")).toBeTruthy();
		expect(screen.getAllByText(/（我）/)).toHaveLength(3);
	});

	it("初始查询不带筛选参数", () => {
		render(<GalleryDraftListPage />);

		expect(useAdminGalleries).toHaveBeenCalledWith(
			expect.objectContaining({ author: undefined, visibility: undefined, limit: 24 }),
		);
	});

	it("按全部、公开中、未公开筛选并显示数量", async () => {
		render(<GalleryDraftListPage />);

		expect(screen.getByRole("radio", { name: "全部 4" })).toBeTruthy();
		expect(screen.getByRole("radio", { name: "未公开 2" })).toBeTruthy();
		fireEvent.click(screen.getByRole("radio", { name: "公开中 2" }));
		await waitFor(() => {
			expect(useAdminGalleries).toHaveBeenCalledWith(
				expect.objectContaining({ visibility: "public", limit: 24 }),
			);
		});
	});

	it("卡片展示首图封面，空册给空封面，末尾是新建入口", () => {
		const { container } = render(<GalleryDraftListPage />);

		const covers = container.querySelectorAll("img");
		expect(covers).toHaveLength(1);
		expect(covers[0].getAttribute("src")).toBe("/uploads/thumb-public.jpg");
		expect(screen.getAllByText("还没有图片")).toHaveLength(rows.length - 1);
		expect(screen.getByText(/^2 张 · 更新于/)).toBeTruthy();
		expect(screen.getByRole("button", { name: "编辑图集 未发布图集" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "新建图集" })).toBeTruthy();
	});

	it("作者筛选回车后进入查询参数", async () => {
		render(<GalleryDraftListPage />);

		const input = screen.getByPlaceholderText("按作者用户名筛选...");
		fireEvent.change(input, { target: { value: "sun" } });
		fireEvent.keyDown(input, { key: "Enter" });

		await waitFor(() => {
			expect(useAdminGalleries).toHaveBeenLastCalledWith(
				expect.objectContaining({ author: "sun" }),
			);
		});
	});
	it("操作列渲染删除按钮，点击弹出确认弹窗", () => {
		render(<GalleryDraftListPage />);
		const deleteButtons = screen.getAllByLabelText(/删除图集/);
		expect(deleteButtons.length).toBe(rows.length);
		fireEvent.click(deleteButtons[0]);
		expect(screen.getByText("确认删除图集")).toBeTruthy();
	});
});
