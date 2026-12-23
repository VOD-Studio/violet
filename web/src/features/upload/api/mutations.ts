import type { ReplaceMediaResult, ThumbnailUploadResult } from "@features/upload/model/types";
import { apiUpload } from "@shared/api/request";
import { useMutation } from "@tanstack/react-query";

/**
 * uploadThumbnail - 上传缩略图底层请求函数
 *
 * 对接 POST /uploads/thumbnail，multipart/form-data，
 * 字段：file（缩略图）+ fileId（所属媒体 ID）。
 * 上传成功后的缓存失效由调用方按所属 slice 的 key 自行处理。
 *
 * @param id 媒体 ID
 * @param file 缩略图文件
 */
export const uploadThumbnail = async (id: string, file: File): Promise<ThumbnailUploadResult> => {
	const form = new FormData();
	form.append("file", file);
	form.append("fileId", id);
	return apiUpload<ThumbnailUploadResult>("post", "/uploads/thumbnail", form);
};

/**
 * useUploadThumbnail - 上传缩略图 mutation
 *
 * 不内置 invalidate：缩略图关联的列表 key 属消费方 slice（media/admin-media），
 * 由调用方在 onSuccess 自行失效。
 */
export const useUploadThumbnail = () =>
	useMutation({
		mutationFn: ({ id, file }: { id: string; file: File }) => uploadThumbnail(id, file),
	});

/**
 * replaceMediaFile - 覆盖素材原图底层请求函数
 *
 * 对接 POST /uploads/replace，multipart/form-data，
 * 字段：file（裁剪后新文件）+ fileId（目标素材 ID）。
 * 仅 owner 可覆盖自己上传的素材，GIF 拒绝。
 */
export const replaceMediaFile = async (fileId: string, file: File): Promise<ReplaceMediaResult> => {
	const form = new FormData();
	form.append("file", file);
	form.append("fileId", fileId);
	return apiUpload<ReplaceMediaResult>("post", "/uploads/replace", form);
};

/**
 * useReplaceMediaFile - 覆盖素材原图 mutation
 *
 * 不内置 invalidate：素材列表 key 属 admin-media slice，
 * 由调用方在 onSuccess 自行失效。
 */
export const useReplaceMediaFile = () =>
	useMutation({
		mutationFn: ({ fileId, file }: { fileId: string; file: File }) =>
			replaceMediaFile(fileId, file),
	});
