import type { UserDTO } from "@entities/user/model/types";
import { authKeys } from "@features/auth/api/keys";
import { httpClient } from "@shared/api/http";
import { useSessionStore } from "@shared/api/session";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ThemeProvider } from "next-themes";
import { afterEach, expect, it } from "vitest";
import { AdminAccountMenu } from "../AdminAccountMenu";

const account: UserDTO = {
	id: "reader-id",
	username: "garden-reader",
	display_name: "林间",
	email: "reader@example.com",
	avatar_url: "",
	cover_url: "",
	bio: "",
	role: "reviewer",
	role_description: "只读审阅员",
	is_root: false,
	email_verified: true,
	is_active: true,
	created_at: "2026-11-30T00:00:00Z",
	has_password: true,
	google_bound: false,
	github_bound: false,
	permissions: ["admin:access"],
};

const originalAdapter = httpClient.defaults.adapter;
const themeKey = "admin-account-test-theme";

afterEach(() => {
	cleanup();
	httpClient.defaults.adapter = originalAdapter;
	useSessionStore.setState({ sessionActive: false });
	localStorage.removeItem(themeKey);
	document.documentElement.classList.remove("dark", "light");
});

function renderAccount() {
	const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	queryClient.setQueryData(authKeys.me(), account);
	useSessionStore.setState({ sessionActive: true });
	const root = createRootRoute();
	const router = createRouter({
		routeTree: root.addChildren([
			createRoute({
				getParentRoute: () => root,
				path: "/admin",
				component: AdminAccountMenu,
			}),
			createRoute({ getParentRoute: () => root, path: "/", component: () => <h1>前台</h1> }),
			createRoute({ getParentRoute: () => root, path: "/users/$username" }),
		]),
		history: createMemoryHistory({ initialEntries: ["/admin"] }),
	});
	render(
		<QueryClientProvider client={queryClient}>
			<ThemeProvider attribute="class" defaultTheme="system" storageKey={themeKey}>
				<RouterProvider router={router} />
			</ThemeProvider>
		</QueryClientProvider>,
	);
	return queryClient;
}

it("无头像的只读账号使用本人资料，外观选择写回全站，Esc 归还头像焦点", async () => {
	renderAccount();
	const trigger = await screen.findByRole("button", { name: /林间，当前会话在线，账户菜单/ });
	expect(within(trigger).getByText("林")).toBeTruthy();
	fireEvent.click(trigger);
	const menu = within(await screen.findByRole("dialog", { name: "账户菜单" }));
	expect(menu.getByText("Violet 后台 · 只读审阅员")).toBeTruthy();
	const profile = menu.getByRole("link", { name: "个人资料" });
	expect(profile.getAttribute("href")).toBe("/users/garden-reader");
	expect(document.activeElement).toBe(profile);
	expect(menu.getByRole("link", { name: "返回前台" }).getAttribute("href")).toBe("/");
	expect(menu.getByText("外观")).toBeTruthy();
	const appearance = menu.getByRole("radiogroup", { name: "外观切换" });
	for (const [label, stored] of [
		["暗黑", "dark"],
		["亮色", "light"],
		["跟随系统", "system"],
	]) {
		const option = within(appearance).getByRole("radio", { name: label });
		fireEvent.click(option);
		await waitFor(() => expect(option.getAttribute("aria-checked")).toBe("true"));
		expect(localStorage.getItem(themeKey)).toBe(stored);
	}
	fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
	await waitFor(() => expect(screen.queryByRole("dialog", { name: "账户菜单" })).toBeNull());
	expect(document.activeElement).toBe(trigger);
});

it("退出登录通过认证写接口清除当前身份后离开后台", async () => {
	const requests: string[] = [];
	httpClient.defaults.adapter = async (config) => {
		requests.push(`${config.method} ${config.url}`);
		return { config, status: 200, statusText: "OK", headers: {}, data: { data: null } };
	};
	const queryClient = renderAccount();
	fireEvent.click(await screen.findByRole("button", { name: /账户菜单/ }));
	fireEvent.click(screen.getByRole("button", { name: "退出登录" }));
	await screen.findByRole("heading", { name: "前台" });
	expect(requests).toEqual(["post /auth/logout"]);
	expect(queryClient.getQueryData(authKeys.me())).toBeNull();
	expect(useSessionStore.getState().sessionActive).toBe(false);
});
