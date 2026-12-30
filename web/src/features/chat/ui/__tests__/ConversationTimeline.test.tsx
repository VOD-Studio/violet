import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ChatMessage } from "../../model/types";
import { ConversationTimeline, type MessagePlace } from "../ConversationTimeline";

vi.mock("../ChatAvatar", () => ({ ChatAvatar: () => <i data-testid="avatar" /> }));
afterEach(cleanup);

const message = (id: string, sender: string, time: string): ChatMessage => ({
	id,
	conversation_id: "c",
	sender: { id: sender, username: sender, display_name: sender, avatar_url: "" },
	type: "text",
	content: id,
	reactions: [],
	is_deleted: false,
	created_at: new Date(`2026-01-05T${time}:00`).toISOString(),
});

function renderTimeline(messages: ChatMessage[], unreadDividerAfterID?: string) {
	const places = new Map<string, MessagePlace>();
	render(
		<ConversationTimeline
			messages={messages}
			currentUserID="me"
			unreadDividerAfterID={unreadDividerAfterID}
			renderMessage={(item, place) => {
				places.set(item.id, place);
				return <article>{item.content}</article>;
			}}
		/>,
	);
	return places;
}

const times = () => [...document.querySelectorAll("time")].map((node) => node.textContent);

it("同一个人连着说时每五条断开一次，仍共用一个头像", () => {
	const places = renderTimeline(
		Array.from({ length: 6 }, (_, index) => message(`m${index}`, "bob", "08:00")),
	);
	expect(places.get("m0")).toEqual({ first: true, last: false, startsBlock: false });
	expect(places.get("m4")).toEqual({ first: false, last: true, startsBlock: false });
	expect(places.get("m5")).toEqual({ first: false, last: true, startsBlock: true });
	expect(screen.getAllByTestId("avatar")).toHaveLength(1);
});

it("隔五分钟另起一组，隔半小时以上或满一小时再写一次时间", () => {
	const places = renderTimeline([
		message("a", "bob", "08:00"),
		message("b", "bob", "08:05"),
		message("c", "bob", "08:30"),
		message("d", "bob", "08:58"),
		message("e", "bob", "09:00"),
		message("f", "bob", "09:40"),
	]);
	expect(places.get("b")?.first).toBe(true);
	expect(times()).toEqual(["08:00", "09:00", "09:40"]);
});

it("未读分隔后隔了很久时，时间写进分隔线里", () => {
	renderTimeline([message("a", "bob", "08:00"), message("b", "bob", "10:00")], "a");
	expect(screen.getByText("10:00，以下是新消息")).toBeTruthy();
	expect(times()).toEqual(["08:00"]);
});
