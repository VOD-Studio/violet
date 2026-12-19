import type { Project } from "@entities/project/model/types";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ list: vi.fn(), repo: vi.fn() }));
const data = vi.hoisted(() => ({ rows: [] as Project[] }));

const base: Project = {
	id: "p1",
	title: "Violet",
	slug: "violet",
	description: "博客与工作台",
	url: "",
	github_url: "https://github.com/VOD-Studio/violet",
	image_url: "",
	docs_url: "",
	status: "active",
	tech_stack: ["Go", "React"],
	sort_order: 0,
	created_at: "2026-01-01T00:00:00Z",
	roadmap: {
		progress: { planned: 1, in_progress: 1, completed: 3, total: 5, percent: 60 },
		in_progress: [],
		latest_completed: null,
	},
	release: {
		tag: "v2.0.0",
		published_at: "2026-12-01T00:00:00Z",
		count: 9,
		html_url: "https://github.com/VOD-Studio/violet/releases/tag/v2.0.0",
	},
} as Project;

vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => () => ({}) }));
vi.mock("@features/auth/hooks/usePermissions", () => ({ useHasPermission: () => true }));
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
vi.mock("@features/admin-projects/api/mutations", () => {
	const idle = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
	return { useCreateProject: idle, useUpdateProject: idle, useDeleteProject: idle };
});
vi.mock("@features/admin-shared/ui/data-table", () => ({
	usePagedQuery: (
		useList: (q: Record<string, unknown>) => unknown,
		query: Record<string, unknown>,
	) => {
		useList({ ...query, page: 1, limit: 50 });
		return {
			data: { data: data.rows },
			isLoading: false,
			error: null,
			refetch: vi.fn(),
			pagination: {},
			setPage: vi.fn(),
		};
	},
}));
vi.mock("@features/projects/api/queries", () => {
	const COUNTS: Record<string, number> = { all: 4, active: 2, stable: 1, archived: 1 };
	return {
		useProjectsPaged: (q: { status?: string }) => {
			calls.list(q);
			return {
				data: {
					data: data.rows,
					pagination: { total: COUNTS[q.status ?? "all"], limit: 1 },
				},
			};
		},
	};
});
vi.mock("@entities/github/api/queries", () => ({
	useGitHubRepo: (slug: string) => {
		calls.repo(slug);
		return slug === "VOD-Studio/violet"
			? { isLoading: false, isError: false, data: { stars: 0 } }
			: { isLoading: false, isError: true, data: undefined };
	},
}));
vi.mock("@violet/ui", async (importOriginal) => ({
	...(await importOriginal<typeof import("@violet/ui")>()),
	DataTable: ({
		columns,
		data: rows,
	}: {
		columns: Array<{ key: string; header: string; cell?: (row: Project) => ReactNode }>;
		data: Project[];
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
				{rows.map((row) => (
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

import { AdminProjectsPage } from "../admin.projects";

beforeEach(() => {
	data.rows = [base];
	calls.list.mockReset();
	calls.repo.mockReset();
});
afterEach(cleanup);

describe("AdminProjectsPage", () => {
	it("按项目、状态、技术栈、星标、最新版本、路线图排列", () => {
		render(<AdminProjectsPage />);
		expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
			"项目",
			"状态",
			"技术栈",
			"星标",
			"最新版本",
			"路线图",
			"操作",
		]);
		expect(screen.getByText("开发中")).toBeTruthy();
		expect(screen.getByText("博客与工作台")).toBeTruthy();
		expect(screen.getByText("0")).toBeTruthy();
		expect(screen.getByText("v2.0.0")).toBeTruthy();
		expect(screen.getByText("3/5")).toBeTruthy();
		expect(calls.list).toHaveBeenCalledWith(
			expect.objectContaining({ include: "release", limit: 50 }),
		);
	});

	it("未绑仓库留空，查不到星标与零颗星区分", () => {
		data.rows = [
			{
				...base,
				id: "a",
				title: "未绑",
				github_url: "",
				release: undefined,
				roadmap: undefined,
			},
			{
				...base,
				id: "b",
				title: "失效",
				github_url: "https://github.com/someone/gone",
				release: undefined,
			},
		];
		render(<AdminProjectsPage />);
		expect(calls.repo).toHaveBeenCalledTimes(1);
		expect(screen.getByText("查不到")).toBeTruthy();
		expect(screen.queryByText("v2.0.0")).toBeNull();
	});

	it("按开发中、维护中、已归档筛选并显示数量", () => {
		render(<AdminProjectsPage />);
		expect(screen.getByRole("radio", { name: "全部 4" })).toBeTruthy();
		fireEvent.click(screen.getByRole("radio", { name: "维护中 1" }));
		expect(calls.list).toHaveBeenCalledWith(
			expect.objectContaining({ status: "stable", include: "release" }),
		);
	});
});
