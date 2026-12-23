/** 初始化分片会话；提供文件哈希可恢复已有会话或直接命中已上传文件。 */
export interface InitUploadRequest {
	/** 取消和初始化并发时，服务端用同一 ID 阻止迟到的初始化。 */
	clientUploadId?: string;
	fileName: string;
	/** 字节数。 */
	fileSize: number;
	fileHash?: string;
	mimeType?: string;
	/** 建议分片字节数，恢复时以服务端返回的大小为准。 */
	chunkSize?: number;
	/** 未指定时使用 material。 */
	purpose?: string;
}

/** 秒传命中时返回 file_id 和 url，否则返回会话 ID 与已收到的分片索引。 */
export interface InitUploadResult {
	instant: boolean;
	file_id?: string;
	url?: string;
	upload_id?: string;
	chunk_size: number;
	total_chunks: number;
	uploaded_chunks: number[];
}

/** 秒传或合并成功后的正式媒体文件。 */
export interface CompleteUploadResult {
	file_id: string;
	url: string;
	thumbnail?: string;
	width?: number;
	height?: number;
}

/** 取消与合并竞争时，以服务端持久化结果为准。 */
export interface CancelUploadResult {
	completed: boolean;
	file?: CompleteUploadResult;
}

/** 已保存的分片加上正在发送的字节数、文件总字节数与百分比；分片失败时会退回。 */
export interface UploadProgress {
	uploaded: number;
	total: number;
	percent: number;
}

/** 上传单个文件；重试时传入同一 File 即可复用分片会话。 */
export type UploadMediaFile = (
	file: File,
	options?: { signal?: AbortSignal; onProgress?: (progress: UploadProgress) => void },
) => Promise<CompleteUploadResult>;
