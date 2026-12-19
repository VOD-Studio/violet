import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubscriptionDTO, SubscriptionListQuery } from "../../model/types";

const calls = vi.hoisted(() => ({ list: vi.fn(), fetch: vi.fn(), resume: vi.fn() }));
const rows = vi.hoisted(() => ({ list: [] as SubscriptionDTO[] }));

const base: SubscriptionDTO = {
	id: "s1",
	user_id: "u",
	feed_url: "https://ride.example/a-very-long-feed-path/atom.xml",
	title: "骑行日志",
	source_type: "rss",
	interval: "daily",
	auto_publish: false,
	tags: [],
	status: "active",
	consecutive_failures: 0,
	last_fetched_at: "2026-12-19T01:00:00Z",
	imports: { drafts: 2, published: 1, latest_draft_id: "post-9", latest_draft_title: "独库" },
	created_at: "2026-12-01T00:00:00Z",
	updated_at: "2026-12-19T01:00:00Z",
};

vi.mock("@features/admin-layout/ui/PageShell", () => ({
	PageShell: ({
		action,
		sticky,
		children,
	}: {
		action?: ReactNode;
		sticky?: ReactNode;
		children: ReactNode;
	}) => (
		<div>
			{action}
			{sticky}
			{children}
		</div>
	),
}));
const perms = vi.hoisted(() => ({ codes: new Set<string>(["post:view", "subscription:manage"]) }));
vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: (code: string) => perms.codes.has(code),
}));
vi.mock("@features/auth/ui/PermissionGuard", () => ({
	PermissionGuard: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@tanstack/react-router", () => ({
	Link: ({ children, params }: { children: ReactNode; params: { id: string } }) => (
		<a href={`/admin/posts/${params.id}`}>{children}</a>
	),
}));
vi.mock("@features/admin-shared/ui/data-table", () => ({
	usePagedQuery: (
		useList: (q: SubscriptionListQuery) => unknown,
		query: SubscriptionListQuery,
	) => {
		useList({ ...query, page: 1, limit: 50 });
		return {
			data: { data: rows.list },
			isLoading: false,
			error: null,
			refetch: vi.fn(),
			pagination: {},
			setPage: vi.fn(),
		};
	},
}));
vi.mock("@violet/ui", async (importOriginal) => ({
	...(await importOriginal<typeof import("@violet/ui")>()),
	DataTable: ({
		columns,
		data,
	}: {
		columns: Array<{ key: string; header: string; cell?: (row: SubscriptionDTO) => ReactNode }>;
		data: SubscriptionDTO[];
	}) => (
		<table>
			<thead>
				<tr>
					{columns.map((c) => (
						<th key={c.key}>{c.header}</th>
					))}
				</tr>
			</thead>
			<tbody>
				{data.map((row) => (
					<tr key={row.id}>
						{columns.map((c) => (
							<td key={c.key}>{c.cell?.(row)}</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	),
}));
vi.mock("../../api/queries", () => {
	const idle = () => ({ mutate: vi.fn(), isPending: false });
	const COUNTS: Record<string, number> = { all: 5, ok: 3, failing: 1, paused: 1 };
	return {
		useSubscriptions: (q: SubscriptionListQuery) => {
			calls.list(q);
			const key = q.healthy
				? "ok"
				: q.failing
					? "failing"
					: q.status === "paused"
						? "paused"
						: "all";
			return { data: { data: rows.list, pagination: { total: COUNTS[key], limit: 1 } } };
		},
		useCreateSubscription: idle,
		useUpdateSubscription: idle,
		usePauseSubscription: idle,
		useResumeSubscription: () => ({ mutate: calls.resume, isPending: false }),
		useDeleteSubscription: idle,
	};
});
vi.mock("../../model/fetching-store", () => ({
	triggerSubscriptionFetch: (...args: unknown[]) => calls.fetch(...args),
	useSubscriptionFetchingStore: (pick: (s: { fetchingIds: Set<string> }) => unknown) =>
		pick({ fetchingIds: new Set() }),
}));
vi.mock("../SubscriptionFormDialog", () => ({ SubscriptionFormDialog: () => null }));

import { SubscriptionsAdminPage } from "../SubscriptionsAdminPage";

beforeEach(() => {
	rows.list = [base];
	calls.list.mockReset();
	calls.fetch.mockReset();
	calls.resume.mockReset();
});
afterEach(cleanup);

describe("SubscriptionsAdminPage", () => {
	it("按来源、状态、频率、上次抓取、新内容排列，新内容来自导入统计", () => {
		render(<SubscriptionsAdminPage onFilterChange={vi.fn()} />);
		expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
			"来源",
			"状态",
			"频率",
			"上次抓取",
			"新内容",
			"操作",
		]);
		expect(screen.getByText("正常")).toBeTruthy();
		expect(screen.getByText("草稿 2 · 已发布 1")).toBeTruthy();
		expect(screen.getByRole("link", { name: "打开最新草稿" }).getAttribute("href")).toBe(
			"/admin/posts/post-9",
		);
		expect(screen.getByText("导入为草稿"), "有最新草稿时仍显示导入方式").toBeTruthy();
		expect(screen.getByRole("radio", { name: "出错 1" })).toBeTruthy();
	});

	it("没有文章查看权限时不放最新草稿链接，只留计数与导入方式", () => {
		perms.codes = new Set(["subscription:manage"]);
		render(<SubscriptionsAdminPage onFilterChange={vi.fn()} />);
		expect(screen.getByText("草稿 2 · 已发布 1")).toBeTruthy();
		expect(screen.queryByRole("link", { name: "打开最新草稿" })).toBeNull();
		expect(screen.getByText("导入为草稿")).toBeTruthy();
		perms.codes = new Set(["post:view", "subscription:manage"]);
	});

	it("出错行直接给出原因、次数与重试", () => {
		rows.list = [{ ...base, consecutive_failures: 3, last_error: "HTTP 502" }];
		render(<SubscriptionsAdminPage onFilterChange={vi.fn()} />);
		const row = screen.getAllByRole("row")[1];
		expect(within(row).getByText("出错")).toBeTruthy();
		expect(within(row).getByText(/连续 3 次：HTTP 502/)).toBeTruthy();
		fireEvent.click(within(row).getByRole("button", { name: "重试" }));
		expect(calls.fetch).toHaveBeenCalledWith("s1", "2026-12-19T01:00:00Z");
	});

	it("自动暂停的源仍显示最后错误并可恢复，从未抓取不报正常", () => {
		rows.list = [
			{ ...base, id: "p", status: "paused", consecutive_failures: 0, last_error: "解析失败" },
			{ ...base, id: "n", title: "新源", last_fetched_at: undefined, imports: undefined },
		];
		render(<SubscriptionsAdminPage onFilterChange={vi.fn()} />);
		expect(screen.getByText("已暂停")).toBeTruthy();
		expect(screen.getByText(/最后错误：解析失败/)).toBeTruthy();
		expect(screen.getByText("尚未抓取")).toBeTruthy();
		expect(screen.getByText("还没有导入")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "恢复 骑行日志" }));
		expect(calls.resume).toHaveBeenCalledWith("p");
	});

	it("切换筛选回传给路由，正常筛选走 healthy", () => {
		const onFilterChange = vi.fn();
		const { rerender } = render(<SubscriptionsAdminPage onFilterChange={onFilterChange} />);
		fireEvent.click(screen.getByRole("radio", { name: "正常 3" }));
		expect(onFilterChange).toHaveBeenCalledWith("ok");
		rerender(<SubscriptionsAdminPage filter="ok" onFilterChange={onFilterChange} />);
		expect(calls.list).toHaveBeenCalledWith(
			expect.objectContaining({ healthy: true, limit: 50 }),
		);
	});
});
