/// <reference lib="es2024.promise" />

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendChunks } from "../send-chunks";

/** 每片固定耗时的线路，记录同时在传的片数。 */
function line(ms: number, fail?: number) {
	let active = 0;
	const seen: number[] = [];
	const started: number[] = [];
	const send = vi.fn(async (index: number) => {
		started.push(index);
		seen.push(++active);
		await new Promise((resolve) => setTimeout(resolve, ms));
		active--;
		if (index === fail) throw new Error("断线");
		return 10;
	});
	return { send, seen, started };
}

describe("sendChunks", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("线路慢时一次只传一片，不让后面的请求排长队", async () => {
		const { send, seen } = line(3000);
		const done = sendChunks({ pending: [0, 1, 2, 3], send, onProgress: vi.fn() });
		await vi.runAllTimersAsync();
		await done;
		expect(Math.max(...seen)).toBe(1);
	});

	it("线路快时逐步加到三片", async () => {
		const { send, seen, started } = line(100);
		const pending = Array.from({ length: 12 }, (_, index) => index);
		const done = sendChunks({ pending, send, onProgress: vi.fn() });
		await vi.runAllTimersAsync();
		await done;
		expect(seen[0]).toBe(1);
		expect(Math.max(...seen)).toBe(3);
		expect(started).toEqual(pending);
	});

	it("一片失败后不再开始新的，等其余有结果才报错，进度只算传完的", async () => {
		const { send } = line(100, 1);
		const onProgress = vi.fn();
		const done = sendChunks({ pending: [0, 1, 2, 3, 4, 5], send, onProgress });
		const failed = expect(done).rejects.toThrow("断线");
		await vi.runAllTimersAsync();
		await failed;
		// 第一片传完后同时开始 1 和 2，1 失败时 2 已经发出
		expect(send).toHaveBeenCalledTimes(3);
		expect(onProgress).toHaveBeenLastCalledWith(20);
	});
});
