import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatConversation, ChatMessage } from "../../model/types";
import { useLatestLoaded } from "../use-latest-loaded";

const message = (id: string, second: number) =>
	({
		id,
		created_at: new Date(Date.UTC(2026, 11, 31, 8, 0, second)).toISOString(),
	}) as ChatMessage;
const conversation = (last: ChatMessage, unread_count = 9) =>
	({ id: "c1", last_message: last, unread_count }) as ChatConversation;

afterEach(cleanup);

/** 查询替身：补取时先变成正在取，由用例决定结果。 */
function setup(props: { conversation: ChatConversation; messages: ChatMessage[] }) {
	let finish: (result: { isSuccess: boolean }) => void = () => {};
	const refetch = vi.fn(
		() =>
			new Promise<{ isSuccess: boolean }>((resolve) => {
				finish = resolve;
			}),
	);
	const view = renderHook(
		(next: typeof props & { fetching: boolean }) =>
			useLatestLoaded({ ...next, loaded: true, refetch }),
		{ initialProps: { ...props, fetching: false } },
	);
	return {
		refetch,
		loaded: () => view.result.current,
		update: (next: Partial<typeof props>, fetching: boolean) =>
			view.rerender({ ...props, ...next, fetching }),
		finish: (isSuccess: boolean) => act(async () => finish({ isSuccess })),
	};
}

describe("useLatestLoaded", () => {
	it("缓存还在保鲜期、没有正在取，但缺了末条时补取一次", async () => {
		const [old, last] = [message("old", 1), message("last", 9)];
		const view = setup({ conversation: conversation(last), messages: [old] });
		expect(view.loaded()).toBe(false);
		expect(view.refetch).toHaveBeenCalledTimes(1);
		view.update({}, true);
		expect(view.loaded()).toBe(false);
		view.update({ messages: [old, last] }, false);
		await view.finish(true);
		expect(view.loaded()).toBe(true);
		expect(view.refetch).toHaveBeenCalledTimes(1);
	});

	it("取到了仍没有末条就以取到的为准，取失败则一直算没到，都不反复取", async () => {
		const [old, last] = [message("old", 1), message("last", 9)];
		for (const isSuccess of [true, false]) {
			const view = setup({ conversation: conversation(last), messages: [old] });
			view.update({}, true);
			view.update({}, false);
			await view.finish(isSuccess);
			view.update({}, false);
			expect(view.loaded()).toBe(isSuccess);
			expect(view.refetch).toHaveBeenCalledTimes(1);
		}
	});

	it("没有未读，或已经有更新的消息时不用取", () => {
		const [old, last, newer] = [message("old", 1), message("last", 9), message("newer", 10)];
		const read = setup({ conversation: conversation(last, 0), messages: [old] });
		expect(read.loaded()).toBe(true);
		const ahead = setup({ conversation: conversation(last), messages: [old, newer] });
		expect(ahead.loaded()).toBe(true);
		expect(read.refetch).not.toHaveBeenCalled();
		expect(ahead.refetch).not.toHaveBeenCalled();
	});
});
