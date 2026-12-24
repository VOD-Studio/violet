import { apiGet } from "@shared/api/request";
import { queryOptions } from "@tanstack/react-query";

/** 加载聊天窗口所需的信息。 */
export interface MofuBotEmbed {
	site_id: string;
	script_url: string;
	/** 后面接上域名，就是回答里出现过的那个网站的图标。 */
	icon_url?: string;
}

/** 没有启用 MofuBot 或尚未连接时为 null。 */
export const mofuBotEmbedQuery = queryOptions({
	queryKey: ["mofubot", "embed"],
	queryFn: () => apiGet<MofuBotEmbed | null>("/mofubot"),
	// 连接后信息不再变化；API 可能还在连接 MofuBot，因此没有结果时回到页面会再查一次。
	staleTime: ({ state }) => (state.data ? Number.POSITIVE_INFINITY : 30_000),
	refetchOnWindowFocus: true,
	retry: false,
});
