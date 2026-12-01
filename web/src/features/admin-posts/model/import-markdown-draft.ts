import type { UploadMediaFile } from "@entities/media/model/upload";
import { ApiError } from "@shared/api/error";
import { readBlob } from "@shared/lib/read-blob";
import { createMarkdownDraft, prepareMarkdownImport } from "../api/client";
import { splitImportFile } from "../lib/import-front-matter";
import { rewriteImportImages } from "../lib/import-markdown-images";
import type { ImportImageResult, MarkdownImportResult } from "./types";

// 预检接口每次最多接收 16 份文件头；正文仍逐篇读取。
const metadataBatchSize = 16;

interface MarkdownImportBatch {
	files: readonly File[];
	assets: readonly File[];
	uploadFile: UploadMediaFile;
	onStart: (file: File) => void;
	onResult: (file: File, result: MarkdownImportResult) => void;
	signal: AbortSignal;
}

/** 同一批顺序写入，合并元数据请求，并复用成功的图片上传。 */
export async function importMarkdownFiles({
	files,
	assets,
	uploadFile,
	onStart,
	onResult,
	signal,
}: MarkdownImportBatch) {
	const uploads = new Map<File, string>();
	const uploadOnce = async (file: File) => {
		const cached = uploads.get(file);
		if (cached !== undefined) return cached;
		const { url } = await uploadFile(file, { signal });
		uploads.set(file, url);
		return url;
	};
	for (let offset = 0; offset < files.length; offset += metadataBatchSize) {
		signal.throwIfAborted();
		const entries = (
			await Promise.all(
				files.slice(offset, offset + metadataBatchSize).map(async (file) => {
					try {
						return await splitImportFile(file, signal);
					} catch (error) {
						signal.throwIfAborted();
						onResult(file, {
							ok: false,
							error:
								error instanceof TypeError
									? "文件不是有效的 UTF-8"
									: error instanceof Error
										? error.message
										: "无法读取文件头",
							images: [],
							ignored: [],
						});
						return undefined;
					}
				}),
			)
		).filter((entry) => entry !== undefined);
		if (!entries.length) continue;
		const metadata = await prepareMarkdownImport(
			entries.map(({ file, frontMatter }) => ({
				filename: file.name,
				front_matter: frontMatter,
			})),
			signal,
		);
		for (const [index, { file, body }] of entries.entries()) {
			signal.throwIfAborted();
			onStart(file);
			const source = metadata[index];
			const ignored = source?.ignored ?? [];
			let images: ImportImageResult[] = [];
			try {
				if (!source) throw new Error("服务器未返回此文件的元数据");
				if ("error" in source) throw new Error(source.error);
				const bytes = await readBlob(body, signal);
				let markdown: string;
				try {
					markdown = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
				} catch {
					throw new Error("无法按 UTF-8 读取，请转换文件编码后重试");
				}
				const rewritten = await rewriteImportImages(
					markdown,
					source.cover,
					file,
					assets,
					uploadOnce,
				);
				images = rewritten.images;
				signal.throwIfAborted();
				if (source.cover && !rewritten.cover)
					throw new Error(
						`封面 ${source.cover} 未就绪。请补选图片或修改 cover 后重新导入。`,
					);
				const post = await createMarkdownDraft(
					{
						title: source.title,
						slug: source.slug,
						tags: source.tags,
						series: source.series,
						canonical_url: source.canonical_url,
						cover_image: rewritten.cover,
						content_md: rewritten.markdown,
					},
					signal,
				);
				onResult(file, {
					ok: true,
					id: post.id,
					title: post.title,
					inSeries: Boolean(source.series),
					images,
					ignored,
				});
			} catch (error) {
				signal.throwIfAborted();
				const details =
					error instanceof ApiError && error.details
						? Object.entries(error.details).map(
								([field, messages]) => `${field}：${messages.join("、")}`,
							)
						: [];
				const message = [
					error instanceof Error ? error.message : "未能导入文件",
					...details,
				].join("；");
				onResult(file, { ok: false, error: message, images, ignored });
			}
		}
	}
}
