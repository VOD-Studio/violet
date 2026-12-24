import { QueryCache, QueryClient, queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { api } from "./api.ts";
import { servedIn } from "./i18n.ts";
import { report } from "./ui.tsx";

export const queryClient = new QueryClient({
	queryCache: new QueryCache({ onError: (error, { meta }) => meta?.quiet || report(error) }),
	defaultOptions: {
		queries: {
			// 悬停预读、点击和页面显示会接连读取同一份数据，只请求一次。
			staleTime: 5_000,
			// 只有连不上时才重试，服务端已经回答的错误重试没有意义。
			retry: (count, error) => error instanceof TypeError && count < 2,
		},
	},
});

/** 名称和说明由服务端写好的几份清单 */
const CATALOGS = new Set(["kinds", "search_kinds", "tasks", "vendors"]);

/** 读取一份后台数据，地址就是缓存的键 */
export const read = <T>(path: string) =>
	queryOptions({ queryKey: [path], queryFn: async () => servedIn(await api<T>("GET", path), CATALOGS) });

/** 页面需要的数据。没有读到之前由上层显示“正在读取”，poll 返回多久后再读一次 */
export const useData = <T>(path: string, poll?: (data: T) => number | false) =>
	useSuspenseQuery({
		...read<T>(path),
		refetchInterval: ({ state }) => (poll && state.data !== undefined ? poll(state.data) : false),
	}).data;

/** 重新读取正在显示的数据，丢掉其余缓存 */
export const refresh = () => {
	queryClient.removeQueries({ type: "inactive" });
	return queryClient.invalidateQueries();
};

let last: Promise<unknown> = Promise.resolve();
/**
 * 重新读取 path，改一处再整份保存到 to，省略时存回原处。依次执行，连着改几处、或者其他标签页也在改时不会互相覆盖
 */
export function amend<T>(path: string, edit: (now: T) => unknown, to = path) {
	const run = async () => change("PUT", to, edit(await api<T>("GET", path)));
	const next = last.then(run, run);
	last = next;
	return next;
}

/** 修改后台数据，随后刷新页面上的内容 */
export async function change<T>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown) {
	const result = await api<T>(method, path, body);
	await refresh();
	return result;
}
