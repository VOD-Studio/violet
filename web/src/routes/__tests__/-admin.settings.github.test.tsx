import type { GithubSettingsDTO } from "@features/admin-settings/model/types";
import { apiGet, apiPut } from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "../admin.settings.github";

let canUpdate = true;
vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: (code: string) => (code === "settings:update" ? canUpdate : true),
	useHasAnyPermission: () => true,
	useHasAllPermissions: () => true,
}));
vi.mock("@shared/api/request", () => ({ apiGet: vi.fn(), apiPut: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const saved: GithubSettingsDTO = {
	github_username: "violet",
	github_token_set: true,
	releases_repo: "violet",
};

function renderPage() {
	const Component = Route.options.component;
	if (!Component) throw new Error("GitHub 设置路由缺少页面");
	return render(
		<QueryClientProvider client={new QueryClient()}>
			<Component />
		</QueryClientProvider>,
	);
}

describe("/admin/settings/github 凭据不回显", () => {
	beforeEach(() => {
		canUpdate = true;
		vi.mocked(apiGet).mockReset().mockResolvedValue(saved);
		vi.mocked(apiPut).mockReset().mockResolvedValue(saved);
	});
	afterEach(cleanup);

	it("只显示已配置状态，留空保存不改 Token", async () => {
		renderPage();
		await waitFor(() =>
			expect(screen.getByLabelText("GitHub 用户名")).toHaveProperty("value", "violet"),
		);
		expect(screen.getByLabelText("Token")).toHaveProperty("readOnly", true);
		expect(screen.getByLabelText("Token")).toHaveProperty("value", "••••••••");
		expect(screen.getByText(/已配置，出于安全不显示原值/)).toBeTruthy();
		expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
		fireEvent.change(screen.getByLabelText("GitHub 用户名"), { target: { value: "violet2" } });
		expect(screen.getByText("有 1 项改动还没保存")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() => expect(apiPut).toHaveBeenCalled());
		expect(vi.mocked(apiPut).mock.calls[0][1]).toEqual({
			github_username: "violet2",
			releases_repo: "violet",
		});
	});

	it("填入新值时替换，打开清除时保存为空", async () => {
		renderPage();
		await waitFor(() =>
			expect(screen.getByLabelText("GitHub 用户名")).toHaveProperty("value", "violet"),
		);
		fireEvent.click(screen.getByRole("button", { name: "更换" }));
		fireEvent.change(screen.getByLabelText("Token"), { target: { value: " ghp_new " } });
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() =>
			expect(vi.mocked(apiPut).mock.calls[0][1]).toMatchObject({ github_token: "ghp_new" }),
		);

		fireEvent.click(await screen.findByRole("button", { name: "清除Token" }));
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() =>
			expect(vi.mocked(apiPut).mock.calls[1][1]).toMatchObject({ github_token: "" }),
		);
	});

	it("保存失败时保留刚输入的内容", async () => {
		vi.mocked(apiPut).mockRejectedValue(new Error("网络错误"));
		renderPage();
		const username = await screen.findByLabelText("GitHub 用户名");
		await waitFor(() => expect(username).toHaveProperty("value", "violet"));
		fireEvent.change(username, { target: { value: "violet-next" } });
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() => expect(apiPut).toHaveBeenCalled());
		expect(username).toHaveProperty("value", "violet-next");
	});

	it("放弃改动回到已保存的值，保存条随之消失", async () => {
		renderPage();
		const username = await screen.findByLabelText("GitHub 用户名");
		await waitFor(() => expect(username).toHaveProperty("value", "violet"));
		fireEvent.change(username, { target: { value: "other" } });
		fireEvent.click(screen.getByRole("button", { name: "放弃" }));
		await waitFor(() => expect(username).toHaveProperty("value", "violet"));
		expect(screen.queryByRole("region", { name: "未保存的改动" })).toBeNull();
		expect(apiPut).not.toHaveBeenCalled();
	});

	it("只有读取权限时说明原因，表单不可编辑", async () => {
		canUpdate = false;
		renderPage();
		await screen.findByText("你可以查看这些设置，但没有修改权限。");
		expect(screen.getByLabelText("GitHub 用户名").matches(":disabled")).toBe(true);
		expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
	});
});
