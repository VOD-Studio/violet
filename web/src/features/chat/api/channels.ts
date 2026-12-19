/**
 * 公开频道：目录、预览与加入。退出与静音沿用会话接口。
 */
import { apiGet, apiGetPaged, apiPost } from "@shared/api/request";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ChatChannel, ChatConversation, ChatMessage } from "../model/types";
import { chatKeys } from "./keys";

export const fetchChatChannels = () => apiGet<ChatChannel[]>("/chat/channels");

/** 未加入也能预览最近 30 条，新的在前。 */
export const fetchChannelPreview = (id: string) =>
	apiGetPaged<ChatMessage>(`/chat/channels/${id}/messages`);

export const joinChatChannel = (id: string) =>
	apiPost<ChatConversation>(`/chat/channels/${id}/join`);

export const useChatChannels = (enabled = true) =>
	useQuery({
		queryKey: chatKeys.channels(),
		queryFn: fetchChatChannels,
		enabled,
		staleTime: 30_000,
	});

export const useChannelPreview = (id: string | null) =>
	useQuery({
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
	});
};
