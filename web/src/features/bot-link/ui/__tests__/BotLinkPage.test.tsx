import type { MofuBotLinkChannel } from "@entities/mofubot/api/links";
import { authKeys } from "@features/auth/api/keys";
import * as request from "@shared/api/request";
import { useSessionStore } from "@shared/api/session";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BotLinkPage } from "../BotLinkPage";

vi.mock("@tanstack/react-router", () => ({
	useHydrated: () => true,
	Link: ({ children, search }: { children: ReactNode; search?: { channel: string } }) => (
		<a href={`/link-account?channel=${search?.channel}`}>{children}</a>
	),
}));

const telegram: MofuBotLinkChannel = {
	id: "pf_1",
	kind: "telegram",
	platform: "Telegram",
	name: "大肥鱼",
	avatar: "",
	available: true,
	links: [],
};
const qq = { ...telegram, id: "pf_2", kind: "qq", platform: "QQ", name: "阿澈" };
const linked = { person: "5", name: "小禾", handle: "ahe", created_at: "2026-01-01T00:00:00Z" };
const later = () => new Date(Date.now() + 600_000).toISOString();

function page(channel?: string) {
	const client = new QueryClient();
	client.setQueryData(authKeys.me(), { id: "42", username: "ahe", display_name: "阿禾" });
	return render(
		<QueryClientProvider client={client}>
			<BotLinkPage channel={channel} />
		</QueryClientProvider>,
	);
}

describe("BotLinkPage", () => {
	beforeEach(() => useSessionStore.setState({ sessionActive: true }));
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	it("写明绑给谁、绑哪个机器人，去平台确认后自动显示绑好", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		try {
			const get = vi.spyOn(request, "apiGet").mockResolvedValue([telegram, qq]);
			const post = vi.spyOn(request, "apiPost").mockResolvedValue({
				url: "https://t.me/b?start=X",
				text: "/bind X",
				expires_at: later(),
			});
			page("pf_1");
			await screen.findByRole("heading", { name: "绑定 Telegram 的大肥鱼" });
			expect(screen.getByText("（ahe）").parentElement?.textContent).toBe("阿禾（ahe）");
			const open = await screen.findByRole("link", { name: "打开 Telegram" });
			expect(open.getAttribute("href")).toBe("https://t.me/b?start=X");
			expect(post).toHaveBeenCalledWith("/mofubot/links", { channel: "pf_1" });
			expect(get).toHaveBeenCalledTimes(1);

			fireEvent.click(open);
			get.mockResolvedValue([{ ...telegram, links: [linked] }, qq]);
			await vi.advanceTimersByTimeAsync(3500);
			await screen.findByRole("heading", { name: "绑好了" });
			expect(screen.getByText("@ahe")).toBeTruthy();
			expect(post).toHaveBeenCalledTimes(1);
			const calls = get.mock.calls.length;
			await vi.advanceTimersByTimeAsync(7000);
			expect(get.mock.calls.length).toBe(calls);
		} finally {
			vi.useRealTimers();
		}
	});

	it("没有链接的平台给出要发的话", async () => {
		vi.spyOn(request, "apiGet").mockResolvedValue([telegram, qq]);
		vi.spyOn(request, "apiPost").mockResolvedValue({
			url: "",
			text: "/bind Y",
			expires_at: later(),
		});
		page("pf_2");
		expect(await screen.findByText("/bind Y")).toBeTruthy();
		expect(screen.getByRole("button", { name: "复制" })).toBeTruthy();
		expect(screen.getByText("打开 QQ，私聊阿澈，粘贴发给它。")).toBeTruthy();
	});

	it("没有连上时不生成链接", async () => {
		vi.spyOn(request, "apiGet").mockResolvedValue([{ ...telegram, available: false }]);
		const post = vi.spyOn(request, "apiPost");
		page("pf_1");
		expect(await screen.findByText(/现在没有连上 Telegram/)).toBeTruthy();
		expect(post).not.toHaveBeenCalled();
	});

	it("没有说明平台时列出每个平台由谁接待", async () => {
		vi.spyOn(request, "apiGet").mockResolvedValue([telegram, qq]);
		page();
		await screen.findByRole("heading", { name: "绑定聊天平台" });
		expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual([
			expect.stringContaining("Telegram大肥鱼"),
			expect.stringContaining("QQ阿澈"),
		]);
	});

	it("已经绑定的先列出来，确认后才解除", async () => {
		vi.spyOn(request, "apiGet").mockResolvedValue([{ ...telegram, links: [linked] }]);
		const post = vi.spyOn(request, "apiPost");
		const remove = vi.spyOn(request, "apiDelete").mockResolvedValue(undefined);
		page("pf_1");
		fireEvent.click(await screen.findByRole("button", { name: "解除 Telegram @ahe 的绑定" }));
		expect(remove).not.toHaveBeenCalled();
		fireEvent.click(await screen.findByRole("button", { name: "解除绑定" }));
		await waitFor(() =>
			expect(remove).toHaveBeenCalledWith("/mofubot/links", {
				params: { channel: "pf_1", person: "5" },
			}),
		);
		expect(post).not.toHaveBeenCalled();
	});
});
