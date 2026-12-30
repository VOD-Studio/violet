/**
 * 公开频道：目录、预览与加入。退出与静音沿用会话接口。
 */
import { apiGet, apiGetPaged, apiPost } from "@shared/api/request";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ChatChannel, ChatConversation, ChatMessage } from "../model/types";
import { chatKeys, chatQueryMeta } from "./keys";

export const fetchChatChannels = () => apiGet<ChatChannel[]>("/chat/channels");

/** 未加入也能预览最近 30 条，新的在前。 */
export const fetchChannelPreview = (id: string) =>
	apiGetPaged<ChatMessage>(`/chat/channels/${id}/messages`);

export const joinChatChannel = (id: string) =>
	apiPost<ChatConversation>(`/chat/channels/${id}/join`);

/**
 * 目录开着时按这个间隔重新读取：站长改名、归档频道只推送给在场成员，
 * 还没加入的人靠定时刷新看到最新目录。
 */
export const CHANNEL_DIRECTORY_REFRESH_MS = 60_000;

export const useChatChannels = (enabled = true) =>
	useQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.channels(),
		queryFn: fetchChatChannels,
		enabled,
		staleTime: 30_000,
		refetchInterval: CHANNEL_DIRECTORY_REFRESH_MS,
	});

export const useChannelPreview = (id: string | null) =>
	useQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.channelPreview(id ?? ""),
		queryFn: () => fetchChannelPreview(id ?? ""),
		enabled: Boolean(id),
	});

/** 加入后刷新会话列表与目录，调用方随后切到该会话。 */
export const useJoinChatChannel = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: joinChatChannel,
		onSuccess: async () => {
			void qc.invalidateQueries({ queryKey: chatKeys.channels() });
			await qc.invalidateQueries({ queryKey: chatKeys.conversations() });
		},
		// 加入失败多半是目录过期（频道刚被归档或删除），重新读取目录与预览
		onError: () => {
			void qc.invalidateQueries({ queryKey: chatKeys.channels() });
		},
	});
};
