import type { OrphanPreviewParams } from "../model/types";

/**
 * 后台素材引用与孤儿预览的 TanStack Query 缓存键工厂。
 */
export const mediaReferenceKeys = {
	all: ["admin-media-references"] as const,
	orphanPreviews: () => [...mediaReferenceKeys.all, "orphans"] as const,
	orphanPreview: (params: OrphanPreviewParams) =>
		[...mediaReferenceKeys.orphanPreviews(), params] as const,
	fileDetails: () => [...mediaReferenceKeys.all, "file"] as const,
	fileDetail: (fileId: string) => [...mediaReferenceKeys.fileDetails(), fileId] as const,
};
