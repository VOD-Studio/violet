import type { MediaFile } from "@entities/media/model/types";

export type { CompleteUploadResult } from "@entities/media/model/upload";

/**
 * InstantCheckQuery - 秒传检查查询参数
 *
 * 对接 GET /uploads/instant，后端 handler 要求 hash 非空。
 */
export interface InstantCheckQuery {
	/** 文件哈希，必填 */
	hash: string;
}

/**
 * InstantCheckResult - 秒传检查结果
 *
 * exists 为 false 时 file 为 null。
 */
export interface InstantCheckResult {
	/** 命中的文件信息，未命中为 null */
	file: MediaFile | null;
	/** 是否命中已存在文件 */
	exists: boolean;
}

/**
 * ThumbnailUploadResult - 缩略图上传结果
 *
 * 对接 POST /uploads/thumbnail，后端返回缩略图可访问 URL。
 */
export interface ThumbnailUploadResult {
	/** 缩略图 URL */
	thumbnail: string;
}

/**
 * ReplaceMediaResult - 覆盖素材原图结果
 *
 * 对接 POST /uploads/replace，后端返回更新后的素材记录(FileDTO 子集)。
 */
export interface ReplaceMediaResult {
	id: string;
	url: string;
	thumbnail?: string;
	mime_type: string;
	updated_at: string;
}
