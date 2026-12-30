import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const settings = vi.hoisted(() => ({
	data: { hide_online: false } as { hide_online: boolean } | undefined,
	isError: false,
	refetch: vi.fn(),
}));
const update = vi.hoisted(() => ({ mutate: vi.fn(), isPending: false }));
const push = vi.hoisted(() => ({
	enabled: true,
	supported: true,
	subscribed: false,
	busy: false,
	enable: vi.fn(),
	disable: vi.fn(),
	updatePreview: vi.fn(),
}));
const saveFederation = vi.hoisted(() => vi.fn());
const federation = {
	address: "me@violet.example",
	allow_federated_dm: false,
	share_read_receipts: true,
	share_presence: true,
};

vi.mock("../../api/queries", () => ({
	useChatSettings: () => settings,
	useUpdateChatSettings: () => update,
}));
vi.mock("../../hooks/useChatPushNotifications", () => ({ useChatPushNotifications: () => push }));
vi.mock("../../api/federation", () => ({
	federationSettingsKey: ["federation"],
	fetchFederationSettings: async () => federation,
	updateFederationSettings: saveFederation,
}));

import { MySettings } from "../MySettings";

function open() {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MySettings user={{ id: "me", username: "me", display_name: "我", avatar_url: "" }} />
		</QueryClientProvider>,
	);
	fireEvent.click(screen.getByRole("button", { name: "我的聊天设置" }));
}

afterEach(() => {
	cleanup();
	settings.data = { hide_online: false };
	settings.isError = false;
	push.subscribed = false;
	vi.clearAllMocks();
});

it("隐身和浏览器通知点了就生效，开了通知才问要不要带内容", () => {
	open();
	fireEvent.click(screen.getByRole("switch", { name: "隐身" }));
	expect(update.mutate).toHaveBeenCalledWith({ hide_online: true });
	expect(screen.queryByRole("switch", { name: "通知里带上消息内容" })).toBeNull();
	fireEvent.click(screen.getByRole("switch", { name: "浏览器通知" }));
	expect(push.enable).toHaveBeenCalledWith(false);
});

it("已经开着通知时可以改成带上内容", () => {
	push.subscribed = true;
	open();
	fireEvent.click(screen.getByRole("switch", { name: "通知里带上消息内容" }));
	expect(push.updatePreview).toHaveBeenCalledWith(true);
});

it("隐身状态没读到时不冒充在线可见", () => {
	settings.data = undefined;
	settings.isError = true;
	open();
	expect(screen.queryByRole("switch", { name: "隐身" })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "再试一次" }));
	expect(settings.refetch).toHaveBeenCalledOnce();
});

it("第二页给出跨站地址，隐身时不能开在线状态", async () => {
	settings.data = { hide_online: true };
	saveFederation.mockResolvedValue({ ...federation, allow_federated_dm: true });
	open();
	fireEvent.click(await screen.findByRole("button", { name: "我的跨站地址" }));
	expect(
		await screen.findByRole("button", { name: "复制跨站地址 me@violet.example" }),
	).toBeTruthy();
	const presence = screen.getByRole("switch", { name: "告诉别的站点我在不在线" });
	expect((presence as HTMLButtonElement).disabled).toBe(true);
	fireEvent.click(screen.getByRole("switch", { name: "一起在群里的人能私聊我" }));
	await waitFor(() => expect(saveFederation).toHaveBeenCalled());
	expect(saveFederation.mock.calls[0][0]).toEqual({ allow_federated_dm: true });
});
