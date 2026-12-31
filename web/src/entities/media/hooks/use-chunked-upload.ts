import { readBlob } from "@shared/lib/read-blob";
import { useCallback, useRef } from "react";
import {
	cancelUpload,
	completeUpload,
	getUploadStatus,
	initUpload,
	uploadChunk,
} from "../api/upload-session";
import { sendChunks } from "../lib/send-chunks";
import { sha256 } from "../lib/sha256";
import { shrinkImage } from "../lib/shrink-image";
import { recordUploadSpeed } from "../lib/upload-speed";
import type { InitUploadResult, UploadMediaFile } from "../model/upload";

/** 分片要小：它和发消息等请求共用一条连接，慢线路上一片没传完，后面的请求都得等。 */
const MIN_CHUNK = 512 * 1024;
/** 大文件按这个片数放大分片，避免请求太多。 */
const MAX_CHUNKS = 200;

/** 分片上传用途与首次初始化的建议分片大小。 */
export interface UseChunkedUploadOptions {
	purpose?: string;
	/** @default 按文件大小决定，从 512 KB 起，最多约 200 片 */
	chunkSize?: number;
	/** 上传前把大图缩小重编码，见 shrinkImage。 */
	shrinkImages?: boolean;
}

/** 单文件上传入口，重试复用同一文件的会话标识。 */
export interface UseChunkedUploadResult {
	uploadFile: UploadMediaFile;
}

interface FileSession {
	id: string;
	hash?: string;
	/** 请求可能已落库，响应丢失后取消仍需清理稳定 ID。 */
	initialized: boolean;
	/** 已确认的会话恢复时只读状态，不重复消耗初始化写额度。 */
	confirmed: boolean;
}

/** 哈希检查、服务端分片续传与合并；取消以服务端确认结果为准。 */
export function useChunkedUpload(options: UseChunkedUploadOptions = {}): UseChunkedUploadResult {
	const purpose = options.purpose ?? "material";
	const shrinkImages = options.shrinkImages ?? false;
	const chunkSize = options.chunkSize;
	const sessions = useRef(new WeakMap<File, FileSession>());
	// 重试要用同一份缩小后的文件，才能续传
	const shrunk = useRef(new WeakMap<File, File>());
	const uploadFile = useCallback<UploadMediaFile>(
		async (source, { onProgress, signal } = {}) => {
			const file = shrinkImages
				? (shrunk.current.get(source) ?? (await shrinkImage(source)))
				: source;
			shrunk.current.set(source, file);
			let session = sessions.current.get(file);
			if (!session) {
				session = { id: crypto.randomUUID(), initialized: false, confirmed: false };
				sessions.current.set(file, session);
			}
			const report = (uploaded: number) =>
				onProgress?.({
					uploaded,
					total: file.size,
					percent: file.size === 0 ? 100 : Math.round((uploaded / file.size) * 100),
				});
			try {
				signal?.throwIfAborted();
				session.hash ??= await sha256(file, signal);
				signal?.throwIfAborted();
				let init: InitUploadResult;
				if (session.confirmed) {
					init = await getUploadStatus(session.id, signal);
				} else {
					session.initialized = true;
					init = await initUpload(
						{
							fileName: file.name,
							fileSize: file.size,
							fileHash: session.hash,
							mimeType: file.type || undefined,
							chunkSize: Math.min(
								32 * 1024 * 1024,
								chunkSize ?? Math.max(MIN_CHUNK, Math.ceil(file.size / MAX_CHUNKS)),
							),
							purpose,
							clientUploadId: session.id,
						},
						signal,
					);
				}
				if (init.instant) {
					if (!init.file_id || !init.url) throw new Error("上传初始化缺少已完成文件信息");
					report(file.size);
					return { file_id: init.file_id, url: init.url };
				}
				if (!init.upload_id) throw new Error("上传初始化未返回会话 ID");
				session.id = init.upload_id;
				if (
					!Number.isInteger(init.chunk_size) ||
					init.chunk_size <= 0 ||
					init.total_chunks !== Math.ceil(file.size / init.chunk_size)
				) {
					throw new Error("服务端返回的分片参数无效");
				}
				session.confirmed = true;
				const uploaded = new Set(init.uploaded_chunks ?? []);
				let uploadedBytes = 0;
				for (let index = 0; index < init.total_chunks; index++) {
					if (uploaded.has(index))
						uploadedBytes += Math.min(
							init.chunk_size,
							file.size - index * init.chunk_size,
						);
				}
				report(uploadedBytes);
				const { upload_id: uploadID, chunk_size: size } = init;
				const started = performance.now();
				await sendChunks({
					pending: Array.from({ length: init.total_chunks }, (_, index) => index).filter(
						(index) => !uploaded.has(index),
					),
					send: async (index, onSent) => {
						const start = index * size;
						const data = await readBlob(
							file.slice(start, Math.min(start + size, file.size)),
							signal,
						);
						// 浏览器报告的字节数可能含请求头
						await uploadChunk(uploadID, index, data, signal, (sent) =>
							onSent(Math.min(sent, data.byteLength)),
						);
						return data.byteLength;
					},
					onProgress: (bytes) => {
						recordUploadSpeed(bytes, performance.now() - started);
						report(uploadedBytes + bytes);
					},
					signal,
				});
				const result = await completeUpload(init.upload_id, signal);
				report(file.size);
				return result;
			} catch (error) {
				if (!signal?.aborted) throw error;
				if (session.initialized) {
					const cancelled = await cancelUpload(session.id);
					if (cancelled.completed) {
						if (!cancelled.file)
							throw new Error("服务端已合并，但未返回文件信息，请刷新素材列表");
						report(file.size);
						return cancelled.file;
					}
				}
				sessions.current.delete(file);
				throw new DOMException("上传已取消", "AbortError");
			}
		},
		[purpose, chunkSize, shrinkImages],
	);
	return { uploadFile };
}
