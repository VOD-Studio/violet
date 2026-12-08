import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { httpClient } from "@/shared/api/http";
import * as client from "../../api/client";
import { ScenePoliciesTab } from "../ScenePoliciesTab";
import { TermsTab } from "../TermsTab";
import { TestSandboxTab } from "../TestSandboxTab";

let canManage = true;
vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: (code: string) => (code === "moderation:manage" ? canManage : true),
}));

vi.mock("../../api/client", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../../api/client")>();
	return {
		...actual,
		listModerationPolicies: vi.fn(),
		updateModerationPolicy: vi.fn(),
		listModerationTerms: vi.fn(),
		createModerationTerm: vi.fn(),
		importModerationTerms: vi.fn(),
		resetBuiltinModerationTerms: vi.fn(),
		testModerationEvaluate: vi.fn(),
	};
});

function renderWithQuery(ui: ReactNode) {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("admin-moderation UI", () => {
	beforeEach(() => {
		canManage = true;
		vi.clearAllMocks();
	});

	it("ScenePoliciesTab 只读角色不展示保存按钮，管理角色修改后可保存", async () => {
		const policy = {
			scene: "comment" as const,
			label: "文章评论与批注",
			description: "测试场景描述",
			allowed_actions: ["allow", "mask", "review", "spam", "block"] as const,
			supports_trust: true,
			enabled: true,
			exempt_admin: true,
			prohibited_action: "block" as const,
			sensitive_action: "review" as const,
			mild_action: "mask" as const,
			ad_action: "spam" as const,
			blacklist_action: "spam" as const,
			max_links: 2,
			trust_approved_threshold: 0,
			llm_enabled: false,
			llm_fallback_action: "review" as const,
			updated_at: "2026-12-03T00:00:00Z",
		};
		vi.mocked(client.listModerationPolicies).mockResolvedValue([
			{ ...policy, allowed_actions: [...policy.allowed_actions] },
		]);
		vi.mocked(client.updateModerationPolicy).mockResolvedValue({
			...policy,
			allowed_actions: [...policy.allowed_actions],
			max_links: 5,
		});

		canManage = false;
		const { unmount } = renderWithQuery(<ScenePoliciesTab />);
		expect(await screen.findByText("文章评论与批注")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "保存策略" })).toBeNull();
		unmount();

		canManage = true;
		renderWithQuery(<ScenePoliciesTab />);
		const maxLinksInput = await screen.findByLabelText(/外链数量上限/);
		for (const label of ["广告与超链", "黑名单命中"]) {
			fireEvent.click(screen.getByRole("combobox", { name: label }));
			expect(screen.queryByRole("option", { name: "打码放行" })).toBeNull();
			fireEvent.click(screen.getByRole("option", { name: "直接拦截" }));
		}
		fireEvent.click(screen.getByRole("combobox", { name: "轻度词命中" }));
		fireEvent.click(screen.getByRole("option", { name: "打码放行" }));
		fireEvent.change(maxLinksInput, { target: { value: "5" } });
		const saveBtn = screen.getByRole("button", { name: "保存策略" }) as HTMLButtonElement;
		expect(saveBtn.disabled).toBe(false);
		fireEvent.click(saveBtn);
		await waitFor(() => {
			expect(client.updateModerationPolicy).toHaveBeenCalledWith(
				"comment",
				expect.objectContaining({ max_links: 5 }),
			);
		});
	});

	it("TermsTab 展示词条徽标并隐藏只读角色的写按钮", async () => {
		vi.mocked(client.listModerationTerms).mockResolvedValue([
			{
				id: "t-1",
				kind: "word",
				pattern: "办证刻章",
				category: "ad",
				severity: "review",
				enabled: true,
				source: "builtin",
				note: "灰产广告",
				created_at: "2026-12-03T00:00:00Z",
				updated_at: "2026-12-03T00:00:00Z",
			},
		]);

		canManage = false;
		renderWithQuery(<TermsTab />);
		expect(await screen.findByText("办证刻章")).toBeTruthy();
		expect(screen.getByText("内置种子")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "新增规则" })).toBeNull();
		expect(screen.queryByRole("button", { name: "批量导入" })).toBeNull();
	});

	it("词库的两种下载都使用配置的 API 地址并保留筛选", async () => {
		const previous = httpClient.defaults.baseURL;
		try {
			httpClient.defaults.baseURL = "https://api.example.test/gateway/v1/";
			vi.mocked(client.listModerationTerms).mockResolvedValue([]);
			renderWithQuery(<TermsTab />);
			const search = await screen.findByPlaceholderText("搜索词条、正则或备注...");
			fireEvent.change(search, { target: { value: "  白名单 & C++  " } });
			for (const [name, format] of [
				["导出 CSV", "csv"],
				["TXT", "txt"],
			]) {
				const link = screen.getByRole<HTMLAnchorElement>("link", { name });
				const url = new URL(link.href);
				expect(url.origin + url.pathname).toBe(
					"https://api.example.test/gateway/v1/admin/moderation/terms/export",
				);
				expect(url.searchParams.get("format")).toBe(format);
				expect(url.searchParams.get("q")).toBe("白名单 & C++");
			}
		} finally {
			httpClient.defaults.baseURL = previous;
		}
	});

	it("TestSandboxTab 展示命中明细与打码预览", async () => {
		vi.mocked(client.testModerationEvaluate).mockResolvedValue({
			action: "mask",
			sanitized: { body: "别骂人***" },
			hits: [
				{
					source: "local",
					rule_type: "word",
					category: "abuse",
					field: "body",
					label: "辱骂词库命中：基础辱骂词",
					action: "mask",
				},
			],
			link_count: 0,
		});

		renderWithQuery(<TestSandboxTab />);
		fireEvent.change(screen.getByLabelText("待测文本"), {
			target: { value: "别骂人傻逼" },
		});
		fireEvent.click(screen.getByRole("button", { name: "执行试测" }));

		expect(await screen.findByText("最终动作：打码放行")).toBeTruthy();
		expect(client.testModerationEvaluate).toHaveBeenCalledWith(
			expect.objectContaining({ scene: "comment", text: "别骂人傻逼" }),
		);
		expect(screen.getByText("别骂人***")).toBeTruthy();
		expect(screen.getByText("辱骂词库命中：基础辱骂词")).toBeTruthy();
	});
});
