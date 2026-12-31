import { describe, expect, it } from "vitest";
import {
	formatMegabytes,
	formatUploadTime,
	planVideo,
	summarizeVideos,
	type VideoInfo,
	videoTarget,
} from "../video-quality";

const MB = 1024 * 1024;
const info = (patch: Partial<VideoInfo> = {}): VideoInfo => ({
	width: 3840,
	height: 2160,
	duration: 23,
	audioBitrate: 128_000,
	canCompress: true,
	...patch,
});
const source = (size: number, patch?: Partial<VideoInfo>) => ({
	info: info(patch),
	size: size * MB,
});
const choices = (...sources: ReturnType<typeof source>[]) =>
	summarizeVideos(sources, "720p").choices.map(({ quality, disabled }) =>
		disabled ? `${quality} 不可选` : quality,
	);

describe("videoTarget", () => {
	it("按短边缩小，横竖都一样，边长是偶数，不放大", () => {
		expect(videoTarget(info(), "720p")).toMatchObject({ width: 1280, height: 720 });
		expect(videoTarget(info({ width: 1080, height: 1921 }), "720p")).toMatchObject({
			width: 720,
			height: 1280,
		});
		expect(videoTarget(info({ width: 641, height: 361 }), "720p")).toMatchObject({
			width: 642,
			height: 362,
		});
	});
});

describe("planVideo", () => {
	it("默认压到 720p，23 秒约 4 MB", () => {
		const plan = planVideo(source(38), "720p");
		expect(plan.quality).toBe("720p");
		expect(formatMegabytes(plan.bytes)).toBe("4 MB");
	});

	it("原片本来就小、浏览器压不了时发原片", () => {
		expect(planVideo(source(3), "720p")).toEqual({ quality: "original", bytes: 3 * MB });
		expect(planVideo(source(38, { canCompress: false }), "720p").quality).toBe("original");
	});

	it("原片超过上限时改成压缩，压完还超过就发不了", () => {
		expect(planVideo(source(186), "original").quality).toBe("1080p");
		expect(planVideo(source(52, { duration: 250 }), "720p").quality).toBe("720p");
		expect(planVideo(source(900, { duration: 580 }), "720p").quality).toBeUndefined();
		expect(planVideo(source(60, { canCompress: false }), "720p").quality).toBeUndefined();
	});
});

describe("summarizeVideos", () => {
	it("4K 有三档，1080p 少一档，小视频只剩原画，超过上限的不能选原画", () => {
		expect(choices(source(38))).toEqual(["720p", "1080p", "original"]);
		expect(choices(source(21, { width: 1920, height: 1080 }))).toEqual(["720p", "original"]);
		expect(choices(source(3))).toEqual(["original"]);
		expect(choices(source(186))).toEqual(["720p", "1080p", "original 不可选"]);
	});

	it("几个视频合在一起算大小，有一个发不了就都不能发", () => {
		const both = summarizeVideos([source(38), source(3)], "720p");
		expect(both).toMatchObject({ count: 2, quality: "720p", tooBig: false });
		expect(formatMegabytes(both.bytes)).toBe("7 MB");
		expect(summarizeVideos([source(38), source(900, { duration: 580 })], "720p").tooBig).toBe(
			true,
		);
	});

	it("有一个视频超过上限，整批都不能选原画", () => {
		expect(choices(source(38), source(186))).toEqual(["720p", "1080p", "original 不可选"]);
		const hd = { width: 1920, height: 1080 };
		const mixed = summarizeVideos([source(21, hd), source(60, hd)], "1080p");
		expect(mixed.quality).toBe("720p");
	});

	it("选的档位没有了，显示实际会用的", () => {
		const hd = source(21, { width: 1920, height: 1080 });
		expect(summarizeVideos([hd], "1080p").quality).toBe("original");
	});
});

it("大小和时间按好读的单位写", () => {
	expect(formatMegabytes(0.55 * MB)).toBe("0.6 MB");
	expect(formatUploadTime(0.2)).toBe("1 秒");
	expect(formatUploadTime(51.4)).toBe("51 秒");
	expect(formatUploadTime(200)).toBe("3 分钟");
});
