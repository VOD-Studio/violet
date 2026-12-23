import { apiGet, apiPost } from "@shared/api/request";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

export interface MofuBotAdminStatus {
	/** 未指定对话模型时聊天窗口不会出现 */
	chat_configured: boolean;
	/** 可以沿用的站点模型名称，不能沿用时为空 */
	site_model: string;
}

const statusKey = ["mofubot", "admin-status"];

/**
 * 配置进度，API 没有 MofuBot 后台凭据时为 null。
 */
export const useMofuBotStatus = (enabled: boolean) =>
	useQuery({
		queryKey: statusKey,
		queryFn: () => apiGet<MofuBotAdminStatus | null>("/admin/mofubot"),
		enabled,
		// 管理员通常在另一个标签页改完配置再回来
		refetchOnWindowFocus: "always",
	});

export const useMofuBotSiteModel = () => {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: () => apiPost("/admin/mofubot/model"),
		onSuccess: () => toast.success("已沿用网站的模型，刷新页面即可看到聊天窗口"),
		onError: (error: Error) => toast.error(`设置失败：${error.message}`),
		onSettled: () => queryClient.invalidateQueries({ queryKey: statusKey }),
	});
};

/**
 * 免凭据打开 MofuBot 后台。
 */
export const useOpenMofuBotAdmin = () =>
	useMutation({
		mutationFn: async () => {
			// 必须在点击时同步打开，等接口返回后再打开会被浏览器拦截。
			const tab = window.open("", "_blank");
			if (!tab) throw new Error("浏览器拦截了新标签页");
			tab.opener = null;
			try {
				const { url } = await apiPost<{ url: string }>("/admin/mofubot/login");
				tab.location.replace(new URL(url, window.location.origin));
			} catch (error) {
				tab.close();
				throw error;
			}
		},
		onError: (error: Error) => toast.error(`打开失败：${error.message}`),
	});
