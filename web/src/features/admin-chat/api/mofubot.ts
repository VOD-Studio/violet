import { apiGet, apiPatch, apiPost } from "@shared/api/request";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

export interface MofuBotAdminStatus {
	/** 未指定对话模型时它不会说话 */
	chat_configured: boolean;
	/** 可以沿用的站点模型名称，不能沿用时为空 */
	site_model: string;
}

/** 助手的站内账号。 */
export interface MofuBotAccountInfo {
	username: string;
	name: string;
	description: string;
	/** 没有头像时为空 */
	avatar_url: string;
	/** 为 false 时不收发站内消息 */
	enabled: boolean;
	/** 聊天里看不看得到它的思考过程 */
	show_thinking: boolean;
	/** 看得到时是不是默认展开 */
	thinking_default_expanded: boolean;
	/** 没有启用联邦时为空 */
	federation_address: string;
}

/** 要修改的资料，省略表示不改；avatar_id 为空表示清除头像。 */
export interface MofuBotAccountPatch {
	name?: string;
	description?: string;
	avatar_id?: string;
	enabled?: boolean;
	show_thinking?: boolean;
	thinking_default_expanded?: boolean;
}

const accountKey = ["mofubot", "account"];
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
		onSuccess: () => toast.success("用上网站的模型了，可以把它请进频道和群聊"),
		onError: (error: Error) => toast.error("没设成", { description: error.message }),
		onSettled: () => queryClient.invalidateQueries({ queryKey: statusKey }),
	});
};

export const useMofuBotAccount = (enabled: boolean) =>
	useQuery({
		queryKey: accountKey,
		queryFn: () => apiGet<MofuBotAccountInfo>("/admin/mofubot/account"),
		enabled,
	});

export const useUpdateMofuBotAccount = () => {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (patch: MofuBotAccountPatch) =>
			apiPatch<MofuBotAccountInfo>("/admin/mofubot/account", patch),
		onSuccess: (account) => {
			queryClient.setQueryData(accountKey, account);
			toast.success("存好了");
		},
		onError: (error: Error) => toast.error("没存上", { description: error.message }),
	});
};

/**
 * 免凭据打开 MofuBot 后台，参数是聊天窗口脚本的地址，后台与它在同一处。
 *
 * 后台先打开并开始加载，登录码到了再交给它，不让人对着空白标签页等。
 */
export const useOpenMofuBotAdmin = () =>
	useMutation({
		mutationFn: async (scriptUrl: string) => {
			const admin = new URL("admin/#login=wait", new URL(scriptUrl, window.location.origin));
			// 必须在点击时同步打开，等接口返回后再打开会被浏览器拦截。
			const tab = window.open(admin, "_blank");
			if (!tab) throw new Error("浏览器拦截了新标签页");
			tab.opener = null;
			try {
				const { url } = await apiPost<{ url: string }>("/admin/mofubot/login");
				// 只有 # 之后不同，页面不会重新加载
				tab.location.replace(new URL(url, window.location.origin));
			} catch (error) {
				tab.close();
				throw error;
			}
		},
		onError: (error: Error) => toast.error("没打开", { description: error.message }),
	});
