import type { TagUsage, TagUsageQuery } from "@features/admin-tags/model/types";
import type { PageQuery } from "@shared/api/types";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "../admin.tags";

let capturedQuery: TagUsageQuery & PageQuery = {};
let capturedCountKeyword: string | undefined;
let mockTags: TagUsage[] = [];
const mockDelete = vi.fn();

vi.mock("@tanstack/react-router", () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({ options }),
	Link: ({
		children,
		to,
		search,
		params,
		...rest
	}: {
		children: React.ReactNode;
		to: string;
		search?: { tag: string };
		params?: { tag: string };
	}) => {
		const path = params ? to.replace("$tag", params.tag) : to;
		const href = search ? `${path}?tag=${search.tag}` : path;
		return (
			<a href={href} {...rest}>
				{children}
			</a>
		);
	},
}));

vi.mock("@features/admin-tags/api/queries", () => ({
	useAdminTagUsage: (query: TagUsageQuery & PageQuery) => {
		capturedQuery = query;
		return {
			data: {
				data: mockTags,
				pagination: { page: 1, limit: 50, total: mockTags.length, total_pages: 1 },
			},
			isLoading: false,
			error: null,
			refetch: vi.fn(),
		};
	},
	useAdminTagUsageCounts: (keyword?: string) => {
		capturedCountKeyword = keyword;
		return { data: { all: 13, in_use: 12, idle: 1 } };
	},
}));

vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: () => true,
}));

vi.mock("@features/tags/api/mutations", () => ({
	useDeleteTag: () => ({ mutate: mockDelete, isPending: false }),
	useCreateTag: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdateTag: () => ({ mutate: vi.fn(), isPending: false }),
}));

const PageComponent = Route.options.component as React.ComponentType;

describe("/admin/tags 标签使用清单", () => {
	beforeEach(() => {
		capturedQuery = {};
		capturedCountKeyword = undefined;
		mockDelete.mockReset();
		mockTags = [
			{
				id: 1,
				name: "Go",
				slug: "go",
				post_count: 21,
				note_count: 6,
				topic_tweet_count: 4,
				in_use: true,
				last_published_at: "2025-06-02T08:00:00Z",
			},
			{
				id: 2,
				name: "摄影",
				slug: "photo",
				post_count: 0,
				note_count: 0,
				topic_tweet_count: 0,
				in_use: false,
				last_published_at: null,
			},
		];
	});

	afterEach(() => {
		cleanup();
	});

	it("页签带真实计数，计数单元格链到标明对象的前台筛选页", () => {
		render(<PageComponent />);

		expect(screen.getByRole("button", { name: "新建标签" })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /全部\s*13/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /使用中\s*12/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /闲置\s*1/ })).toBeTruthy();

		expect(
			screen.getByRole("link", { name: /21 篇带「Go」的已发布文章/ }).getAttribute("href"),
		).toBe("/blog?tag=go");
		expect(
			screen.getByRole("link", { name: /6 则带「Go」的已发布手记/ }).getAttribute("href"),
		).toBe("/journal?tag=go");
		expect(
			screen.getByRole("link", { name: /4 条话题为「Go」的推文/ }).getAttribute("href"),
		).toBe("/tweets/topics/go");
		expect(screen.getByText("2025年6月")).toBeTruthy();

		// 闲置标签：零计数不给链接，未知的最近发布显示占位而不是零
		const idleRow = screen.getByText("摄影").closest("tr");
		expect(idleRow).toBeTruthy();
		expect(within(idleRow as HTMLElement).queryByRole("link")).toBeNull();
		expect(within(idleRow as HTMLElement).getByText("—")).toBeTruthy();
		expect(capturedQuery).toMatchObject({ usage: "all", page: 1, limit: 50 });
	});

	it("切换页签与搜索把筛选交给服务端，计数随关键字收窄", async () => {
		const user = userEvent.setup();
		render(<PageComponent />);

		await user.click(screen.getByRole("tab", { name: /闲置/ }));
		expect(capturedQuery.usage).toBe("idle");

		await user.type(
			screen.getByRole("searchbox", { name: "搜索标签名称或 slug" }),
			"go{Enter}",
		);
		expect(capturedQuery.keyword).toBe("go");
		expect(capturedCountKeyword).toBe("go");
	});

	it("删除使用中的标签时说明会从已发布内容移除", async () => {
		const user = userEvent.setup();
		render(<PageComponent />);

		await user.click(screen.getByRole("button", { name: "更多操作：Go" }));
		await user.click(await screen.findByRole("menuitem", { name: "删除" }));
		expect(await screen.findByText(/正用于 21 篇已发布文章、6 则已发布手记/)).toBeTruthy();
		await user.click(screen.getByRole("button", { name: "删除" }));
		expect(mockDelete).toHaveBeenCalledWith(1, expect.anything());
	});
});
