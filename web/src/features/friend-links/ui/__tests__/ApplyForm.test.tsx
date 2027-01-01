import { ApiError } from "@shared/api/error";
import { apiPost } from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExchangeSection } from "../ExchangeSection";

vi.mock("@features/auth/api/queries", () => ({ useCsrfToken: () => "csrf" }));
vi.mock("@shared/api/request", () => ({ apiPost: vi.fn(), apiGetPaged: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

let queryClient: QueryClient;
beforeEach(() => {
	vi.resetAllMocks();
	queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false, gcTime: Infinity },
			mutations: { retry: false, gcTime: Infinity },
		},
	});
});
afterEach(() => {
	cleanup();
	queryClient.clear();
});

function renderApplication(isLoggedIn = false) {
	return render(
		<QueryClientProvider client={queryClient}>
			<ExchangeSection
				settingsFailed={false}
				applicant={isLoggedIn ? { username: "reader" } : undefined}
			/>
		</QueryClientProvider>,
	);
}

function fillSite() {
	fireEvent.change(screen.getByRole("textbox", { name: "站名" }), {
		target: { value: "读者博客" },
	});
	fireEvent.change(screen.getByRole("textbox", { name: "地址" }), {
		target: { value: "https://reader.example" },
	});
	fireEvent.change(screen.getByRole("textbox", { name: "RSS 地址" }), {
		target: { value: "https://reader.example/feed.xml" },
	});
}

describe("友链申请", () => {
	it("未验证的匿名申请不能提交，光标去第一处要改的地方，写过的还在", () => {
		renderApplication();
		fillSite();
		fireEvent.submit(screen.getByRole("form", { name: "说说你的站" }));
		expect(screen.getByText("邮箱不对")).toBeTruthy();
		expect(screen.getByText("先点「发给我」，再填收到的 6 位数")).toBeTruthy();
		expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "邮箱" }));
		expect(apiPost).not.toHaveBeenCalled();
		expect((screen.getByRole("textbox", { name: "RSS 地址" }) as HTMLInputElement).value).toBe(
			"https://reader.example/feed.xml",
		);
	});

	it("没让发过验证码时，填满 6 位也不能提交", () => {
		renderApplication();
		fillSite();
		fireEvent.change(screen.getByRole("textbox", { name: "邮箱" }), {
			target: { value: "reader@example.com" },
		});
		const code = screen.getByRole("textbox", { name: "邮箱里的 6 位数" });
		fireEvent.change(code, { target: { value: "123456" } });
		fireEvent.submit(screen.getByRole("form", { name: "说说你的站" }));
		expect(screen.getByText("先点「发给我」，再填收到的 6 位数")).toBeTruthy();
		expect(document.activeElement).toBe(code);
		expect(apiPost).not.toHaveBeenCalled();
	});

	it("发送失败可立即重试，换邮箱后丢弃旧发送结果", async () => {
		const oldRequest = Promise.withResolvers<null>();
		vi.mocked(apiPost).mockReturnValueOnce(oldRequest.promise);
		renderApplication();
		const email = screen.getByRole("textbox", { name: "邮箱" });
		fireEvent.change(email, { target: { value: "old@example.com" } });
		fireEvent.click(screen.getByRole("button", { name: "发给我" }));
		fireEvent.change(email, { target: { value: "new@example.com" } });
		await act(async () => oldRequest.resolve(null));
		expect(screen.queryByText("发过去了，去邮箱看看")).toBeNull();
		vi.mocked(apiPost).mockRejectedValueOnce(ApiError.network()).mockResolvedValueOnce(null);
		const send = screen.getByRole("button", { name: "发给我" });
		fireEvent.click(send);
		await waitFor(() => expect((send as HTMLButtonElement).disabled).toBe(false));
		fireEvent.click(send);
		await screen.findByText("发过去了，去邮箱看看");
		expect(apiPost).toHaveBeenLastCalledWith("/friend-links/code", {
			email: "new@example.com",
		});
	});

	it("验证码被拒后光标回到验证码，写过的都还在", async () => {
		vi.mocked(apiPost).mockImplementation((path) =>
			path === "/friend-links"
				? Promise.reject(
						new ApiError({
							error: "BAD_REQUEST",
							status: 400,
							message: "验证码错误或已过期",
						}),
					)
				: Promise.resolve(null),
		);
		renderApplication();
		fillSite();
		fireEvent.change(screen.getByRole("textbox", { name: "邮箱" }), {
			target: { value: "reader@example.com" },
		});
		fireEvent.click(screen.getByRole("button", { name: "发给我" }));
		await screen.findByText("发过去了，去邮箱看看");
		const code = screen.getByRole("textbox", { name: "邮箱里的 6 位数" });
		fireEvent.change(code, { target: { value: "482 951" } });
		fireEvent.submit(screen.getByRole("form", { name: "说说你的站" }));
		await screen.findByText("验证码错误或已过期");
		expect(code.getAttribute("aria-invalid")).toBe("true");
		expect(document.activeElement).toBe(code);
		expect((screen.getByRole("textbox", { name: "RSS 地址" }) as HTMLInputElement).value).toBe(
			"https://reader.example/feed.xml",
		);
		expect(apiPost).toHaveBeenCalledWith("/friend-links", {
			name: "读者博客",
			url: "https://reader.example",
			avatar_url: "",
			description: "",
			rss_url: "https://reader.example/feed.xml",
			owner_name: "",
			linkback_url: "",
			contact_email: "reader@example.com",
			code: "482951",
		});
	});

	it("登录申请跳过验证码，送出后说明结果去哪看，可以再申请一个", async () => {
		vi.mocked(apiPost).mockResolvedValueOnce(null);
		renderApplication(true);
		fillSite();
		expect(screen.queryByRole("button", { name: "发给我" })).toBeNull();
		fireEvent.submit(screen.getByRole("form", { name: "说说你的站" }));
		await screen.findByText("申请送出去了");
		expect(apiPost).toHaveBeenCalledWith(
			"/friend-links",
			expect.objectContaining({
				rss_url: "https://reader.example/feed.xml",
				code: undefined,
				contact_email: "",
			}),
		);
		fireEvent.click(screen.getByRole("button", { name: "再申请一个" }));
		expect((screen.getByRole("textbox", { name: "站名" }) as HTMLInputElement).value).toBe("");
	});

	it("地址没写全时说明怎么写，旁边的样子跟着变", () => {
		renderApplication(true);
		const url = screen.getByRole("textbox", { name: "地址" });
		fireEvent.change(screen.getByRole("textbox", { name: "站名" }), {
			target: { value: "读者博客" },
		});
		fireEvent.change(url, { target: { value: "reader.example" } });
		fireEvent.blur(url);
		expect(screen.getByText("要以 https:// 开头的完整地址")).toBeTruthy();
		expect(screen.getByText("读者博客")).toBeTruthy();
	});
});
