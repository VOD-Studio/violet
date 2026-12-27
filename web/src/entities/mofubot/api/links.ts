import { apiDelete, apiGet, apiPost } from "@shared/api/request";
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";

/** 平台上已经绑定到自己名下的一个账号。 */
export interface MofuBotLink {
	person: string;
	name: string;
	/** 平台上的用户名，不含 @，没有时为空。 */
	handle: string;
	created_at: string;
}

/** 其他聊天平台上的一个机器人，各个平台接待的可能不同。 */
export interface MofuBotLinkChannel {
	id: string;
	kind: string;
	platform: string;
	name: string;
	avatar: string;
	/** 没有连上或不回复私聊时为 false，现在不能绑定。 */
	available: boolean;
	links: MofuBotLink[];
}

export interface MofuBotLinkStarted {
	/** 打开平台上和机器人的私聊，不支持的平台为空，这时请用户把 text 发给机器人。 */
	url: string;
	text: string;
	expires_at: string;
}

/** 内容只给本人看，换账号或退出登录后必须丢弃。 */
const meta = { sessionScoped: true, viewerDependent: true };
const linksKey = ["mofubot", "links"] as const;

/** 没有启用 MofuBot 或没有接入其他平台时为空。 */
export const mofuBotLinksQuery = queryOptions({
	queryKey: linksKey,
	queryFn: () => apiGet<MofuBotLinkChannel[]>("/mofubot/links"),
	// 绑定在别的应用里完成，回到页面时要读到结果。
	staleTime: 5000,
	refetchOnWindowFocus: true,
	meta,
});

/**
 * 开始一次绑定，得到只能用一次的链接。
 *
 * @remarks 再次请求会使之前的链接失效，因此只在过期后自动换新，不缓存到下次打开。
 */
export const mofuBotLinkStartQuery = (channel: string) =>
	queryOptions({
		queryKey: ["mofubot", "link-start", channel],
		queryFn: () => apiPost<MofuBotLinkStarted>("/mofubot/links", { channel }),
		staleTime: ({ state }) =>
			state.data ? Date.parse(state.data.expires_at) - state.dataUpdatedAt : 0,
		gcTime: 0,
		retry: false,
		refetchOnWindowFocus: true,
		// 两边时钟可能有出入，至少隔 5 秒。
		refetchInterval: ({ state }) =>
			state.data ? Math.max(Date.parse(state.data.expires_at) - Date.now(), 5000) : false,
		meta,
	});

export function useRemoveMofuBotLink() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: (params: { channel: string; person: string }) =>
			apiDelete<void>("/mofubot/links", { params }),
		onSettled: () => client.invalidateQueries({ queryKey: linksKey }),
	});
}
