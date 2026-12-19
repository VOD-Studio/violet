import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
	perms: new Set<string>(),
	snapshot: undefined as unknown,
	snapshotError: null as Error | null,
	release: { version: "v2.0.0", deployedAt: undefined as string | undefined },
	logs: [] as unknown[],
}));

vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: (code: string) => state.perms.has(code),
}));
vi.mock("@features/auth/api/queries", () => ({ useMe: () => ({ data: { id: "u1" } }) }));
vi.mock("@features/admin-layout/ui/PageShell", () => ({
	PageShell: ({
		title,
		sticky,
		children,
	}: {
		title: string;
		sticky?: ReactNode;
		children: ReactNode;
	}) => (
		<div>
			<h1>{title}</h1>
			{sticky}
			{children}
		</div>
	),
}));
vi.mock("@tanstack/react-router", () => ({
	Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock("../../api/queries", () => ({
	useSystemSnapshot: () => ({
		data: state.snapshot,
		isLoading: false,
		error: state.snapshotError,
		refetch: vi.fn(),
	}),
}));
vi.mock("@features/admin-stats/api/queries", () => ({
	useOverviewHttpStatus: () => ({ data: state.release, isLoading: false, error: null }),
}));
vi.mock("@features/admin-audit-logs/api/queries", () => ({
	useAdminAuditLogs: () => ({
		data: { data: state.logs },
		isLoading: false,
		error: null,
		refetch: vi.fn(),
	}),
}));
vi.mock("../ServerStatusTab", () => ({ ServerStatusTab: () => <div>实时监控明细</div> }));
vi.mock("../DatabaseStatusTab", () => ({ DatabaseStatusTab: () => <div>数据库诊断</div> }));
vi.mock("../SQLConsoleTab", () => ({ SQLConsoleTab: () => <div>SQL 控制台内容</div> }));
vi.mock("../DataExportTab", () => ({ DataExportTab: () => <div>数据导出内容</div> }));
vi.mock("../BackupRestoreTab", () => ({ BackupRestoreTab: () => <div>备份内容</div> }));

import { SystemPanelPage } from "../SystemPanelPage";

const GiB = 1024 ** 3;

function snapshot(overrides: Record<string, unknown> = {}) {
	return {
		timestamp: "2026-12-19T10:00:00Z",
		cpu: { usagePercent: 12.5, cores: 8 },
		memory: { usedPercent: 40, usedBytes: 4 * GiB, totalBytes: 10 * GiB },
		disk: [
			{ path: "/", usedPercent: 30, usedBytes: 30 * GiB, totalBytes: 100 * GiB },
			{ path: "/data", usedPercent: 80, usedBytes: 80 * GiB, totalBytes: 100 * GiB },
		],
		runtime: { uptimeSeconds: 2 * 86400 + 3 * 3600 },
		dependencies: {
			postgres: {
				connected: true,
				latencyMs: 3,
				error: "",
				pool: { inUse: 2, idle: 3, maxOpen: 10, waitCount: 0 },
			},
			redis: {
				connected: false,
				latencyMs: 0,
				error: "dial tcp: connection refused",
				pool: { inUse: 0, idle: 0, maxOpen: 0, waitCount: 0 },
			},
		},
		...overrides,
	};
}

const tabNames = () => screen.getAllByRole("radio").map((r) => r.textContent);

beforeEach(() => {
	state.perms = new Set(["system:view", "system:manage", "log:view"]);
	state.snapshot = snapshot();
	state.snapshotError = null;
	state.release = { version: "v2.0.0", deployedAt: undefined };
	state.logs = [];
});
afterEach(cleanup);

describe("SystemPanelPage", () => {
	it("标题为系统，页签按只读、运维、审计权限分别出现", () => {
		render(<SystemPanelPage />);
		expect(screen.getByRole("heading", { name: "系统" })).toBeTruthy();
		expect(tabNames()).toEqual([
			"运行状态",
			"数据库",
			"SQL 控制台",
			"数据导出",
			"备份与恢复",
			"操作日志",
		]);
		cleanup();

		state.perms = new Set(["system:view"]);
		render(<SystemPanelPage />);
		expect(tabNames()).toEqual(["运行状态", "数据库"]);
		cleanup();

		state.perms = new Set(["system:view", "log:view"]);
		render(<SystemPanelPage />);
		expect(tabNames()).toEqual(["运行状态", "数据库", "操作日志"]);
		fireEvent.click(screen.getByRole("radio", { name: "操作日志" }));
		expect(screen.getByText("暂无操作日志")).toBeTruthy();
		cleanup();

		// 本页路由要求系统权限；只有 log:view 的账号走独立的操作日志页，这里不单独开页签
		state.perms = new Set(["log:view"]);
		render(<SystemPanelPage />);
		expect(screen.queryAllByRole("radio")).toHaveLength(0);
		expect(screen.getByText("当前账号没有系统页权限")).toBeTruthy();
	});

	it("运行状态给出四张读数卡，部署时间缺失时明说未记录", () => {
		render(<SystemPanelPage />);
		expect(screen.getByText("12.5%")).toBeTruthy();
		expect(screen.getByText("8 核")).toBeTruthy();
		expect(screen.getByText("40.0%")).toBeTruthy();
		expect(screen.getByText(/\/data · 80\.0 GB \/ 100\.0 GB/)).toBeTruthy();
		expect(screen.getByText("2d 3h")).toBeTruthy();
		expect(screen.getByText("版本 v2.0.0")).toBeTruthy();
		expect(screen.getByText("部署时间未记录")).toBeTruthy();
		expect(screen.getByText("实时监控明细")).toBeTruthy();
	});

	it("依赖服务分清正常、不可达与未采集", () => {
		render(<SystemPanelPage />);
		const deps = screen.getByRole("region", { name: "依赖服务" });
		const rows = within(deps).getAllByRole("listitem");
		expect(rows[0].textContent).toContain("PostgreSQL");
		expect(rows[0].textContent).toContain("单次探活 3ms");
		expect(rows[0].textContent).toContain("正常");
		expect(rows[1].textContent).toContain("Redis");
		expect(rows[1].textContent).toContain("不可达");
		expect(rows[1].textContent).toContain("connection refused");
		expect(rows[2].textContent).toContain("任务队列");
		expect(rows[2].textContent).toContain("未采集");
	});

	it("读数获取失败时依赖标为未采集，不当成不可达或零", () => {
		state.snapshot = undefined;
		state.snapshotError = new Error("boom");
		render(<SystemPanelPage />);
		expect(screen.getByText("服务器读数获取失败，下面的数值不可用。")).toBeTruthy();
		const deps = screen.getByRole("region", { name: "依赖服务" });
		expect(within(deps).queryByText("不可达")).toBeNull();
		expect(within(deps).getAllByText("未采集")).toHaveLength(3);
	});

	it("刷新失败但缓存仍有旧快照时，不把旧的依赖状态当成当前读数", () => {
		state.snapshotError = new Error("boom");
		render(<SystemPanelPage />);
		expect(screen.getByText("服务器读数获取失败，下面的数值不可用。")).toBeTruthy();
		const deps = screen.getByRole("region", { name: "依赖服务" });
		expect(within(deps).queryByText("正常")).toBeNull();
		expect(within(deps).queryByText("不可达")).toBeNull();
		expect(within(deps).queryByText(/单次探活/)).toBeNull();
		expect(within(deps).getAllByText("未采集")).toHaveLength(3);
	});

	it("操作日志按时间、操作者、动作、对象列出并链到完整日志", () => {
		state.logs = [
			{
				event_id: "e1",
				action: "publish",
				actor: {
					actor_type: "user",
					user_id: "u1",
					user_name: "promise",
					ip_address: "",
					user_agent: "",
				},
				resource: { type: "post", id: "p1", name: "新年计划" },
				occurred_at: "2026-12-19T09:00:00Z",
			},
			{
				event_id: "e2",
				action: "fetch_feed",
				actor: {
					actor_type: "system",
					user_id: "",
					user_name: "feed-cron",
					ip_address: "",
					user_agent: "",
				},
				resource: { type: "subscription", id: "s1" },
				summary: "拉取了 3 条新内容",
				occurred_at: "2026-12-19T08:00:00Z",
			},
		];
		render(<SystemPanelPage />);
		fireEvent.click(screen.getByRole("radio", { name: "操作日志" }));
		const table = screen.getByRole("table", { name: "最近操作日志" });
		expect(
			within(table)
				.getAllByRole("columnheader")
				.map((h) => h.textContent),
		).toEqual(["时间", "操作者", "动作", "对象"]);
		expect(within(table).getByText("发布")).toBeTruthy();
		expect(within(table).getByText("文章 · 新年计划")).toBeTruthy();
		expect(within(table).getByText("拉取了 3 条新内容")).toBeTruthy();
		expect(within(table).getByText("系统")).toBeTruthy();
		expect(screen.getByRole("link", { name: "查看全部日志" }).getAttribute("href")).toBe(
			"/admin/logs",
		);
	});
});
