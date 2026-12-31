import type { QueryClient } from "@tanstack/react-query";

/**
 * 服务端等次要的数据，最多等 `ms` 毫秒；`required` 不限时，一定等到。
 *
 * @remarks 到点还没读到的查询会从缓存里去掉，首帧显示加载中，由浏览器自己去取。留着它们的话，
 * HTML 要等它们结束才算传完。`queryClient` 须是这次请求独有的。
 */
export async function settlePrefetches(
	queryClient: QueryClient,
	required: Promise<unknown>,
	optional: Promise<unknown>[],
	ms: number,
): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const deadline = new Promise<void>((resolve) => {
		timer = setTimeout(resolve, ms);
	});
	await Promise.all([required, Promise.race([Promise.all(optional), deadline])]);
	clearTimeout(timer);
	queryClient.removeQueries({ predicate: ({ state }) => state.status === "pending" });
}
