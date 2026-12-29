import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MofuBotAppCard } from "../MofuBotAppCard";

function renderCard(
	path = "/pad/board~room-1",
	href = "https://violet.test/#mofubot-app=%2Fpad%2Fboard~room-1",
) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(
		<QueryClientProvider client={client}>
			<MofuBotAppCard path={path} href={href} />
		</QueryClientProvider>,
	);
}

describe("MofuBotAppCard", () => {
	afterEach(() => {
		cleanup();
		delete window.MofuBot;
	});

	it("读取 MofuBot 公开应用元信息并在点击时调用统一 openApp 弹层", async () => {
		const openApp = vi.fn().mockResolvedValue(undefined);
		const appInfo = vi.fn().mockResolvedValue({
			plugin: "pad",
			id: "board",
			name: "Drawing Pad",
			title: "你画我猜",
			description: "和群友一起在画板上涂鸦猜词",
			icon: "game",
			iconUrl: "https://bot.test/icons/game.svg",
			audience: "room",
			view: "app",
		});
		window.MofuBot = {
			identity: vi.fn(),
			refresh: vi.fn(),
			confirm: vi.fn(),
			on: vi.fn(() => vi.fn()),
			navigate: vi.fn(),
			theme: vi.fn(),
			openApp,
			closeApp: vi.fn(),
			appInfo,
		};

		renderCard();

		expect(await screen.findByText("你画我猜")).toBeTruthy();
		expect(screen.getByText("和群友一起在画板上涂鸦猜词")).toBeTruthy();
		expect(screen.getByText("群聊应用")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "进入应用" }));
		await waitFor(() => {
			expect(openApp).toHaveBeenCalledWith("/pad/board~room-1", { title: "你画我猜" });
		});
	});

	it("脚本晚于卡片加载时监听 mofubot:ready 并补全元信息", async () => {
		const appInfo = vi.fn().mockResolvedValue({
			plugin: "tools",
			id: "vote",
			name: "Vote",
			title: "群投票",
			description: "快速发起匿名或实名投票",
			icon: "toolbox",
			iconUrl: "",
			audience: "room",
		});

		renderCard("/tools/vote~room-9");
		expect(screen.getByText("vote")).toBeTruthy();

		window.MofuBot = {
			identity: vi.fn(),
			refresh: vi.fn(),
			confirm: vi.fn(),
			on: vi.fn(() => vi.fn()),
			navigate: vi.fn(),
			theme: vi.fn(),
			openApp: vi.fn().mockResolvedValue(undefined),
			appInfo,
		};
		window.dispatchEvent(new CustomEvent("mofubot:ready", { detail: window.MofuBot }));

		expect(await screen.findByText("群投票")).toBeTruthy();
		expect(appInfo).toHaveBeenCalledWith("/tools/vote~room-9");
	});
});
