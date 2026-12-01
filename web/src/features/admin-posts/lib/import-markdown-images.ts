import type { Definition, Image, ImageReference } from "mdast";
import { fromMarkdown, type Handle } from "mdast-util-from-markdown";
import { visit } from "unist-util-visit";

/** 当前文章中本地图片的处理结果；远端和站内图片无需上传，不进入报告。 */
export interface ImportImageResult {
	source: string;
	status: "uploaded" | "missing" | "manual";
	detail: string;
}

type Range = { start: number; end: number };
type Issue = { status: "missing" | "manual"; detail: string };
type ImageUse =
	| { source: string; range: Range; sharedTitle?: string | null }
	| { source: string; detail: string };

function manual(detail: string): Issue {
	return { status: "manual", detail };
}

function webAddress(value: string): boolean {
	if (!value || value.trim() !== value || /[\\\p{Cc}]/u.test(value)) return false;
	if (value.startsWith("///")) return false;
	if (!value.startsWith("/") && !/^https?:\/\//i.test(value)) return false;
	return URL.canParse(value, "https://import.invalid");
}

function htmlImageUses(html: string): ImageUse[] {
	if (!/<img[\s/>]/i.test(html)) return [];
	// template 的内容不连接到文档；解析 HTML 属性、实体与注释，不加载图片或执行脚本。
	const template = document.createElement("template");
	template.innerHTML = html;
	const uses: ImageUse[] = [];
	for (const image of template.content.querySelectorAll("img")) {
		const src = image.getAttribute("src");
		if (src && !webAddress(src)) {
			uses.push({ source: src, detail: "HTML 图片请手动上传并替换 src 地址" });
		}
		const srcset = image.getAttribute("srcset");
		if (srcset || !src) {
			uses.push({ source: srcset || "<img>", detail: "请手动核对 HTML 图片的来源属性" });
		}
	}
	return uses;
}

function imageUses(markdown: string): ImageUse[] {
	const destinations = new Map<Image | Definition, Range>();
	const references = new Map<Image | ImageReference, Range>();
	// mdast 负责节点与引用语义；保留 micromark 的词法偏移，不重新序列化整篇文档。
	const destination: Handle = function (token) {
		const node = this.stack.at(-1);
		if (node?.type !== "image" && node?.type !== "definition") return;
		const start = token.start.offset;
		const end = token.end.offset;
		const wrapped = markdown[start] === "<";
		destinations.set(node, { start: start + Number(wrapped), end: end - Number(wrapped) });
	};
	const tree = fromMarkdown(markdown, {
		mdastExtensions: [
			{
				exit: {
					resourceDestination: destination,
					definitionDestination: destination,
					reference(token) {
						const node = this.stack.at(-1);
						if (node?.type === "image") {
							references.set(node, {
								start: token.start.offset,
								end: token.end.offset,
							});
						}
					},
				},
			},
		],
	});
	const definitions = new Map<string, Definition>();
	const linked = new Set<string>();
	visit(tree, (node) => {
		if (node.type === "definition" && !definitions.has(node.identifier)) {
			definitions.set(node.identifier, node);
		} else if (node.type === "linkReference") {
			linked.add(node.identifier);
		}
	});

	const uses: ImageUse[] = [];
	const usedDefinitions = new Set<Definition>();
	visit(tree, (node) => {
		if (node.type === "html") {
			uses.push(...htmlImageUses(node.value));
			return;
		}
		if (node.type !== "image" && node.type !== "imageReference") return;
		const target = node.type === "image" ? node : definitions.get(node.identifier);
		if (!target) return;
		if (node.type === "imageReference" && linked.has(node.identifier)) {
			// 普通链接仍使用原定义，仅把图片的引用后缀改成内联目的地址。
			const end = node.position?.end.offset;
			if (end !== undefined) {
				uses.push({
					source: target.url,
					range: references.get(node) ?? { start: end, end },
					sharedTitle: target.title ?? null,
				});
			}
			return;
		}
		if (target.type === "definition") {
			if (usedDefinitions.has(target)) return;
			usedDefinitions.add(target);
		}
		const range = destinations.get(target);
		if (range) uses.push({ source: target.url, range });
		else uses.push({ source: target.url, detail: "图片缺少可替换的目的地址" });
	});
	return uses;
}

function selectedImage(
	source: string,
	sourceFile: File,
	assets: Map<string, File[]>,
): File | Issue {
	if (
		!source ||
		/[\\?#:\p{Cc}]/u.test(source) ||
		source.startsWith("/") ||
		source.startsWith("~/")
	) {
		return manual("请使用所选目录内的相对图片路径，不含协议、反斜杠、查询或片段");
	}
	const parts = sourceFile.webkitRelativePath?.split("/").slice(0, -1) ?? [];
	const rootDepth = parts.length ? 1 : 0;
	for (const raw of source.split("/")) {
		let segment: string;
		try {
			segment = decodeURIComponent(raw);
		} catch {
			return manual("图片路径含无效的百分号编码");
		}
		if (!segment || /[\\/:\p{Cc}]/u.test(segment))
			return manual("图片路径含不安全的分隔符或字符");
		if (segment === ".") continue;
		if (segment === "..") {
			if (parts.length <= rootDepth) return manual("图片路径超出所选目录");
			parts.pop();
		} else {
			parts.push(segment);
		}
	}
	const path = parts.join("/");
	const extension = /\.(png|jpe?g|webp|gif)$/i.exec(path)?.[1].toLowerCase();
	if (!extension) return manual("自动上传仅支持 PNG、JPEG、GIF、WebP 位图");
	const mime = `image/${extension === "jpg" ? "jpeg" : extension}`;
	const matches = assets.get(path);
	if (!matches?.length) {
		return { status: "missing", detail: `未选中 ${path}；请保留相对路径选择目录` };
	}
	if (matches.length !== 1) return manual(`所选文件中有多个 ${path}，无法唯一确定图片`);
	const [file] = matches;
	if (file.type && file.type !== mime) return manual(`文件类型 ${file.type} 与图片扩展名不符`);
	return file;
}

function markdownUrl(url: string): string {
	return url
		.replace(/[ ()<>"']/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
		.replaceAll("&", "&amp;");
}

function inlineTitle(title: string | null): string {
	if (title === null) return "";
	const escaped = title
		.replaceAll("&", "&amp;")
		.replace(/[\\"]/g, "\\$&")
		.replaceAll("\r", "&#13;")
		.replaceAll("\n", "&#10;");
	return ` "${escaped}"`;
}

/**
 * 按原文位置替换用户选中的本地图片；只上传一次同一 File，绝不请求源地址。
 * @returns 缺失或需手动处理的正文保留原文；本地封面未上传时不返回封面地址。
 */
export async function rewriteImportImages(
	markdown: string,
	cover: string | undefined,
	sourceFile: File,
	assets: readonly File[],
	upload: (file: File) => Promise<string>,
): Promise<{ markdown: string; cover?: string; images: ImportImageResult[] }> {
	// 普通文字稿不建第二棵 Markdown 树，也不索引整批备选图片。
	const hasImages = markdown.includes("![") || /<img[\s/>]/i.test(markdown);
	if (!hasImages && (cover === undefined || webAddress(cover)))
		return { markdown, cover, images: [] };
	const selected = new Map<string, File[]>();
	for (const file of new Set(assets)) {
		const path = file.webkitRelativePath || file.name;
		const entries = selected.get(path);
		if (entries) entries.push(file);
		else selected.set(path, [file]);
	}
	const uploaded = new Map<File, string | Issue>();
	const reports = new Map<string, ImportImageResult>();
	async function resolve(source: string): Promise<string | undefined> {
		if (webAddress(source)) return source;
		const key = `图片:${source}`;
		const file = selectedImage(source, sourceFile, selected);
		if ("status" in file) {
			reports.set(key, { source, ...file });
			return;
		}
		let result = uploaded.get(file);
		if (result === undefined) {
			try {
				const url = await upload(file);
				result = webAddress(url) ? url : manual("上传未返回可用的图片地址");
			} catch (error) {
				result = manual(
					`上传失败：${error instanceof Error ? error.message : String(error)}`,
				);
			}
			uploaded.set(file, result);
		}
		if (typeof result !== "string") {
			reports.set(key, { source, ...result });
			return;
		}
		reports.set(key, { source, status: "uploaded", detail: `已上传至 ${result}` });
		return result;
	}

	const edits: (Range & { text: string })[] = [];
	const bom = markdown.startsWith("\uFEFF") ? 1 : 0;
	for (const use of hasImages ? imageUses(markdown.slice(bom)) : []) {
		if ("detail" in use) {
			reports.set(`手动:${use.source}`, {
				source: use.source,
				status: "manual",
				detail: use.detail,
			});
			continue;
		}
		const url = await resolve(use.source);
		if (url === undefined || url === use.source) continue;
		const dest = markdownUrl(url);
		const text =
			use.sharedTitle === undefined ? dest : `(${dest}${inlineTitle(use.sharedTitle)})`;
		edits.push({ start: use.range.start + bom, end: use.range.end + bom, text });
	}
	// 定义可位于引用之前或之后，按原文偏移单次拼接，避免前一处替换改变后续位置。
	edits.sort((a, b) => a.start - b.start);
	const chunks: string[] = [];
	let cursor = 0;
	for (const edit of edits) {
		chunks.push(markdown.slice(cursor, edit.start), edit.text);
		cursor = edit.end;
	}
	chunks.push(markdown.slice(cursor));
	const resolvedCover = cover === undefined ? undefined : await resolve(cover);
	return { markdown: chunks.join(""), cover: resolvedCover, images: [...reports.values()] };
}
