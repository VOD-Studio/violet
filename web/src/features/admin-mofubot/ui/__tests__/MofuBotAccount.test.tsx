import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MofuBotAccount } from "../MofuBotAccount";

const mocks = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
vi.mock("@shared/api/request", () => ({
	apiGet: mocks.get,
	apiPatch: mocks.patch,
	apiPost: vi.fn(),
}));
vi.mock("@entities/media/ui/AvatarPicker", () => ({
	AvatarPicker: ({ onChange }: { onChange: (file: { id: string } | null) => void }) => (
		<button type="button" onClick={() => onChange(null)}>
			清除头像
		</button>
	),
}));

const account = {
	username: "mofu",
	name: "Mofu",
	description: "",
	avatar_url: "",
	enabled: true,
	federation_address: "",
};

beforeEach(() => {
	mocks.get.mockResolvedValue(account);
	mocks.patch.mockImplementation(async (_: string, patch: object) => ({ ...account, ...patch }));
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MofuBotAccount />
		</QueryClientProvider>,
	);
});

afterEach(() => {
	cleanup();
	mocks.get.mockReset();
	mocks.patch.mockReset();
});

it("离开输入框时保存改过的资料，空昵称和 Esc 恢复原文", async () => {
	const name = (await screen.findByLabelText("昵称")) as HTMLInputElement;
	fireEvent.change(name, { target: { value: "  " } });
	fireEvent.blur(name);
	expect(name.value).toBe("Mofu");
	name.focus();
	fireEvent.change(name, { target: { value: "别的名字" } });
	fireEvent.keyDown(name, { key: "Escape" });
	expect(name.value).toBe("Mofu");
	expect(mocks.patch).not.toHaveBeenCalled();

	fireEvent.change(name, { target: { value: " 小团子 " } });
	fireEvent.blur(name);
	await waitFor(() =>
		expect(mocks.patch).toHaveBeenCalledExactlyOnceWith("/admin/mofubot/account", {
			name: "小团子",
		}),
	);
	await waitFor(() => expect(screen.getByDisplayValue("小团子")).toBeTruthy());
});

it("可以停用账号与清除头像", async () => {
	fireEvent.click(await screen.findByRole("switch", { name: "参与聊天" }));
	await waitFor(() =>
		expect(mocks.patch).toHaveBeenCalledWith("/admin/mofubot/account", { enabled: false }),
	);
	fireEvent.click(screen.getByRole("button", { name: "清除头像" }));
	await waitFor(() =>
		expect(mocks.patch).toHaveBeenCalledWith("/admin/mofubot/account", { avatar_id: "" }),
	);
});
