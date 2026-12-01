import { describe, expect, it, vi } from "vitest";
import { rewriteImportImages } from "./import-markdown-images";

function selected(path: string, type = "image/png") {
	const file = new File([path], path.split("/").pop() ?? path, { type });
	if (path.includes("/")) Object.defineProperty(file, "webkitRelativePath", { value: path });
	return file;
}

const post = selected("post.md", "text/markdown");

describe("导入 Markdown 图片", () => {
	it("按所选目录解析图片与封面，只替换目的地址，保留空格、标题和 CRLF", async () => {
		const pic = selected("笔记/图/封 面.png");
		const upload = vi.fn(async () => "/uploads/cover.png");
		const original = "# 标题\r\n\r\n> ![**说明**](<../图/封 面.png>  '原题')  \r\n";
		const result = await rewriteImportImages(
			original,
			"../图/封%20面.png",
			selected("笔记/正文/文章.md", "text/markdown"),
			[selected("其他/图/封 面.png"), pic],
			upload,
		);
		expect(result.markdown).toBe(
			"# 标题\r\n\r\n> ![**说明**](</uploads/cover.png>  '原题')  \r\n",
		);
		expect(result.cover).toBe("/uploads/cover.png");
		expect(result.images.map(({ source, status }) => [source, status])).toEqual([
			["../图/封 面.png", "uploaded"],
			["../图/封%20面.png", "uploaded"],
		]);
		expect(upload).toHaveBeenCalledExactlyOnceWith(pic);
	});

	it("只改图片引用：共用定义的普通链接、转义示例、行内代码、围栏和远端图片不变", async () => {
		const unchanged = [
			"[链接][共享] [图片原件](p.png)",
			"\\![转义](p.png) `![示例](p.png)` ![远端](https://example.com/x.png)",
			"![站内](/uploads/x.png)",
			"```md\n![示例][共享]\n<img src='code.png'>\n```",
		].join("\n\n");
		const original = `![**封面**][共享] ![单用][] ![单用]\n\n${unchanged}\n\n[共享]: p.png '题'\n[单用]: <p.png>  "标题"\n`;
		const result = await rewriteImportImages(
			original,
			undefined,
			post,
			[selected("p.png")],
			async () => "/uploads/p.png",
		);
		expect(result.markdown).toBe(
			`![**封面**](/uploads/p.png "题") ![单用][] ![单用]\n\n${unchanged}\n\n[共享]: p.png '题'\n[单用]: </uploads/p.png>  "标题"\n`,
		);
		expect(result.images).toHaveLength(1);
	});

	it("不按文件名猜目录，同一路径重复选择不同文件报告歧义，失败与缺失不改原文", async () => {
		const png = selected("a.png");
		const upload = vi.fn(async () => {
			throw new Error("存储空间不足");
		});
		const original =
			"![未选](no.png) ![歧义](same.png) ![不同目录](other/a.png) ![失败](a.png)";
		const result = await rewriteImportImages(
			original,
			"a.png",
			post,
			[png, selected("same.png"), selected("same.png")],
			upload,
		);
		expect(result.markdown).toBe(original);
		expect(result.cover).toBeUndefined();
		expect(result.images).toEqual([
			{ source: "no.png", status: "missing", detail: expect.any(String) },
			{ source: "same.png", status: "manual", detail: expect.any(String) },
			{ source: "other/a.png", status: "missing", detail: expect.any(String) },
			{ source: "a.png", status: "manual", detail: expect.stringContaining("存储空间不足") },
		]);
		expect(upload).toHaveBeenCalledExactlyOnceWith(png);
	});

	it("不上传不安全路径和类型；HTML 图片仅提示人工替换，不扫描注释和代码示例", async () => {
		const original = [
			"![逃逸](../a.png) ![伪装](bad.png) ![脚本](file:///a.png)",
			"<div><!-- <img src='注释.png'> --><img alt='x > y' src='HTML.png'></div>",
			"`<img src='代码.png'>`",
		].join("\n\n");
		const upload = vi.fn(async () => "/uploads/wrong.png");
		const result = await rewriteImportImages(
			original,
			"absent.png",
			post,
			[selected("a.png"), selected("bad.png", "text/html"), selected("HTML.png")],
			upload,
		);
		expect(result.markdown).toBe(original);
		expect(result.cover).toBeUndefined();
		expect(result.images.map(({ source, status }) => [source, status])).toEqual([
			["../a.png", "manual"],
			["bad.png", "manual"],
			["file:///a.png", "manual"],
			["HTML.png", "manual"],
			["absent.png", "missing"],
		]);
		expect(upload).not.toHaveBeenCalled();
	});
});
