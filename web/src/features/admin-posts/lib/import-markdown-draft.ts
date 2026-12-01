import type { PostDetail } from "@entities/post/model/types";
import { readBlob } from "@features/upload/lib/read-blob";
import { ApiError } from "@shared/api/error";
import { apiPost } from "@shared/api/request";
import { splitImportFile } from "./import-front-matter";
import { type ImportImageResult, rewriteImportImages } from "./import-markdown-images";

export type MarkdownImportResult = { images: ImportImageResult[]; ignored: string[] } & (
	| { ok: true; id: string; title: string; inSeries: boolean }
	| { ok: false; error: string }
);

interface Metadata {
	title: string;
	slug?: string;
	tags?: string[];
	series?: string;
	cover?: string;
	canonical_url?: string;
	ignored?: string[];
	error?: string;
}

/** 同一批顺序写入，合并元数据请求，并复用成功的图片上传。 */
export async function importMarkdownFiles(
	files: readonly File[],
	assets: readonly File[],
	upload: (file: File) => Promise<string>,
	started: (file: File) => void,
	finished: (file: File, result: MarkdownImportResult) => void,
	signal: AbortSignal,
) {
	const uploads = new Map<File, string>();
	const uploadOnce = async (file: File) => {
		const cached = uploads.get(file);
		if (cached !== undefined) return cached;
		const url = await upload(file);
		uploads.set(file, url);
		return url;
	};
	for (let offset = 0; offset < files.length; offset += 16) {
		signal.throwIfAborted();
		const entries = (
			await Promise.all(
				files.slice(offset, offset + 16).map(async (file) => {
					try {
						return await splitImportFile(file, signal);
					} catch (error) {
						signal.throwIfAborted();
						finished(file, {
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
		const metadata = await apiPost<Metadata[]>(
			"/admin/posts/import-markdown/prepare",
			{
				files: entries.map(({ file, frontMatter }) => ({
					filename: file.name,
					front_matter: frontMatter,
				})),
			},
			{ signal },
		);
		for (const [index, { file, body }] of entries.entries()) {
			signal.throwIfAborted();
			started(file);
			const source = metadata[index];
			const ignored = source?.ignored ?? [];
			let images: ImportImageResult[] = [];
			try {
				if (!source || source.error)
					throw new Error(source?.error ?? "服务器未返回此文件的元数据");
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
				const post = await apiPost<PostDetail>(
					"/admin/posts/import-markdown",
					{
						title: source.title,
						slug: source.slug,
						tags: source.tags,
						series: source.series,
						canonical_url: source.canonical_url,
						cover_image: rewritten.cover,
						content_md: rewritten.markdown,
					},
					{ signal },
				);
				finished(file, {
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
				finished(file, { ok: false, error: message, images, ignored });
			}
		}
	}
}
