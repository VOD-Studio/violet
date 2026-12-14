import { apiGet } from "@shared/api/request";
import { useQuery } from "@tanstack/react-query";

/** 外链播放器使用 BV 或 av 编号，分 P 从 1 起，时间均以秒计。 */
export interface BilibiliVideo {
	id: string;
	title?: string;
	owner?: string;
	duration?: number;
	image_url?: string;
	page?: number;
	start?: number;
	restricted?: boolean;
}

export const useBilibiliVideo = (ref: string) =>
	useQuery({
		queryKey: ["chat", "bilibili", "video", ref],
		queryFn: ({ signal }) =>
			apiGet<BilibiliVideo>("/link-cards/bilibili", { params: { ref }, signal }),
		enabled: typeof window !== "undefined",
		staleTime: 5 * 60_000,
		retry: false,
	});

export const useBilibiliRelated = (id: string) =>
	useQuery({
		queryKey: ["chat", "bilibili", "related", id],
		queryFn: ({ signal }) =>
			apiGet<BilibiliVideo[]>("/link-cards/bilibili/related", { params: { id }, signal }),
		staleTime: 5 * 60_000,
		retry: false,
	});
