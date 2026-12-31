import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { settlePrefetches } from "../prefetch";

const after = <T>(ms: number, value: T) =>
	new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

let client: QueryClient;
const prefetch = (key: string, ms: number) =>
	client.prefetchQuery({ queryKey: [key], queryFn: () => after(ms, key) });

beforeEach(() => {
	vi.useFakeTimers();
	client = new QueryClient();
});
afterEach(() => vi.useRealTimers());

it("次要的到点就不等了，没读到的不留在缓存里", async () => {
	const settled = settlePrefetches(
		client,
		prefetch("文章", 10),
		[prefetch("推文", 20), prefetch("图集", 60_000)],
		1000,
	);
	await vi.advanceTimersByTimeAsync(1000);
	await settled;
	expect(client.getQueryData(["文章"])).toBe("文章");
	expect(client.getQueryData(["推文"])).toBe("推文");
	expect(client.getQueryCache().find({ queryKey: ["图集"] })).toBeUndefined();
});

it("必需的一直等到", async () => {
	const settled = settlePrefetches(
		client,
		prefetch("文章", 5000),
		[prefetch("推文", 2000)],
		1000,
	);
	await vi.advanceTimersByTimeAsync(5000);
	await settled;
	expect(client.getQueryData(["文章"])).toBe("文章");
	expect(client.getQueryData(["推文"])).toBe("推文");
});
