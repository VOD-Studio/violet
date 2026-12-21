import { httpClient } from "@shared/api/http";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getAdminSections, resolveAdminPage } from "../../model/navigation";
import { useAdminSidebarStore } from "../../model/sidebar-store";
import { AdminSidebar } from "../AdminSidebar";

const originalAdapter = httpClient.defaults.adapter;
const originalMatchMedia = window.matchMedia;

function mockDesktopMedia(matches: boolean) {
	window.matchMedia = vi.fn().mockImplementation((query: string) => ({
		matches,
		media: query,
		onchange: null,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
		addListener: vi.fn(),
		removeListener: vi.fn(),
		dispatchEvent: vi.fn(),
	}));
}

function renderSidebar(pathname: string) {
	httpClient.defaults.adapter = async (config) => ({
		config,
		status: 200,
		statusText: "OK",
		headers: {},
		data: { data: { pending: {}, counts: {} } },
	});
	const permissions = ["*"];
	const sections = getAdminSections(permissions);
	const page = resolveAdminPage(pathname);
	if (!page) throw new Error(`未匹配的后台路径: ${pathname}`);

	const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const root = createRootRoute();
	const router = createRouter({
		routeTree: root.addChildren([
			createRoute({
				getParentRoute: () => root,
				path: pathname,
				component: () => (
					<AdminSidebar
						sections={sections}
						page={page}
						pathname={pathname}
						permissions={permissions}
						userId="admin-1"
						account={<button type="button">账户</button>}
					/>
				),
			}),
			createRoute({ getParentRoute: () => root, path: "/", component: () => <h1>前台</h1> }),
		]),
		history: createMemoryHistory({ initialEntries: [pathname] }),
	});

	render(
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router} />
		</QueryClientProvider>,
	);
}

afterEach(() => {
	cleanup();
	httpClient.defaults.adapter = originalAdapter;
	window.matchMedia = originalMatchMedia;
	useAdminSidebarStore.setState({ collapsed: false });
});

describe("后台分区轨底部入口", () => {
	it("桌面展开与收起态下分区轨底部始终常驻返回前台链接", async () => {
		mockDesktopMedia(true);
		renderSidebar("/admin/posts");

		const rail = await screen.findByRole("navigation", { name: "后台分区" });
		const homeLink = within(rail).getByRole("link", { name: "返回前台" });
		expect(homeLink.getAttribute("href")).toBe("/");
		expect(within(rail).queryByRole("button", { name: "展开侧边栏" })).toBeNull();

		fireEvent.click(screen.getByRole("button", { name: "收起侧边栏" }));

		expect(within(rail).getByRole("button", { name: "展开侧边栏" })).toBeTruthy();
		expect(within(rail).getByRole("link", { name: "返回前台" }).getAttribute("href")).toBe("/");
	});

	it("全屏编辑器页分区轨底部依然可直接返回前台", async () => {
		mockDesktopMedia(true);
		renderSidebar("/admin/posts/new");

		const rail = await screen.findByRole("navigation", { name: "后台分区" });
		const homeLink = within(rail).getByRole("link", { name: "返回前台" });
		expect(homeLink.getAttribute("href")).toBe("/");
		expect(within(rail).getByRole("button", { name: "展开侧边栏" })).toBeTruthy();
	});
});
