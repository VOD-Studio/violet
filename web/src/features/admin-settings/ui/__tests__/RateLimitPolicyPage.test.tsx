import type { RateLimitPolicy, RuntimePolicyView } from "@entities/runtime-policy/model/types";
import { formatWindow, RateLimitPolicyPage } from "@features/admin-settings/ui/RateLimitPolicyPage";
import { apiGet, apiPut } from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@features/auth/hooks/usePermissions", () => ({ useHasPermission: () => true }));
vi.mock("@tanstack/react-router", () => ({ useBlocker: vi.fn() }));
vi.mock("@features/admin-layout/ui/PageShell", () => ({
	PageShell: ({ title, children }: { title: string; children: React.ReactNode }) => (
		<main>
			<h1>{title}</h1>
			{children}
		</main>
	),
}));
vi.mock("@shared/api/request", () => ({ apiGet: vi.fn(), apiPut: vi.fn() }));

const rule = (patch: Partial<RateLimitPolicy["rules"][string]> = {}) => ({
	enabled: true,
	window_seconds: 60,
	max_requests: 5,
	burst_requests: 0,
	daily_quota: 0,
	failure_mode: "allow" as const,
	...patch,
});

function view(): RuntimePolicyView<RateLimitPolicy> {
	const values: RateLimitPolicy = {
		rules: {
			auth: rule(),
			code_runner: rule({ max_requests: 10, daily_quota: 200, failure_mode: "deny" }),
			tweet: rule({ window_seconds: 3600, enabled: false }),
		},
	};
	return {
		version: 1,
		values,
		defaults: values,
		sources: {
			"rules.auth.max_requests": "application",
			"rules.code_runner.max_requests": "override",
			"rules.tweet.enabled": "override",
		},
		runtime: {
			version: 1,
			values,
			status: "applied",
			activation: "new_requests",
			instance_id: "test-instance",
			applied_at: "2026-10-22T00:00:00Z",
			last_checked_at: "2026-10-22T00:00:00Z",
		},
		presets: [],
		entries: [
			{
				id: "auth",
				title: "认证与邮件验证",
				description: "按客户端 IP 独立计数。",
				identity: "ip",
				endpoints: ["POST /api/v1/auth/login"],
			},
			{
				id: "code_runner",
				title: "代码执行",
				description: "按客户端 IP 独立计数。",
				identity: "ip",
				endpoints: ["POST /api/v1/code-runner/run"],
			},
			{
				id: "tweet",
				title: "发布推文",
				description: "按已认证用户独立计数。",
				identity: "user",
				endpoints: ["POST /api/v1/tweets"],
			},
		],
	};
}

function openPage() {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
	});
	return render(
		<QueryClientProvider client={client}>
			<RateLimitPolicyPage />
		</QueryClientProvider>,
	);
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(apiGet).mockResolvedValue(view());
});
afterEach(() => vi.restoreAllMocks());

describe("请求限流表", () => {
	it("窗口按整分钟、整小时换单位", () => {
		expect(formatWindow(5, 60)).toBe("5 次 / 1 分钟");
		expect(formatWindow(10, 3600)).toBe("10 次 / 1 小时");
		expect(formatWindow(3, 45)).toBe("3 次 / 45 秒");
	});

	it("一行一个入口，额度、日配额与故障处理直接显示，字段默认收起", async () => {
		openPage();
		const row = (await screen.findByText("代码执行")).closest("tr") as HTMLElement;
		expect(within(row).getByText("10 次 / 1 分钟")).toBeDefined();
		expect(within(row).getByText("200 次")).toBeDefined();
		expect(within(row).getByText("拒绝")).toBeDefined();
		expect(screen.queryByRole("spinbutton", { name: "窗口请求额度" })).toBeNull();
	});

	it("搜索按入口名和接口路径过滤，筛选只看改过的或已关闭的", async () => {
		openPage();
		await screen.findByText("认证与邮件验证");
		fireEvent.change(screen.getByRole("searchbox", { name: "搜索入口" }), {
			target: { value: "code-runner" },
		});
		expect(screen.queryByText("认证与邮件验证")).toBeNull();
		expect(screen.getByText("代码执行")).toBeDefined();

		fireEvent.change(screen.getByRole("searchbox", { name: "搜索入口" }), {
			target: { value: "" },
		});
		fireEvent.click(screen.getByRole("radio", { name: "已关闭 1" }));
		expect(screen.getByText("发布推文")).toBeDefined();
		expect(screen.queryByText("代码执行")).toBeNull();

		fireEvent.click(screen.getByRole("radio", { name: "改过的 2" }));
		expect(screen.getByText("代码执行")).toBeDefined();
		expect(screen.queryByText("认证与邮件验证")).toBeNull();
	});

	it("展开一行编辑，保存只带改动的字段", async () => {
		vi.mocked(apiPut).mockResolvedValue(view());
		openPage();
		fireEvent.click(await screen.findByText("认证与邮件验证"));
		const input = await screen.findByRole("spinbutton", { name: "窗口请求额度" });
		fireEvent.change(input, { target: { value: "8" } });
		expect(screen.getByText("（有改动还没保存）")).toBeDefined();
		fireEvent.click(screen.getByRole("button", { name: /保存/ }));
		await waitFor(() => expect(apiPut).toHaveBeenCalled());
		const body = vi.mocked(apiPut).mock.calls[0]?.[1] as {
			values: { rules: Record<string, unknown> };
		};
		expect(body.values.rules).toEqual({ auth: { max_requests: 8 } });
	});

	it("行内开关直接改启用状态", async () => {
		openPage();
		const toggle = await screen.findByRole("switch", { name: "启用 发布推文 限流" });
		expect(toggle.getAttribute("aria-checked")).toBe("false");
		fireEvent.click(toggle);
		expect(toggle.getAttribute("aria-checked")).toBe("true");
	});
});
