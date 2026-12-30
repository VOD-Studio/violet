import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MofuPage } from "./MofuPage";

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

vi.mock("@features/auth/hooks/usePermissions", () => ({ useHasPermission: () => true }));
vi.mock("./MofuPreview", () => ({
	MofuPreview: ({ name, enabled }: { name: string; enabled: boolean }) => (
		<output>{`${name} ${enabled ? "会回" : "在休息"}`}</output>
	),
}));
vi.mock("./ChatAdminPage", () => ({
	SHEET: "",
	AdminNote: () => null,
	ChatAdminPage: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const account = {
	username: "mofu",
	name: "Mofu",
	description: "",
	avatar_url: "",
	enabled: true,
	show_thinking: true,
	thinking_default_expanded: false,
	federation_address: "",
};

beforeEach(() => {
	mocks.get.mockImplementation(async (path: string) => {
		if (path === "/mofubot") return { site_id: "s", script_url: "/mofubot/widget.js" };
		return path === "/admin/mofubot" ? { chat_configured: true, site_model: "" } : account;
	});
	mocks.patch.mockImplementation(async (_: string, patch: object) => ({ ...account, ...patch }));
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MofuPage />
		</QueryClientProvider>,
	);
});

afterEach(() => {
	cleanup();
	mocks.get.mockReset();
	mocks.patch.mockReset();
});

it("改过资料才出现保存，预览跟着换，不改了就恢复原文", async () => {
	const name = await screen.findByLabelText("昵称");
	expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
	fireEvent.change(name, { target: { value: "别的名字" } });
	expect(screen.getByText("别的名字 会回")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "不改了" }));
	expect(name).toHaveProperty("value", "Mofu");

	fireEvent.change(name, { target: { value: "  " } });
	fireEvent.click(screen.getByRole("button", { name: "保存" }));
	expect(screen.getByRole("alert").textContent).toBe("昵称不能空着");
	expect(mocks.patch).not.toHaveBeenCalled();

	fireEvent.change(name, { target: { value: " 小团子 " } });
	fireEvent.click(screen.getByRole("button", { name: "保存" }));
	await waitFor(() =>
		expect(mocks.patch).toHaveBeenCalledExactlyOnceWith("/admin/mofubot/account", {
			name: "小团子",
			description: "",
		}),
	);
	await waitFor(() => expect(name).toHaveProperty("value", "小团子"));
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

it("可以改思考过程怎样展示，不给人看时不能再设默认展开", async () => {
	fireEvent.click(await screen.findByRole("switch", { name: "默认展开" }));
	await waitFor(() =>
		expect(mocks.patch).toHaveBeenCalledWith("/admin/mofubot/account", {
			thinking_default_expanded: true,
		}),
	);
	await waitFor(() =>
		expect(screen.getByRole("switch", { name: "给人看思考内容" })).toHaveProperty(
			"disabled",
			false,
		),
	);
	fireEvent.click(screen.getByRole("switch", { name: "给人看思考内容" }));
	await waitFor(() =>
		expect(mocks.patch).toHaveBeenCalledWith("/admin/mofubot/account", {
			show_thinking: false,
		}),
	);
	await waitFor(() =>
		expect(screen.getByRole("switch", { name: "默认展开" })).toHaveProperty("disabled", true),
	);
});
