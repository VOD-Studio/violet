import { expect, it } from "vitest";
import type { ChatConversation } from "../../model/types";
import { pinnedFirst } from "../conversation";

it("置顶的会话排在最前，两边各自的顺序不变", () => {
	const list = [
		{ id: "a" },
		{ id: "b", is_pinned: true },
		{ id: "c", is_pinned: false },
		{ id: "d", is_pinned: true },
	] as ChatConversation[];
	expect(pinnedFirst(list).map(({ id }) => id)).toEqual(["b", "d", "a", "c"]);
});
