import { readBlob } from "@features/upload/lib/read-blob";

// 与服务端元数据上限一致；探测额外留出 BOM 和两行分隔符。
const headerLimit = 64 * 1024;

/** 只扫描文件头。返回的 Blob 切片不复制正文，读取下一篇时无需保留上一篇的源码。 */
export async function splitImportFile(file: File, signal: AbortSignal) {
	const prefix = async (length: number) => {
		const bytes = await readBlob(file.slice(0, length), signal);
		// 保留 BOM 以计算正确的字节偏移，stream 避免截断多字节字符时误判编码。
		return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes, {
			stream: length < file.size,
		});
	};
	let text = await prefix(4096);
	const opening = /^\uFEFF?---[\t ]*(?:\r?\n|$)/.exec(text);
	if (!opening) return { file, body: file, frontMatter: "" };
	const closing = /^(?:---|\.\.\.)[\t ]*(?:\r?\n|$)/gm;
	closing.lastIndex = opening[0].length;
	let end = closing.exec(text);
	if ((!end || end.index + end[0].length === text.length) && file.size > 4096) {
		text = await prefix(headerLimit + 128);
		closing.lastIndex = opening[0].length;
		end = closing.exec(text);
	}
	if (!end) {
		// 单独的首行分隔线也是合法 Markdown；只有看起来在声明字段才报未闭合。
		if (!/^[\w-]+[ \t]*:/m.test(text.slice(opening[0].length)))
			return { file, body: file, frontMatter: "" };
		throw new Error("front matter 缺少结束行 ---，或超过 64 KiB");
	}
	const frontMatter = text.slice(opening[0].length, end.index);
	const offset = new TextEncoder().encode(text.slice(0, closing.lastIndex)).length;
	return { file, body: file.slice(offset), frontMatter };
}
