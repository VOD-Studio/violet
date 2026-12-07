import { mediaCatalogKeys } from "@entities/media/api/keys";
import type { MediaFile } from "@entities/media/model/types";
import { apiDelete, apiPatch, apiPost } from "@shared/api/request";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
	BatchDeleteMediaResult,
	MediaReferenceAudit,
	UpdateMediaRequest,
} from "../model/types";
import { mediaReferenceKeys } from "./keys";

/**
 * useAdminDeleteFile - admin 删除素材 mutation
 *
 * 对接 DELETE /admin/media/{id}，需 media:delete 权限。
 * 若素材仍被任意权威来源持有，后端返回 409 并携带具体持有来源说明。
 */
export const useAdminDeleteFile = () => {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => apiDelete<null>(`/admin/media/${id}`),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: mediaCatalogKeys.lists() });
			queryClient.invalidateQueries({ queryKey: mediaReferenceKeys.all });
		},
	});
};

/**
 * useBatchDeleteMedia - admin 批量删除素材 mutation
 *
 * 对接 POST /admin/media/batch-delete，需 media:delete 权限。
 * 返回成功删除数、跳过数及因引用被拦截的明细列表。
 */
export const useBatchDeleteMedia = () => {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (ids: string[]) =>
			apiPost<BatchDeleteMediaResult>("/admin/media/batch-delete", { ids }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: mediaCatalogKeys.lists() });
			queryClient.invalidateQueries({ queryKey: mediaReferenceKeys.all });
		},
	});
};

/**
 * useUpdateMediaMetadata - 更新素材元数据 mutation
 *
 * 对接 PATCH /admin/media/{id}，需 media:upload 权限。
 * 更新 alt_text/category/original_name，成功后失效列表与引用详情。
 */
export const useUpdateMediaMetadata = () => {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ id, data }: { id: string; data: UpdateMediaRequest }) =>
			apiPatch<MediaFile>(`/admin/media/${id}`, data),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: mediaCatalogKeys.lists() });
			queryClient.invalidateQueries({ queryKey: mediaReferenceKeys.all });
		},
	});
};

/**
 * useReconcileMediaReferences - 触发全站素材引用核对与回填 mutation
 *
 * 对接 POST /admin/media/references/reconcile，需 media:delete 权限。
 * 完成后失效目录列表、孤儿预览与单素材引用详情缓存。
 */
export const useReconcileMediaReferences = () => {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: () => apiPost<MediaReferenceAudit>("/admin/media/references/reconcile"),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: mediaCatalogKeys.lists() });
			queryClient.invalidateQueries({ queryKey: mediaReferenceKeys.all });
		},
	});
};
