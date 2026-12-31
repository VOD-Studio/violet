import type { VideoSource } from "@shared/ui/video-preview";
import type { ChatMedia } from "../model/types";
import { formatMegabytes, VIDEO_LEVELS } from "./video-quality";

/** 声音的码率，压缩时原样保留，这里取常见的。 */
const AUDIO = 128_000;
/** 推算不出原片码率时按手机录像算。 */
const ORIGINAL_BITRATE = 12_000_000;

/** 把消息里视频的几档清晰度换成播放器能选的来源；只有一档时返回 undefined。 */
export function videoSources(media: ChatMedia): VideoSource[] | undefined {
	const { qualities } = media;
	if (!qualities || qualities.length < 2) return undefined;
	const bitrateOf = (quality: keyof typeof VIDEO_LEVELS) => VIDEO_LEVELS[quality].bitrate + AUDIO;
	// 各档是同一段视频，码率和大小成比例，用压过的一档推出原片的
	const known = qualities.flatMap(({ quality, size }) =>
		quality !== "original" && size ? size / bitrateOf(quality) : [],
	)[0];
	return qualities.map(({ quality, url, size }) => {
		const original = quality === "original";
		return {
			id: quality,
			label: original ? "原画" : quality,
			side: original
				? Math.min(media.width || 2160, media.height || 2160)
				: VIDEO_LEVELS[quality].side,
			// 自己刚发的在本机，不用等下载
			bitrate: url?.startsWith("blob:")
				? 0
				: original
					? size && known
						? size / known
						: ORIGINAL_BITRATE
					: bitrateOf(quality),
			url,
			detail: size ? formatMegabytes(size) : undefined,
		};
	});
}
