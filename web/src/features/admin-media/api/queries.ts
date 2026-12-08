import { apiGet } from "@shared/api/request";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type {
	FileReferencesDetail,
	OrphanPreviewParams,
	OrphanPreviewResponse,
} from "../model/types";
import { mediaReferenceKeys } from "./keys";

/**
 * useOrphanPreview - 获取只读孤儿候选预览
 *
 * 对接 GET /admin/media/orphans/preview，仅读取不改动内容或删除文件。
 */
export function useOrphanPreview(params: OrphanPreviewParams, enabled = true) {
	return useQuery({
		queryKey: mediaReferenceKeys.orphanPreview(params),
		queryFn: () =>
			apiGet<OrphanPreviewResponse>("/admin/media/orphans/preview", {
				params: {
					protection_days: params.protection_days,
					state: params.state || undefined,
					page: params.page,
					limit: params.limit,
				},
			}),
		enabled,
		placeholderData: keepPreviousData,
	});
}

/**
 * useMediaReferences - 查询单个素材的权威持有来源与安全删除判定
 *
 * 对接 GET /admin/media/{id}/references。
 */
export function useMediaReferences(fileId: string | null) {
	return useQuery({
		queryKey: mediaReferenceKeys.fileDetail(fileId ?? ""),
		queryFn: () => apiGet<FileReferencesDetail>(`/admin/media/${fileId}/references`),
		enabled: Boolean(fileId),
	});
}
