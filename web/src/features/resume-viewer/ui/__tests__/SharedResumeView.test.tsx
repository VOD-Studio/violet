import { fetchSharedResume, verifySharedResumePasscode } from "@entities/resume/api/client";
import { ApiError } from "@shared/api/error";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SharedResumeView } from "../SharedResumeView";

vi.mock("@entities/resume/api/client", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@entities/resume/api/client")>();
	return {
		...actual,
		fetchSharedResume: vi.fn(),
		verifySharedResumePasscode: vi.fn(),
	};
});

function renderGate(token = "share-tok") {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
	});
	const view = render(
		<QueryClientProvider client={client}>
			<SharedResumeView token={token} />
		</QueryClientProvider>,
	);
	return { ...view, client };
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(fetchSharedResume).mockResolvedValue({
		label: "私密分享",
		requires_passcode: true,
		expires_at: null,
		allow_pdf: false,
		resume: null,
	});
});

afterEach(() => {
	cleanup();
});

describe("SharedResumeView 访问码门禁", () => {
	it("默认渲染 6 位 InputOTP 并在填满后提交校验", async () => {
		vi.mocked(verifySharedResumePasscode).mockResolvedValue({ verified: true });
		const { client } = renderGate("tok-otp");

		const firstSlot = await screen.findByRole("textbox", { name: "第 1 位" });
		expect(screen.getAllByRole("textbox")).toHaveLength(6);

		fireEvent.paste(firstSlot, { clipboardData: { getData: () => "123456" } });

		await waitFor(() =>
			expect(verifySharedResumePasscode).toHaveBeenCalledWith("tok-otp", "123456"),
		);
		client.clear();
	});

	it("普通输入模式复用 Input 内置密码显隐钮，校验失败时状态图标与显隐钮同容器并排", async () => {
		vi.mocked(verifySharedResumePasscode).mockRejectedValueOnce(
			new ApiError({ error: "INVALID_PASSCODE", message: "访问码错误", status: 401 }),
		);
		const { client } = renderGate("tok-text");

		fireEvent.click(await screen.findByRole("button", { name: /切换普通输入/ }));

		const input = screen.getByLabelText("分享链接访问码") as HTMLInputElement;
		expect(input.type).toBe("password");

		const toggleButtons = screen.getAllByRole("button", { name: "显示访问码" });
		expect(toggleButtons).toHaveLength(1);
		const toggle = toggleButtons[0];
		expect(toggle.getAttribute("aria-pressed")).toBe("false");

		fireEvent.change(input, { target: { value: "wrong-code" } });
		fireEvent.click(toggle);
		expect(input.type).toBe("text");
		expect(toggle.getAttribute("aria-pressed")).toBe("true");

		fireEvent.click(screen.getByRole("button", { name: "查看简历" }));

		expect((await screen.findByRole("alert")).textContent).toBe("访问码错误，请核对后重试");
		expect(input.getAttribute("aria-invalid")).toBe("true");

		const control = input.closest(".v-input-control");
		expect(control).not.toBeNull();
		const status = control?.querySelector('.v-input-control__status[data-status="invalid"]');
		const actions = control?.querySelectorAll(".v-input-control__action");
		expect(status).not.toBeNull();
		expect(actions).toHaveLength(1);
		expect(screen.getAllByRole("button", { name: "显示访问码" })).toHaveLength(1);
		expect(toggle.parentElement).toBe(status?.parentElement);

		client.clear();
	});
});
