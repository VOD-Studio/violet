import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { MessagePin } from "../../model/types";
import { PinnedBar } from "./PinnedBar";

const pin = (id: string): MessagePin => ({
	message: {
		id,
		conversation_id: "c",
		sender: { id: "a", username: "a", display_name: "鹿野", avatar_url: "" },
		type: "text",
		content: `第${id}条`,
		reactions: [],
		is_deleted: false,
		created_at: "2026-12-30T08:00:00Z",
	},
	pinned_at: "",
});
const pins = [pin("1"), pin("2"), pin("3")];

/** 消息在屏幕上的下沿；没写的算还没加载。 */
function setup(bottoms: Record<string, number>, onUnpin?: () => void) {
	const list = document.createElement("div");
	Object.defineProperty(list, "clientHeight", { value: 600 });
	const nodes = Object.fromEntries(
		Object.keys(bottoms).map((id) => {
			const node = document.createElement("div");
			node.getBoundingClientRect = () => new DOMRect(0, bottoms[id] - 40, 100, 40);
			return [id, node];
		}),
	);
	const onJump = vi.fn();
	render(
		<PinnedBar
			pins={pins}
			scrollRef={{ current: list }}
			nodeOf={(id) => nodes[id]}
			onJump={onJump}
			onUnpin={onUnpin}
		/>,
	);
	return onJump;
}

afterEach(cleanup);

it("显示屏幕中间往上最近的一条，点一下跳过去", () => {
	const onJump = setup({ 2: 100, 3: 500 });
	fireEvent.click(screen.getByRole("button", { name: "跳到置顶的消息：鹿野，第2条" }));
	expect(onJump).toHaveBeenCalledWith("2");
});

it("没加载的比屏幕上的早，都在下面时显示最后一条", () => {
	setup({ 2: 500, 3: 550 });
	expect(screen.getByRole("button", { name: /第1条/ })).toBeTruthy();
	cleanup();
	setup({ 1: 400, 2: 500, 3: 550 });
	expect(screen.getByRole("button", { name: /第3条/ })).toBeTruthy();
});

it("列表里新的在上面，没有权限时只能看", async () => {
	const onUnpin = vi.fn();
	setup({ 1: 1, 2: 2, 3: 3 }, onUnpin);
	fireEvent.click(screen.getByRole("button", { name: "全部 3 条置顶" }));
	const remove = await screen.findAllByRole("button", { name: "取消置顶" });
	fireEvent.click(remove[0]);
	expect(onUnpin).toHaveBeenCalledWith([pins[2].message]);
	fireEvent.click(screen.getByRole("button", { name: "全部取消置顶" }));
	expect(onUnpin).toHaveBeenLastCalledWith(pins.map(({ message }) => message));
	cleanup();
	setup({ 1: 1, 2: 2, 3: 3 });
	fireEvent.click(screen.getByRole("button", { name: "全部 3 条置顶" }));
	expect(await screen.findByText("房主和房管能置顶、取消置顶")).toBeTruthy();
	expect(screen.queryByRole("button", { name: "取消置顶" })).toBeNull();
});
