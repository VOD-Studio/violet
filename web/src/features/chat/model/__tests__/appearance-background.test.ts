import { afterEach, expect, it } from "vitest";
import { useChatBackgroundStore } from "../appearance-background";

afterEach(() => localStorage.removeItem("violet:chat-backgrounds"));

it("旧版保存的背景换成最接近的一种，不认识的丢弃", async () => {
	localStorage.setItem(
		"violet:chat-backgrounds",
		JSON.stringify({
			state: { backgrounds: { a: "paper", b: "solid", c: "season", d: "drops", e: "moon" } },
			version: 0,
		}),
	);
	await useChatBackgroundStore.persist.rehydrate();
	expect(useChatBackgroundStore.getState().backgrounds).toEqual({
		a: "ink",
		b: "plain",
		c: "ink",
		d: "drops",
	});
});
