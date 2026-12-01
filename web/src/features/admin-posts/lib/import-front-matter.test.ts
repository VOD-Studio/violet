import { readBlob } from "@features/upload/lib/read-blob";
import { describe, expect, it } from "vitest";
import { splitImportFile } from "./import-front-matter";

const signal = new AbortController().signal;

describe("导入文件的元数据边界", () => {
	it("含 BOM、多字节标题和 CRLF 的头部跨过首块也不截断正文", async () => {
		const frontMatter = `title: ${"雪".repeat(1600)}\r\n`;
		const body = "\r\n```md\r\n---\r\n```\r\n\r\n";
		const file = new File([`\uFEFF---\r\n${frontMatter}---\r\n${body}`], "跨块.md");
		const parts = await splitImportFile(file, signal);
		expect(parts.frontMatter).toBe(frontMatter);
		expect(new TextDecoder().decode(await readBlob(parts.body))).toBe(body);
	});

	it("区分 Markdown 起始分隔线和未闭合的元数据", async () => {
		const body = "---\n\n# 正文\n";
		const plain = await splitImportFile(new File([body], "正文.md"), signal);
		expect(new TextDecoder().decode(await readBlob(plain.body))).toBe(body);
		await expect(
			splitImportFile(new File(["---\ntitle: 漏了分隔符\n"], "损坏.md"), signal),
		).rejects.toThrow("缺少结束行");
	});
});
