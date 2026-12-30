import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "@shared/api/request";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { ChatConversation, ChatMessage, RoomManagement, RoomRules } from "../model/types";
import { chatKeys, chatQueryMeta } from "./keys";

const path = (id: string) => `/chat/conversations/${id}`;

/** 加入申请、举报、不能再加入的名单和操作记录，房主、房管和频道管理员能看。 */
export const useRoomManagement = (id: string) =>
	useQuery({
		meta: chatQueryMeta,
		queryKey: chatKeys.management(id),
		queryFn: () => apiGet<RoomManagement>(`${path(id)}/management`),
	});

/** 改完后会话、成员和管理页一起刷新。 */
function useRoomAction<Input>(run: (input: Input) => Promise<unknown>, id: string, failed: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: run,
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: chatKeys.members(id) });
			void qc.invalidateQueries({ queryKey: chatKeys.conversation(id), exact: true });
			void qc.invalidateQueries({ queryKey: chatKeys.conversations() });
			return qc.invalidateQueries({ queryKey: chatKeys.management(id) });
		},
		onError: (error: Error) => toast.error(failed, { description: error.message }),
	});
}

/** 开关先拨过去，没改成再拨回来。 */
export function useSetRoomRules(id: string) {
	const qc = useQueryClient();
	const key = chatKeys.conversation(id);
	return useMutation({
		mutationFn: (rules: Partial<RoomRules>) =>
			apiPatch<ChatConversation>(`${path(id)}/rules`, rules),
		onMutate: async (rules) => {
			await qc.cancelQueries({ queryKey: key, exact: true });
			const before = qc.getQueryData<ChatConversation>(key);
			if (before) qc.setQueryData<ChatConversation>(key, { ...before, ...rules });
			return before;
		},
		onError: (error, _rules, before) => {
			if (before) qc.setQueryData(key, before);
			toast.error("没改成", { description: error.message });
		},
		onSettled: () => {
			void qc.invalidateQueries({ queryKey: key, exact: true });
			void qc.invalidateQueries({ queryKey: chatKeys.conversations() });
			return qc.invalidateQueries({ queryKey: chatKeys.management(id) });
		},
	});
}

export const useDecideJoin = (id: string) =>
	useRoomAction(
		({ userId, accept }: { userId: string; accept: boolean }) =>
			apiPost<null>(`${path(id)}/join-requests/${userId}`, { accept }),
		id,
		"没处理成",
	);

export const useUnbanMember = (id: string) =>
	useRoomAction((userId: string) => apiDelete<null>(`${path(id)}/bans/${userId}`), id, "没放行");

export const useResolveReports = (id: string) =>
	useRoomAction(
		(messageID: string) => apiDelete<null>(`${path(id)}/messages/${messageID}/report`),
		id,
		"没处理成",
	);

export const useTransferOwner = (id: string) =>
	useRoomAction(
		(userId: string) => apiPut<null>(`${path(id)}/owner`, { user_id: userId }),
		id,
		"没转出去",
	);

/** 把消息交给房主和房管看，频道里由站长处理。 */
export const useReportMessage = () =>
	useMutation({
		mutationFn: ({ message, reason }: { message: ChatMessage; reason: string }) =>
			apiPost<null>(`${path(message.conversation_id)}/messages/${message.id}/report`, {
				reason,
			}),
		onError: (error) => toast.error("没举报成功", { description: error.message }),
	});
