import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { withMyVote } from "../api/message-tools";
import type { ChatMessage } from "../model/types";
import { PollCard } from "./PollCard";

const put = vi.hoisted(() => vi.fn().mockResolvedValue(null));
vi.mock("@shared/api/request", async (original) => ({
	...(await original<typeof import("@shared/api/request")>()),
	apiPut: put,
}));

const user = { id: "a", username: "a", display_name: "鹿野", avatar_url: "" };
const poll = (patch: Partial<NonNullable<ChatMessage["poll"]>> = {}): ChatMessage => ({
	id: "m",
	conversation_id: "c",
	sender: user,
	type: "text",
	content: "[投票] 几点集合",
	reactions: [],
	is_deleted: false,
	created_at: "",
	poll: {
		question: "几点集合？",
		options: [
			{ id: "x", text: "8:00" },
			{ id: "y", text: "9:00" },
		],
		multi_select: false,
		tally: [
			{ option_id: "x", votes: 1 },
			{ option_id: "y", votes: 2 },
		],
		total_voters: 3,
		mine: ["x"],
		closed: false,
		ready: true,
		...patch,
	},
});
const show = (message: ChatMessage, props: { canClose?: boolean; readOnly?: boolean } = {}) =>
	render(
		<QueryClientProvider client={new QueryClient()}>
			<PollCard message={message} canClose={false} {...props} />
		</QueryClientProvider>,
	);
const option = (name: string) => screen.getByRole("button", { name: new RegExp(name) });

afterEach(() => {
	cleanup();
	put.mockClear();
});

it("点别的选项就改投，点投过的收回", async () => {
	show(poll());
	expect(option("8:00").getAttribute("aria-pressed")).toBe("true");
	fireEvent.click(option("9:00"));
	await waitFor(() =>
		expect(put).toHaveBeenLastCalledWith("/chat/conversations/c/messages/m/vote", {
			option_ids: ["y"],
		}),
	);
	fireEvent.click(option("8:00"));
	await waitFor(() => expect(put.mock.lastCall?.[1]).toEqual({ option_ids: [] }));
});

it("跨站的投票不能收回", async () => {
	show(poll({ mine: undefined }));
	fireEvent.click(option("8:00"));
	await waitFor(() => expect(put).toHaveBeenCalledOnce());
	expect(option("8:00").getAttribute("aria-pressed")).toBe("true");
	fireEvent.click(option("8:00"));
	expect(put).toHaveBeenCalledOnce();
});

it("截止或只读时只看结果，有权限才能结束", () => {
	show(poll({ closed: true }), { canClose: true });
	expect(screen.getByText("已截止，3 人参与")).toBeTruthy();
	expect(option("8:00").hasAttribute("disabled")).toBe(true);
	expect(screen.queryByRole("button", { name: "结束投票" })).toBeNull();
	cleanup();
	show(poll(), { canClose: true, readOnly: true });
	expect(option("8:00").hasAttribute("disabled")).toBe(true);
	expect(screen.getByRole("button", { name: "结束投票" })).toBeTruthy();
});

it("先按自己的选择改好票数和人数", () => {
	const count = (message: ChatMessage) => [
		message.poll?.total_voters,
		...(message.poll?.tally?.map(({ votes }) => votes) ?? []),
	];
	expect(count(withMyVote(poll(), ["y"]))).toEqual([3, 0, 3]);
	expect(count(withMyVote(poll(), []))).toEqual([2, 0, 2]);
	expect(count(withMyVote(poll({ mine: [] }), ["x"]))).toEqual([4, 2, 2]);
	expect(count(withMyVote(poll({ mine: undefined }), ["x"]))).toEqual([3, 1, 2]);
});
