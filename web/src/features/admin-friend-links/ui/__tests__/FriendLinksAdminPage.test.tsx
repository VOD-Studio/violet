import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FriendLinkAdminDTO, FriendLinkListQuery } from "../../model/types";

const perms = vi.hoisted(() => ({ manage: true }));
const calls = vi.hoisted(() => ({ list: vi.fn(), probe: vi.fn(), approve: vi.fn() }));

const base: FriendLinkAdminDTO = {
	id: "a",
	name: "林间",
	url: "https://lin.example",
	avatar_url: "",
	rss_url: "https://lin.example/feed",
	description: "写骑行和山",
	owner_name: "林",
	sort_order: 0,
	status: "approved",
	contact_email: "lin@example.com",
	linkback_url: "https://lin.example/friends",
	user_id: "",
	site_status: "up",
	feed_status: "error",
	checked_at: "2026-12-19T02:00:00Z",
	created_at: "2026-10-01T00:00:00Z",
	updated_at: "2026-10-01T00:00:00Z",
};
const rows = vi.hoisted(() => ({ list: [] as FriendLinkAdminDTO[] }));

vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: () => perms.manage,
}));
vi.mock("@features/admin-layout/ui/PageShell", () => ({
	PageShell: ({
		title,
		action,
		sticky,
		children,
	}: {
		title: string;
		action?: ReactNode;
		sticky?: ReactNode;
		children: ReactNode;
	}) => (
		<div>
			<h1>{title}</h1>
			{action}
			{sticky}
			{children}
		</div>
	),
}));
vi.mock("@features/admin-shared/ui/data-table", () => ({
	usePagedQuery: (useList: (q: FriendLinkListQuery) => unknown, query: FriendLinkListQuery) => {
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
		columns: Array<{
			key: string;
			header: string;
			cell?: (row: FriendLinkAdminDTO) => ReactNode;
		}>;
		data: FriendLinkAdminDTO[];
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
	const COUNTS: Record<string, number> = { approved: 12, pending: 2, "approved/down": 1 };
	return {
		useFriendLinks: (q: FriendLinkListQuery) => {
			calls.list(q);
			const key = q.site ? `${q.status}/${q.site}` : (q.status ?? "");
			return { data: { data: rows.list, pagination: { total: COUNTS[key] ?? 0, limit: 1 } } };
		},
		useProbeAllFriendLinks: () => ({ mutate: calls.probe, isPending: false }),
		useApproveFriendLink: () => ({ mutate: calls.approve, isPending: false }),
		useRejectFriendLink: idle,
		useDisableFriendLink: idle,
		useRestoreFriendLink: idle,
		useCreateFriendLink: idle,
		useUpdateFriendLink: idle,
		useDeleteFriendLink: idle,
	};
});
vi.mock("../FriendLinkFormDialog", () => ({ FriendLinkFormDialog: () => null }));

import { FriendLinksAdminPage } from "../FriendLinksAdminPage";

beforeEach(() => {
	perms.manage = true;
	rows.list = [base];
	calls.list.mockReset();
	calls.probe.mockReset();
	calls.approve.mockReset();
});
afterEach(cleanup);

describe("FriendLinksAdminPage", () => {
	it("已收录表按站点、可达、添加、回链排列，RSS 出错不算失联", () => {
		render(<FriendLinksAdminPage />);
		expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
			"站点",
			"可达",
			"添加",
			"回链",
			"操作",
		]);
		expect(screen.getAllByText("可达")).toHaveLength(2);
		expect(screen.getByText(/RSS 出错/)).toBeTruthy();
		expect(screen.getByText("写骑行和山")).toBeTruthy();
		const check = screen.getByRole("link", { name: /核对回链/ });
		expect(check.getAttribute("href")).toBe("https://lin.example/friends");
		expect(screen.getByRole("radio", { name: "已收录 12" })).toBeTruthy();
		expect(screen.getByRole("radio", { name: "申请中 2" })).toBeTruthy();
	});

	it("失联视图查询已收录且首页不可达的站点", () => {
		render(<FriendLinksAdminPage />);
		fireEvent.click(screen.getByRole("radio", { name: "失联 1" }));
		expect(calls.list).toHaveBeenCalledWith(
			expect.objectContaining({ status: "approved", site: "down", limit: 50 }),
		);
	});

	it("申请中可以审阅申请资料并批准", () => {
		rows.list = [
			{ ...base, id: "p", status: "pending", site_status: "unchecked", checked_at: null },
		];
		render(<FriendLinksAdminPage />);
		fireEvent.click(screen.getByRole("radio", { name: "申请中 2" }));
		expect(screen.getByText("lin@example.com")).toBeTruthy();
		expect(screen.getByText(/RSS https:\/\/lin.example\/feed/)).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "批准 林间" }));
		expect(calls.approve).toHaveBeenCalledWith("p");
	});

	it("未检查的站点如实显示，全部检测只安排任务", () => {
		rows.list = [
			{
				...base,
				site_status: "unchecked",
				feed_status: "pending",
				checked_at: null,
				linkback_url: "",
			},
		];
		render(<FriendLinksAdminPage />);
		expect(screen.getByText("尚未检查")).toBeTruthy();
		expect(screen.getByText("还没有检查记录")).toBeTruthy();
		expect(screen.getByText("未填写")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "全部检测" }));
		expect(calls.probe).toHaveBeenCalled();
	});

	it("只读权限看不到检测、添加和审核操作", () => {
		perms.manage = false;
		render(<FriendLinksAdminPage />);
		expect(screen.queryByRole("button", { name: "全部检测" })).toBeNull();
		expect(screen.queryByRole("button", { name: "添加" })).toBeNull();
		expect(screen.queryByRole("button", { name: /下柜/ })).toBeNull();
	});
});
