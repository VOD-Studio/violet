import { apiPost } from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route as RegisterRoute } from "../register";

const state = vi.hoisted(() => ({
	search: {} as Record<string, string>,
	settings: { registration_invite_only: false } as Record<string, unknown>,
	preview: undefined as unknown,
	previewError: false,
	refetch: vi.fn(),
}));

vi.mock("@tanstack/react-router", async () => ({
	...(await vi.importActual("@tanstack/react-router")),
	useNavigate: () => vi.fn(),
	useSearch: () => state.search,
	Link: ({ children }: { children: ReactNode }) => <a href="/login">{children}</a>,
}));
vi.mock("@features/auth/api/queries", () => ({
	useCsrfToken: () => "csrf",
	useInvitePreview: (token?: string) =>
		token
			? {
					data: state.preview,
					isPending: !state.previewError && state.preview === undefined,
					isError: state.previewError,
					refetch: state.refetch,
				}
			: { isPending: true, isError: false, refetch: state.refetch },
	clearAuthCache: vi.fn(),
}));
vi.mock("@features/settings/api/queries", () => ({
	useSettings: () => ({ data: state.settings }),
}));
vi.mock("@features/auth/ui/AuthPageLayout", () => ({
	AuthPageLayout: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@shared/api/request", () => ({
	apiPost: vi.fn(),
	apiGet: vi.fn(),
	apiPatch: vi.fn(),
	apiDelete: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let queryClient: QueryClient;
beforeEach(() => {
	vi.clearAllMocks();
	window.sessionStorage.clear();
	state.search = {};
	state.settings = { registration_invite_only: false };
	state.preview = undefined;
	state.previewError = false;
	queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
});
afterEach(() => {
	cleanup();
	queryClient.clear();
});

function renderPage() {
	const Component = RegisterRoute.options.component as ComponentType;
	return render(
		<QueryClientProvider client={queryClient}>
			<Component />
		</QueryClientProvider>,
	);
}

function fillAndSubmit() {
	fireEvent.change(screen.getByLabelText("邮箱"), { target: { value: "reader@example.com" } });
	fireEvent.change(screen.getByLabelText("用户名"), { target: { value: "reader" } });
	fireEvent.change(screen.getByLabelText("密码"), { target: { value: "password-123" } });
	fireEvent.change(screen.getByLabelText("再写一遍密码"), { target: { value: "password-123" } });
	fireEvent.click(screen.getByRole("button", { name: "下一步" }));
}

describe("注册页邀请链接", () => {
	it("有效邀请说明角色、随注册提交并暂存给第三方登录", async () => {
		state.search = { invite: "TOKEN123" };
		state.preview = { valid: true, role: "author", expires_at: "2026-12-26T00:00:00Z" };
		vi.mocked(apiPost).mockResolvedValue({ registration_token: "r1" });
		renderPage();

		expect(screen.getByText("你是被邀请来的，验证邮箱后身份是作者。")).toBeTruthy();
		expect(window.sessionStorage.getItem("violet:pending-invite")).toBe("TOKEN123");

		fillAndSubmit();
		await waitFor(() =>
			expect(apiPost).toHaveBeenCalledWith(
				"/auth/register",
				expect.objectContaining({ invite_token: "TOKEN123" }),
				expect.anything(),
			),
		);
	});

	it("仅限邀请时失效的链接写明原因且不给表单", () => {
		state.search = { invite: "OLD" };
		state.settings = { registration_invite_only: true };
		state.preview = { valid: false, reason: "邀请链接已过期" };
		window.sessionStorage.setItem("violet:pending-invite", "OLD");
		renderPage();

		expect(screen.getByText("邀请链接已过期，不能用它注册了。找站长要一个新的。")).toBeTruthy();
		expect(screen.queryByLabelText("邮箱")).toBeNull();
		expect(window.sessionStorage.getItem("violet:pending-invite")).toBeNull();
	});

	it("开放注册时失效的链接仍可直接注册，不带邀请令牌", async () => {
		state.search = { invite: "USED" };
		state.preview = { valid: false, reason: "邀请链接的使用次数已用完" };
		vi.mocked(apiPost).mockResolvedValue({});
		renderPage();

		expect(screen.getByText("你仍可以直接注册，注册后是读者。")).toBeTruthy();
		fillAndSubmit();
		await waitFor(() => expect(apiPost).toHaveBeenCalled());
		const body = vi.mocked(apiPost).mock.calls[0][1] as Record<string, unknown>;
		expect(body.invite_token).toBeUndefined();
	});

	it("仅限邀请且没有邀请时提示用邀请链接", () => {
		state.settings = { registration_invite_only: true };
		renderPage();
		expect(screen.getByText("手上有邀请链接的话，从链接点进来就能注册。")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "下一步" })).toBeNull();
	});

	it("开放注册且没有邀请时照常显示表单，不加提示", () => {
		renderPage();
		expect(screen.getByRole("button", { name: "下一步" })).toBeTruthy();
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("邀请还在核对时不能提交，免得注册成没有邀请角色的读者", () => {
		state.search = { invite: "TOKEN123" };
		renderPage();
		expect(
			window.sessionStorage.getItem("violet:pending-invite"),
			"核对完成前就暂存，去登录页改用第三方登录也带着邀请",
		).toBe("TOKEN123");
		const button = screen.getByRole("button", {
			name: "正在核对邀请…",
		}) as HTMLButtonElement;
		expect(button.disabled).toBe(true);
	});

	it("核对请求失败时提示可重试，仍可注册并带上邀请交给服务端核对", async () => {
		state.search = { invite: "TOKEN123" };
		state.settings = { registration_invite_only: true };
		state.previewError = true;
		vi.mocked(apiPost).mockResolvedValue({ registration_token: "r1" });
		renderPage();

		expect(screen.getByText(/这个邀请暂时没能核对/)).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "再核对一次" }));
		expect(state.refetch).toHaveBeenCalled();

		fillAndSubmit();
		await waitFor(() =>
			expect(apiPost).toHaveBeenCalledWith(
				"/auth/register",
				expect.objectContaining({ invite_token: "TOKEN123" }),
				expect.anything(),
			),
		);
	});
});
