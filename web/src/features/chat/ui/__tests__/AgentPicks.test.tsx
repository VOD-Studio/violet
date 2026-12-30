import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { type MessageActions, MessageActionsProvider } from "../../hooks/use-message-actions";
import type { BotPicks, ChatMessage } from "../../model/types";
import { AgentPicks } from "../agent/AgentPicks";

const api = vi.hoisted(() => ({ apiPost: vi.fn().mockResolvedValue(null) }));
vi.mock("@shared/api/request", async (load) => ({ ...(await load<object>()), ...api }));
vi.mock("@entities/link-preview/api/queries", () => ({ useLinkPreviews: () => [] }));

afterEach(cleanup);

const picks: BotPicks = {
	compare: ["人均", "几点开"],
	items: [
		{ kind: "place", title: "小食堂", url: "https://a.example/map", values: ["22", "6:30"] },
		{ kind: "place", title: "豆浆铺", reason: "现炸油条", values: ["12", ""] },
	],
};

function setup() {
	const onAnswer = vi.fn();
	const actions = { pinnedIDs: new Set() } as unknown as MessageActions;
	const message = { id: "m", conversation_id: "c" } as ChatMessage;
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MessageActionsProvider value={actions}>
				<AgentPicks message={message} picks={picks} rise={false} onAnswer={onAnswer} />
			</MessageActionsProvider>
		</QueryClientProvider>,
	);
	return onAnswer;
}
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("一次看一样，收下时按它原来的序号", async () => {
	setup();
	expect(screen.getByRole("link", { name: "怎么去" }).getAttribute("href")).toBe(
		"https://a.example/map",
	);
	click("豆浆铺");
	expect(screen.queryByRole("link", { name: "怎么去" }), "没有网址就没有这个按钮").toBeNull();
	click("收下");
	await screen.findByRole("button", { name: "收下了" });
	expect(api.apiPost).toHaveBeenCalledWith("/chat/conversations/c/messages/m/picks/1/collect");
});

it("说过不合适的收走，换一批时一起告诉它", async () => {
	const onAnswer = setup();
	click("不合适");
	await vi.waitFor(() => expect(screen.queryByRole("button", { name: "小食堂" })).toBeNull());
	expect(screen.getByText("现炸油条")).toBeTruthy();
	click("换一批");
	await vi.waitFor(() => expect(onAnswer).toHaveBeenCalledWith("换一批，不要「小食堂」这样的"));
});

it("放在一起比，没有的写不清楚", () => {
	setup();
	click("放在一起比");
	expect(screen.getAllByRole("row").at(-1)?.textContent).toBe("几点开6:30不清楚");
	click("一样一样看");
	expect(screen.getByRole("button", { name: "小食堂" })).toBeTruthy();
});
