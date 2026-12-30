import { apiDelete, apiGet, apiPost } from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FederationPage } from "./FederationPage";

const access = vi.hoisted(() => ({ manage: true }));
vi.mock("@shared/api/request", () => ({
	apiGet: vi.fn(),
	apiPost: vi.fn(),
	apiPatch: vi.fn(),
	apiPut: vi.fn(),
	apiGetPaged: vi.fn(),
	apiDelete: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@features/auth/hooks/usePermissions", () => ({ useHasPermission: () => access.manage }));
vi.mock("./ChatAdminPage", () => ({
	SHEET: "",
	AdminNote: ({ title }: { title: string }) => <div>{title}</div>,
	ChatAdminPage: ({ action, children }: { action?: ReactNode; children: ReactNode }) => (
		<div>
			{action}
			{children}
		</div>
	),
}));

let enabled = true;

beforeEach(() => {
	vi.clearAllMocks();
	access.manage = true;
	enabled = true;
	vi.mocked(apiGet).mockImplementation(async (path) =>
		String(path).includes("peers")
			? {
					enabled,
					items: enabled
						? [
								{
									domain: "a.example",
									endpoint: "https://a.example",
									allow_insecure_http: false,
									blocked: false,
								},
							]
						: [],
				}
			: { address: "@me@our.example" },
	);
	vi.mocked(apiPost).mockResolvedValue({});
	vi.mocked(apiDelete).mockResolvedValue({});
});
afterEach(cleanup);

function mount() {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<FederationPage />
		</QueryClientProvider>,
	);
}

it("添加站点时挡住重复的域名和没打开开关的不加密地址", async () => {
	mount();
	fireEvent.click(await screen.findByRole("button", { name: "添加站点" }));
	expect(await screen.findByRole("button", { name: "复制本站域名 our.example" })).toBeTruthy();
	const domain = screen.getByLabelText("站点域名");
	const endpoint = screen.getByLabelText("服务地址");
	const submit = () => fireEvent.click(screen.getByRole("button", { name: "加上" }));
	const type = (field: HTMLElement, value: string) =>
		fireEvent.change(field, { target: { value } });

	type(domain, "https://b.example");
	submit();
	expect(screen.getByRole("alert").textContent).toContain("只写域名");
	type(domain, "A.example");
	submit();
	expect(screen.getByRole("alert").textContent).toBe("这个站点已经在名单里了");
	type(domain, "b.example");
	type(endpoint, "http://b.example");
	submit();
	expect(screen.getByRole("alert").textContent).toContain("先打开下面的开关");
	expect(apiPost).not.toHaveBeenCalled();

	fireEvent.click(screen.getByRole("switch", { name: /不加密/ }));
	submit();
	await waitFor(() =>
		expect(vi.mocked(apiPost).mock.calls[0][1]).toEqual({
			domain: "b.example",
			endpoint: "http://b.example",
			allow_insecure_http: true,
		}),
	);
});

it("移除前说明后果", async () => {
	mount();
	fireEvent.click(await screen.findByRole("button", { name: "编辑 a.example" }));
	fireEvent.click(screen.getByRole("button", { name: "移除" }));
	expect(screen.getByRole("alert").textContent).toContain("跨站群会停下来");
	expect(apiDelete).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "移除" }));
	await waitFor(() => expect(apiDelete).toHaveBeenCalledOnce());
});

it("没有管理权限时只能看，没装服务时直接说明", async () => {
	access.manage = false;
	mount();
	await screen.findByText("a.example");
	expect(screen.queryByRole("button")).toBeNull();
	cleanup();
	enabled = false;
	mount();
	await screen.findByText("跨站还没开");
});
