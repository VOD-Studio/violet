import { expect, it, vi } from "vitest";
import { createVideoUpload, knownVideoInfo, readVideoInfo } from "../compress-video";

const clip = () => new File(["video"], "a.mp4", { type: "video/mp4" });

it("浏览器没有视频编解码接口时当作不能压，直接上传原片", async () => {
	const file = clip();
	expect(knownVideoInfo(file)).toBeUndefined();
	expect((await readVideoInfo(file)).canCompress).toBe(false);
	expect(knownVideoInfo(file)?.canCompress).toBe(false);

	const upload = vi.fn(async (_: File, onPercent: (percent: number) => void) => {
		onPercent(60);
		return "done";
	});
	const report = vi.fn();
	const run = createVideoUpload("720p", upload);
	await expect(run(file, report, new AbortController().signal)).resolves.toBe("done");
	expect(upload.mock.calls[0][0]).toBe(file);
	// 没有压缩这一步，进度从头算
	expect(report).toHaveBeenLastCalledWith(60, { kind: "upload", percent: 60 });
});

it("压不了又超过 50 MB 的视频不上传，说明原因", async () => {
	const file = clip();
	Object.defineProperty(file, "size", { value: 60 * 1024 * 1024 });
	const upload = vi.fn();
	await expect(
		createVideoUpload("720p", upload)(file, vi.fn(), new AbortController().signal),
	).rejects.toThrow("视频大小不能超过 50MB");
	expect(upload).not.toHaveBeenCalled();
});
