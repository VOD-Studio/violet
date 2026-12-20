import type { GeneralSettingsDTO } from "@features/admin-settings/model/types";
import { settingsKeys as publicSettingsKeys } from "@features/settings/api/keys";
import { apiGet, apiPut } from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Route } from "../admin.settings.general";

vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: () => true,
	useHasAnyPermission: () => true,
	useHasAllPermissions: () => true,
}));
vi.mock("@shared/api/request", () => ({ apiGet: vi.fn(), apiPut: vi.fn() }));

it("基础设置拒绝超精度输入；保存和清空目标后下次打开概览会重新读取", async () => {
	const initial: GeneralSettingsDTO = {
		site_name: "Violet",
		site_url: "",
		footer_text: "",
		icp_number: "京ICP备2025000001号",
		police_beian: "",
		posts_per_page: 10,
		home_footprint_enabled: true,
		home_footprint_aggregation_days: 7,
		comments_enabled: true,
		comments_moderation: false,
		tech_stack: "",
		custom_emoji_max_per_user: 0,
		overview_view_goal: null,
	};
	vi.mocked(apiGet).mockResolvedValue(initial);
	vi.mocked(apiPut)
		.mockResolvedValueOnce({ ...initial, overview_view_goal: 20000 })
		.mockResolvedValueOnce(initial);
	const client = new QueryClient();
	const overview = {
		queryKey: ["overview"],
		queryFn: () => Promise.resolve(1),
		staleTime: Infinity,
		meta: { overviewStats: true },
	};
	await client.fetchQuery(overview);
	const Component = Route.options.component;
	if (!Component) throw new Error("基础设置路由缺少页面");
	const page = render(
		<QueryClientProvider client={client}>
			<Component />
		</QueryClientProvider>,
	);
	const input = await screen.findByRole("textbox", { name: "概览浏览目标" });
	await waitFor(() =>
		expect(screen.getByLabelText("站点名称")).toHaveProperty("value", "Violet"),
	);
	expect(input).toHaveProperty("value", "");
	const save = () => screen.getByRole("button", { name: "保存" });
	for (const value of ["-1", "1.5"]) {
		fireEvent.change(input, { target: { value } });
		expect(input.matches(":invalid")).toBe(true);
		fireEvent.click(save());
		expect(apiPut).not.toHaveBeenCalled();
	}
	fireEvent.change(input, { target: { value: "9007199254740992" } });
	fireEvent.click(save());
	await screen.findByText("请输入 0 至 9007199254740991 之间的整数");
	expect(apiPut).not.toHaveBeenCalled();

	fireEvent.change(input, { target: { value: "20000" } });
	fireEvent.click(save());
	await waitFor(() =>
		expect(apiPut).toHaveBeenCalledWith(
			"/admin/settings/general",
			expect.objectContaining({ overview_view_goal: 20000 }),
		),
	);
	await waitFor(() => expect(client.getQueryState(overview.queryKey)?.isInvalidated).toBe(true));
	await client.fetchQuery(overview);
	fireEvent.change(input, { target: { value: "" } });
	fireEvent.click(save());
	await waitFor(() =>
		expect(apiPut).toHaveBeenLastCalledWith(
			"/admin/settings/general",
			expect.objectContaining({ overview_view_goal: null }),
		),
	);
	await waitFor(() => expect(client.getQueryState(overview.queryKey)?.isInvalidated).toBe(true));
	page.unmount();
	client.clear();
});

it("基础设置支持回填、编辑、清空备案号并使公开站点配置失效", async () => {
	const initial: GeneralSettingsDTO = {
		site_name: "Violet",
		site_url: "https://xunrua.top",
		footer_text: "",
		icp_number: "京ICP备2025000001号",
		police_beian: "",
		posts_per_page: 10,
		home_footprint_enabled: true,
		home_footprint_aggregation_days: 7,
		comments_enabled: true,
		comments_moderation: false,
		tech_stack: "",
		custom_emoji_max_per_user: 0,
		overview_view_goal: null,
	};
	vi.mocked(apiGet).mockResolvedValue(initial);
	vi.mocked(apiPut).mockResolvedValueOnce({
		...initial,
		icp_number: "",
		police_beian: "京公网安备 11000002000001号",
	});

	const client = new QueryClient();
	await client.fetchQuery({
		queryKey: publicSettingsKeys.public(),
		queryFn: () => Promise.resolve({ icp_number: initial.icp_number, police_beian: "" }),
		staleTime: Infinity,
	});

	const Component = Route.options.component;
	if (!Component) throw new Error("基础设置路由缺少页面");
	const page = render(
		<QueryClientProvider client={client}>
			<Component />
		</QueryClientProvider>,
	);

	const icpInput = await screen.findByRole("textbox", { name: "ICP 备案号" });
	const policeInput = screen.getByRole("textbox", { name: "公安联网备案号" });
	await waitFor(() => expect(icpInput).toHaveProperty("value", "京ICP备2025000001号"));
	expect(policeInput).toHaveProperty("value", "");

	fireEvent.change(icpInput, { target: { value: "" } });
	fireEvent.change(policeInput, { target: { value: "京公网安备 11000002000001号" } });
	fireEvent.click(screen.getByRole("button", { name: "保存" }));

	await waitFor(() =>
		expect(apiPut).toHaveBeenLastCalledWith(
			"/admin/settings/general",
			expect.objectContaining({
				icp_number: "",
				police_beian: "京公网安备 11000002000001号",
			}),
		),
	);
	await waitFor(() =>
		expect(client.getQueryState(publicSettingsKeys.public())?.isInvalidated).toBe(true),
	);
	page.unmount();
	client.clear();
});
