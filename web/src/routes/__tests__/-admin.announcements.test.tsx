import type {
	AnnouncementDTO,
	AnnouncementListQuery,
} from "@features/admin-announcements/model/types";
import type { PageQuery } from "@shared/api/types";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "../admin.announcements";

const listCalls: (AnnouncementListQuery & PageQuery)[] = [];
const listOptions: ({ refetchInterval?: number } | undefined)[] = [];
/** 预览固定查 100 条进行中，排除后剩下的是表格的查询。 */
const lastTableQuery = () => listCalls.filter((q) => q.limit !== 100).at(-1);
let capturedCountKeyword: string | undefined;
const mockDelete = vi.fn();

const base: Omit<AnnouncementDTO, "id" | "title" | "display" | "state"> = {
	content: "正文",
	type: "info",
	severity: "info",
	is_active: true,
	sort_order: 0,
	created_at: "2026-12-01T00:00:00Z",
};

const fixtures: AnnouncementDTO[] = [
	{
		...base,
		id: 1,
		title: "第 4 章今晚更新",
		display: "banner",
		state: "live",
		link_url: "/blog/rust-fullstack-4",
		end_time: "2026-12-31T16:00:00Z",
	},
	{ ...base, id: 2, title: "年终简报", display: "article", state: "live" },
	{
		...base,
		id: 3,
		title: "元旦维护",
		display: "banner",
		state: "scheduled",
		start_time: "2027-01-01T02:00:00Z",
	},
];

vi.mock("@tanstack/react-router", () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({ options }),
	Link: ({
		children,
		to,
		params,
		...rest
	}: {
		children: React.ReactNode;
		to: string;
		params?: { id: string };
	}) => (
		<a href={params ? to.replace("$id", params.id) : to} {...rest}>
			{children}
		</a>
	),
}));

vi.mock("@features/admin-announcements/api/queries", () => ({
	SCHEDULE_REFRESH_MS: 60_000,
	useAdminAnnouncements: (
		query: AnnouncementListQuery & PageQuery,
		options?: { refetchInterval?: number },
	) => {
		listCalls.push(query);
		listOptions.push(options);
		const data = fixtures.filter((a) => !query.state || a.state === query.state);
		return {
			data: { data, pagination: { page: 1, limit: 50, total: data.length, total_pages: 1 } },
			isLoading: false,
			error: null,
			refetch: vi.fn(),
		};
	},
	useAdminAnnouncementCounts: (keyword?: string) => {
		capturedCountKeyword = keyword;
		return { data: { all: 5, live: 2, scheduled: 1, ended: 1, inactive: 1 } };
	},
	useDeleteAnnouncement: () => ({ mutate: mockDelete, isPending: false }),
}));

vi.mock("@features/admin-announcements/ui/AnnouncementSheet", () => ({
	AnnouncementSheet: () => null,
}));

vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: () => true,
}));

const PageComponent = Route.options.component as React.ComponentType;

describe("/admin/announcements 公告排期", () => {
	beforeEach(() => {
		listCalls.length = 0;
		listOptions.length = 0;
		capturedCountKeyword = undefined;
		mockDelete.mockReset();
	});

	afterEach(() => {
		cleanup();
	});

	it("先按展示位置预览前台正在显示的公告，再列进行中的排期", () => {
		render(<PageComponent />);

		const preview = screen.getByRole("region", { name: "前台现在显示" });
		expect(within(preview).getByText("全站顶部横幅")).toBeTruthy();
		expect(within(preview).getByText("首页公告区")).toBeTruthy();
		expect(
			within(preview)
				.getByRole("link", { name: "在前台查看：年终简报" })
				.getAttribute("href"),
		).toBe("/announcements/2");
		expect(within(preview).queryByText("元旦维护")).toBeNull();

		expect(screen.getByRole("tab", { name: /进行中\s*2/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /计划中\s*1/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /已结束\s*1/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /未启用\s*1/ })).toBeTruthy();

		const table = screen.getByRole("table");
		expect(within(table).getByText("/blog/rust-fullstack-4")).toBeTruthy();
		expect(within(table).getAllByText(/^立即 → /).length).toBe(2);
	});

	it("切到计划中时预览仍只显示进行中的公告", async () => {
		const user = userEvent.setup();
		render(<PageComponent />);

		await user.click(screen.getByRole("tab", { name: /计划中/ }));
		const table = screen.getByRole("table");
		expect(within(table).getByText("元旦维护")).toBeTruthy();
		expect(within(table).getByText(/ → 不限$/)).toBeTruthy();
		expect(lastTableQuery()?.state).toBe("scheduled");
		const tableIndex = listCalls.lastIndexOf(
			lastTableQuery() as AnnouncementListQuery & PageQuery,
		);
		expect(
			listOptions[tableIndex]?.refetchInterval,
			"表格与计数同一间隔刷新，跨过排期边界后跟上",
		).toBe(60_000);
		expect(listCalls.some((q) => q.state === "live" && q.limit === 100)).toBe(true);
		const previewIndex = listCalls.findIndex((q) => q.state === "live" && q.limit === 100);
		expect(
			listOptions[previewIndex]?.refetchInterval,
			"预览按间隔刷新，跨过排期边界后跟上",
		).toBe(60_000);

		const preview = screen.getByRole("region", { name: "前台现在显示" });
		expect(within(preview).queryByText("元旦维护")).toBeNull();
	});

	it("搜索同时收窄列表与页签计数，删除进行中的公告会提示改为停用", async () => {
		const user = userEvent.setup();
		render(<PageComponent />);

		await user.type(
			screen.getByRole("searchbox", { name: "搜索公告标题或正文" }),
			"更新{Enter}",
		);
		expect(lastTableQuery()?.keyword).toBe("更新");
		expect(capturedCountKeyword).toBe("更新");

		await user.click(screen.getByRole("button", { name: "更多操作：第 4 章今晚更新" }));
		await user.click(await screen.findByRole("menuitem", { name: "删除" }));
		expect(await screen.findByText(/正在前台显示/)).toBeTruthy();
		await user.click(screen.getByRole("button", { name: "删除" }));
		expect(mockDelete).toHaveBeenCalledWith(1, expect.anything());
	});
});
