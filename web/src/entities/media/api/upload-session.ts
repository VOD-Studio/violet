import { apiDelete, apiGet, apiPost, apiPut } from "@shared/api/request";
import type {
	CancelUploadResult,
	CompleteUploadResult,
	InitUploadRequest,
	InitUploadResult,
} from "../model/upload";

// 重试由上传方根据服务端状态发起；单次写请求不消耗额外的限流额度。
export const initUpload = (
	opts: InitUploadRequest,
	signal?: AbortSignal,
): Promise<InitUploadResult> =>
	apiPost<InitUploadResult>("/uploads", opts, { signal, "axios-retry": { retries: 0 } });

export const uploadChunk = async (
	uploadId: string,
	index: number,
	data: ArrayBuffer,
	signal?: AbortSignal,
): Promise<void> => {
	await apiPut<null>(`/uploads/${uploadId}/chunks/${index}`, data, {
		signal,
		"axios-retry": { retries: 0 },
		headers: { "Content-Type": "application/octet-stream" },
	});
};

export const completeUpload = (
	uploadId: string,
	signal?: AbortSignal,
): Promise<CompleteUploadResult> =>
	apiPost<CompleteUploadResult>(`/uploads/${uploadId}/complete`, undefined, {
		signal,
		"axios-retry": { retries: 0 },
	});

/** 清理临时会话，不继承已取消的 signal；合并已完成时返回正式文件。 */
export const cancelUpload = (uploadId: string): Promise<CancelUploadResult> =>
	apiDelete<CancelUploadResult>(`/uploads/${uploadId}`, { "axios-retry": { retries: 0 } });

export const getUploadStatus = (
	uploadId: string,
	signal?: AbortSignal,
): Promise<InitUploadResult> =>
	apiGet<InitUploadResult>(`/uploads/${uploadId}`, { signal, "axios-retry": { retries: 0 } });
