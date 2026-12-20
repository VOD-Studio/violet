import { emojiKeys } from "@features/emojis/api/keys";
import { apiDelete, apiPatch, apiPost, apiPut } from "@shared/api/request";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
	BatchUpdateGroupStatusRequest,
	BatchUpdateResult,
	CreateEmojiGroupRequest,
	CreateEmojiRequest,
	CreateResourceResult,
	UpdateEmojiGroupRequest,
	UpdateEmojiRequest,
} from "../model/types";
import { adminEmojiKeys } from "./keys";

/** useCreateEmojiGroup - 创建表情分组，POST /admin/emojis/groups */
export const useCreateEmojiGroup = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: CreateEmojiGroupRequest) =>
			apiPost<CreateResourceResult>("/admin/emojis/groups", body),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: adminEmojiKeys.adminGroupList() });
			qc.invalidateQueries({ queryKey: emojiKeys.publicGroups() });
		},
	});
};

/** useUpdateEmojiGroup - 更新表情分组，PATCH /admin/emojis/groups/{id} */
export const useUpdateEmojiGroup = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, body }: { id: number; body: UpdateEmojiGroupRequest; name?: string }) =>
			apiPatch<null>(`/admin/emojis/groups/${id}`, body),
		onSuccess: async () => {
			await Promise.all([
				qc.invalidateQueries({ queryKey: adminEmojiKeys.adminGroupList() }),
				qc.invalidateQueries({ queryKey: emojiKeys.publicGroups() }),
			]);
		},
	});
};

/** useBatchUpdateGroupStatus - 批量启用/禁用分组，PATCH /admin/emojis/groups/batch-status */
export const useBatchUpdateGroupStatus = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (body: BatchUpdateGroupStatusRequest) =>
			apiPatch<BatchUpdateResult>("/admin/emojis/groups/batch-status", body),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: adminEmojiKeys.adminGroupList() });
			qc.invalidateQueries({ queryKey: emojiKeys.publicGroups() });
		},
	});
};

/** useSetEmojiGroupSize - 切换分组尺寸并同步到组内图片表情，PUT /admin/emojis/groups/{id}/size */
export const useSetEmojiGroupSize = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, size }: { id: number; size: 1 | 2 }) =>
			apiPut<null>(`/admin/emojis/groups/${id}/size`, { size }),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: adminEmojiKeys.adminGroups() });
			qc.invalidateQueries({ queryKey: emojiKeys.publicGroups() });
		},
	});
};

/** useDeleteEmojiGroup - 删除表情分组，DELETE /admin/emojis/groups/{id} */
export const useDeleteEmojiGroup = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id }: { id: number }) => apiDelete<null>(`/admin/emojis/groups/${id}`),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: adminEmojiKeys.adminGroupList() });
			qc.invalidateQueries({ queryKey: emojiKeys.publicGroups() });
		},
	});
};

/** useCreateEmoji - 在分组内创建表情，POST /admin/emojis/groups/{id}/emojis */
export const useCreateEmoji = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ groupId, body }: { groupId: number; body: CreateEmojiRequest }) =>
			apiPost<CreateResourceResult>(`/admin/emojis/groups/${groupId}/emojis`, body),
		onSuccess: () => {
			// 分组列表里的数量与封面也要跟着变
			qc.invalidateQueries({ queryKey: adminEmojiKeys.adminGroups() });
			qc.invalidateQueries({ queryKey: emojiKeys.publicGroups() });
		},
	});
};

/** useUpdateEmoji - 更新表情，PATCH /admin/emojis/{id} */
export const useUpdateEmoji = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id, body }: { id: number; groupId?: number; body: UpdateEmojiRequest }) =>
			apiPatch<null>(`/admin/emojis/${id}`, body),
		onSuccess: (_data, { groupId }) => {
			qc.invalidateQueries({ queryKey: emojiKeys.publicGroups() });
			qc.invalidateQueries({ queryKey: adminEmojiKeys.adminGroupList() });
			if (groupId) {
				qc.invalidateQueries({ queryKey: adminEmojiKeys.adminGroupEmojis(groupId) });
			}
		},
	});
};

/** useDeleteEmoji - 删除表情，DELETE /admin/emojis/{id} */
export const useDeleteEmoji = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: ({ id }: { id: number; groupId?: number }) =>
			apiDelete<null>(`/admin/emojis/${id}`),
		onSuccess: (_data, { groupId }) => {
			qc.invalidateQueries({ queryKey: emojiKeys.publicGroups() });
			if (groupId) {
				qc.invalidateQueries({ queryKey: adminEmojiKeys.adminGroupEmojis(groupId) });
			}
		},
	});
};

/** useRefetchBilibiliEmojis - 触发 B站表情重新拉取，POST /admin/emojis/bilibili/refetch */
export const useRefetchBilibiliEmojis = () => {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (cookie: string) => apiPost<null>("/admin/emojis/bilibili/refetch", { cookie }),
		onSuccess: () => {
			qc.invalidateQueries({ queryKey: adminEmojiKeys.refetchStatus() });
		},
	});
};
