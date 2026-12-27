import type { MofuBotLinkChannel } from "@entities/mofubot/api/links";
import * as request from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BotLinksSection } from "../BotLinksSection";

vi.mock("@tanstack/react-router", () => ({
	Link: ({ search, to, ...props }: ComponentProps<"a"> & { to: string; search: object }) => (
		<a href={`${to}?${new URLSearchParams({ ...search })}`} {...props} />
	),
}));

const channel: MofuBotLinkChannel = {
	id: "pf_1",
	kind: "telegram",
	platform: "Telegram",
	name: "大肥鱼",
	avatar: "",
	available: true,
	links: [],
};
const linked = { person: "5", name: "小禾", handle: "ahe", created_at: "2026-01-01T00:00:00Z" };

describe("BotLinksSection", () => {
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	it("绑过的平台还能再绑一个，没有连上的不能绑", async () => {
		vi.spyOn(request, "apiGet").mockResolvedValue([
			channel,
			{ ...channel, id: "pf_2", platform: "QQ", links: [linked] },
			{ ...channel, id: "pf_3", platform: "微信", available: false },
		]);
		render(
			<QueryClientProvider client={new QueryClient()}>
				<BotLinksSection />
			</QueryClientProvider>,
		);
		const again = await screen.findByRole("link", { name: "再绑一个 QQ" });
		expect(again.getAttribute("href")).toBe("/link-account?channel=pf_2");
		expect(screen.getByRole("link", { name: "绑定 Telegram" })).toBeTruthy();
		expect(screen.getAllByRole("link")).toHaveLength(2);
		expect(screen.getByText("没有连上")).toBeTruthy();
	});
});
