import { expect, it } from "vitest";
import type { ChatMedia } from "../../model/types";
import { extraQualities, type VideoInfo } from "../video-quality";
import { videoSources } from "../video-sources";

const MB = 1024 * 1024;
const info = (width: number, height: number, canCompress = true): VideoInfo => ({
	width,
	height,
	duration: 23,
	audioBitrate: 128_000,
	canCompress,
});

it("补的几档都比发出的小，不值得时不补", () => {
	const wide = info(3840, 2160);
	expect(extraQualities(wide, { quality: "720p", bytes: 4 * MB })).toEqual(["480p"]);
	expect(extraQualities(wide, { quality: "1080p", bytes: 9 * MB })).toEqual(["720p", "480p"]);
	expect(extraQualities(wide, { quality: "original", bytes: 38 * MB })).toEqual(["720p", "480p"]);
	// 原片只有 720p 时不会补一份同样大小的
	expect(extraQualities(info(720, 1280), { quality: "original", bytes: 20 * MB })).toEqual([
		"480p",
	]);
	expect(extraQualities(info(640, 360), { quality: "original", bytes: 20 * MB })).toEqual([]);
	expect(extraQualities(wide, { quality: "original", bytes: 2 * MB })).toEqual([]);
	expect(
		extraQualities(info(3840, 2160, false), { quality: "original", bytes: 38 * MB }),
	).toEqual([]);
});

it("原片的码率由压过的一档推出，本机的不算下载", () => {
	const media: ChatMedia = {
		id: "m",
		url: "/o.mp4",
		mime_type: "video/mp4",
		size: 38 * MB,
		width: 2160,
		height: 3840,
		qualities: [
			{ quality: "original", url: "/o.mp4", size: 38 * MB },
			{ quality: "720p" },
			{ quality: "480p", url: "/s.mp4", size: 2 * MB },
		],
	};
	const [original, pending, small] = videoSources(media) ?? [];
	expect(original).toMatchObject({ label: "原画", side: 2160, detail: "38 MB" });
	expect(original.bitrate).toBeCloseTo(small.bitrate * 19);
	expect(pending.url).toBeUndefined();
	expect(
		videoSources({
			...media,
			qualities: [{ quality: "720p", url: "blob:a", size: MB }, { quality: "480p" }],
		})?.[0].bitrate,
	).toBe(0);
	expect(videoSources({ ...media, qualities: undefined })).toBeUndefined();
});
