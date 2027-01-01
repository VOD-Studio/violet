import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { rememberRemoved } from "../../model/removed-messages";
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
	expect(places.get("m0")).toEqual({
		first: true,
		last: false,
		startsBlock: false,
		answersAbove: false,
	});
	expect(places.get("m4")).toEqual({
		first: false,
		last: true,
		startsBlock: false,
		answersAbove: false,
	});
	expect(places.get("m5")).toEqual({
		first: false,
		last: true,
		startsBlock: true,
		answersAbove: false,
	});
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

it("撤回和删除的消息变成一行说明，前后的消息分成两组", () => {
	const places = renderTimeline([
		message("a", "bob", "08:00"),
		{ ...message("b", "bob", "08:00"), content: "", is_deleted: true, is_recalled: true },
		message("c", "bob", "08:00"),
		{ ...message("d", "me", "08:01"), content: "", is_deleted: true, is_recalled: true },
		{ ...message("e", "me", "08:01"), content: "", is_deleted: true },
		{ ...message("f", "bob", "08:01"), content: "", is_deleted: true },
	]);
	expect(places.get("c")?.first).toBe(true);
	expect(places.has("b")).toBe(false);
	for (const text of [
		"bob 撤回了一条消息",
		"你撤回了一条消息",
		"你的一条消息被管理员删掉了",
		"bob 的一条消息被管理员删掉了",
	]) {
		expect(screen.getByText(text)).toBeTruthy();
	}
});

it("自己刚撤回的文字可以放回输入框，不能说话时没有按钮", () => {
	const recalled = {
		...message("r", "me", "08:00"),
		content: "",
		is_deleted: true,
		is_recalled: true,
	};
	rememberRemoved("r", "写错了的话");
	const onReedit = vi.fn();
	const timeline = (locked: boolean) => (
		<ConversationTimeline
			messages={[recalled]}
			currentUserID="me"
			renderMessage={() => null}
			onReedit={locked ? undefined : onReedit}
		/>
	);
	const { rerender } = render(timeline(false));
	fireEvent.click(screen.getByRole("button", { name: "重新编辑" }));
	expect(onReedit).toHaveBeenCalledExactlyOnceWith("写错了的话");
	rerender(timeline(true));
	expect(screen.queryByRole("button")).toBeNull();
});

it("失败的消息重发时挪到最后，原处不留残影", () => {
	const timeline = (messages: ChatMessage[]) => (
		<ConversationTimeline
			messages={messages}
			currentUserID="me"
			renderMessage={(item) => <article>{item.content}</article>}
		/>
	);
	const first = message("a", "bob", "08:00");
	const video = message("v", "me", "08:01");
	const later = [message("p", "bob", "08:08"), message("n", "me", "08:09")];
	const failed = timeline([first, video, ...later]);
	const resending = timeline([first, ...later, video]);
	const { rerender } = render(failed);
	for (const [view, order] of [
		[resending, "apnv"],
		[failed, "avpn"],
		[resending, "apnv"],
	] as const) {
		rerender(view);
		expect(
			screen
				.getAllByRole("article")
				.map((node) => node.textContent)
				.join(""),
		).toBe(order);
	}
});

it("一组的第一条被撤回时，说明行和余下的气泡都只有一份", () => {
	const errors = vi.spyOn(console, "error").mockImplementation(() => {});
	const timeline = (messages: ChatMessage[]) => (
		<ConversationTimeline
			messages={messages}
			currentUserID="me"
			renderMessage={(item) => <article>{item.content}</article>}
		/>
	);
	const first = message("a", "bob", "08:00");
	const second = message("b", "bob", "08:00");
	const { rerender } = render(timeline([first, second]));
	rerender(timeline([{ ...first, content: "", is_deleted: true, is_recalled: true }, second]));
	rerender(timeline([second]));
	expect(screen.getAllByRole("article")).toHaveLength(1);
	expect(screen.queryByText("bob 撤回了一条消息")).toBeNull();
	expect(errors).not.toHaveBeenCalled();
	errors.mockRestore();
});

it("未读分隔线挪走后，两边的消息留在原来的组里，正在播的视频不会重建", () => {
	const messages = ["a", "b", "c"].map((id) => message(id, "bob", "08:00"));
	const timeline = (count: number, divider: string | null) => (
		<ConversationTimeline
			messages={messages.slice(0, count)}
			currentUserID="me"
			unreadDividerAfterID={divider}
			renderMessage={(item) => <canvas data-testid={item.id} />}
		/>
	);
	const { rerender } = render(timeline(2, "a"));
	const playing = screen.getByTestId("b");
	rerender(timeline(3, "b"));
	expect(screen.getByTestId("b")).toBe(playing);
	expect(document.querySelectorAll("[data-chat-unread-divider]")).toHaveLength(1);
	rerender(timeline(3, null));
	expect(screen.getByTestId("b")).toBe(playing);
	expect(document.querySelectorAll("[data-chat-unread-divider]")).toHaveLength(0);
});

it("紧跟在被回的那条后面时不用再写一遍引用", () => {
	const asked = message("a", "bob", "08:00");
	const reply_to = { id: "a", sender: asked.sender, type: "text" as const, is_deleted: false };
	const places = renderTimeline([
		asked,
		{ ...message("b", "mofu", "08:01"), reply_to },
		{ ...message("c", "mofu", "08:02"), reply_to },
	]);
	expect(places.get("b")?.answersAbove).toBe(true);
	expect(places.get("c")?.answersAbove).toBe(false);
});
