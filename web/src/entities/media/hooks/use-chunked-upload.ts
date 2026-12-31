import { useMemo } from "react";
import { type ChunkedUploadOptions, createChunkedUpload } from "../lib/chunked-upload";
import type { UploadMediaFile } from "../model/upload";

/** 单文件上传入口，重试复用同一文件的会话标识。 */
export interface UseChunkedUploadResult {
	uploadFile: UploadMediaFile;
}

/** createChunkedUpload 的组件入口，选项不变时一直是同一个上传函数。 */
export function useChunkedUpload({
	purpose,
	chunkSize,
	shrinkImages,
}: ChunkedUploadOptions = {}): UseChunkedUploadResult {
	const uploadFile = useMemo(
		() => createChunkedUpload({ purpose, chunkSize, shrinkImages }),
		[purpose, chunkSize, shrinkImages],
	);
	return { uploadFile };
}
