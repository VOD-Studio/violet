import { apiGet } from "@shared/api/request";
import { queryOptions } from "@tanstack/react-query";

/** 加载聊天窗口所需的信息。 */
export interface MofuBotEmbed {
	site_id: string;
	script_url: string;
}

/** 没有启用 MofuBot 或尚未连接时为 null。 */
export const mofuBotEmbedQuery = queryOptions({
	queryKey: ["mofubot", "embed"],
	queryFn: () => apiGet<MofuBotEmbed | null>("/mofubot"),
	staleTime: Number.POSITIVE_INFINITY,
	retry: false,
});
