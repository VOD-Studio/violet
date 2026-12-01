import {
	type UseChunkedUploadOptions,
	useChunkedUpload as useMediaUpload,
} from "@entities/media/hooks/use-chunked-upload";
import type { UploadProgress } from "@entities/media/model/upload";
import { useCallback } from "react";

export function useChunkedUpload(options?: UseChunkedUploadOptions) {
	const { uploadFile } = useMediaUpload(options);
	return {
		uploadFile: useCallback(
			(file: File, onProgress?: (progress: UploadProgress) => void, signal?: AbortSignal) =>
				uploadFile(file, { onProgress, signal }),
			[uploadFile],
		),
	};
}
