/**
 * 后台公开频道管理（/admin/chat-channels）。
 */
import type { ChatChannel } from "@features/chat/model/types";
import { apiGet, apiPatch, apiPost } from "@shared/api/request";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

const BASE = "/admin/chat-channels";
const keys = {
	all: ["admin", "chat-channels"] as const,
	bots: ["admin", "chat-channel-bots"] as const,
};

/** 创建或修改频道；bot_ids 省略表示不改在场 Bot。 */
export interface ChannelInput {
	title: string;
	description: string;
	bot_ids?: string[];
}

export const listAdminChannels = () => apiGet<ChatChannel[]>(BASE);
export const createAdminChannel = (body: ChannelInput) => apiPost<ChatChannel>(BASE, body);
export const updateAdminChannel = (id: string, body: ChannelInput) =>
	apiPatch<ChatChannel>(`${BASE}/${id}`, body);
export const setAdminChannelArchived = (id: string, archived: boolean) =>
	apiPost<ChatChannel>(`${BASE}/${id}/${archived ? "archive" : "unarchive"}`);

/** 可以加进频道的机器人，只含启用的。 */
export const useChannelBots = () =>
	useQuery({
		queryKey: keys.bots,
		queryFn: () => apiGet<{ id: string; name: string }[]>(`${BASE}/bots`),
	});

export const useAdminChannels = () => useQuery({ queryKey: keys.all, queryFn: listAdminChannels });

function useInvalidate() {
	const qc = useQueryClient();
	return () => {
		void qc.invalidateQueries({ queryKey: keys.all });
		// 站长自己也在聊天页看目录。
		void qc.invalidateQueries({ queryKey: ["chat", "channels"] });
	};
}

export const useSaveAdminChannel = () => {
	const invalidate = useInvalidate();
	return useMutation({
		mutationFn: ({ id, body }: { id?: string; body: ChannelInput }) =>
			id ? updateAdminChannel(id, body) : createAdminChannel(body),
		onSuccess: (_, { id }) => {
			invalidate();
			toast.success(id ? "频道已保存" : "频道已创建");
		},
		onError: (error: Error) => toast.error(`保存失败：${error.message}`),
	});
};

export const useArchiveAdminChannel = () => {
	const invalidate = useInvalidate();
	return useMutation({
		mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
			setAdminChannelArchived(id, archived),
		onSuccess: (_, { archived }) => {
			invalidate();
			toast.success(archived ? "频道已归档" : "频道已恢复");
		},
		onError: (error: Error) => toast.error(`操作失败：${error.message}`),
	});
};
