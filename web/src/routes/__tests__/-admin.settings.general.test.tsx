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

it("站点信息支持回填、编辑、清空备案号并使公开站点配置失效", async () => {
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
	if (!Component) throw new Error("站点信息路由缺少页面");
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
	const body = vi.mocked(apiPut).mock.calls.at(-1)?.[1] as Record<string, unknown>;
	expect(body).not.toHaveProperty("posts_per_page");
	expect(body).not.toHaveProperty("comments_enabled");
	await waitFor(() =>
		expect(client.getQueryState(publicSettingsKeys.public())?.isInvalidated).toBe(true),
	);
	page.unmount();
	client.clear();
});
