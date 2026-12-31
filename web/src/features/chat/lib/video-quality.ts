import { MAX_CHAT_FILE_BYTES } from "./chat-file";

/** 发视频的清晰度，original 是不压缩。 */
export type VideoQuality = "720p" | "1080p" | "original";

export const DEFAULT_VIDEO_QUALITY: VideoQuality = "720p";

type Compressed = Exclude<VideoQuality, "original">;

/** 发出后另外补给看的人的清晰度，更省流量。 */
export type ExtraQuality = "720p" | "480p";

/** 看视频时能选到的清晰度。 */
export type WatchQuality = VideoQuality | ExtraQuality;

/** 每一档的短边像素和画面码率（比特每秒）。 */
export const VIDEO_LEVELS: Record<Compressed | ExtraQuality, { side: number; bitrate: number }> = {
	"480p": { side: 480, bitrate: 600_000 },
	"720p": { side: 720, bitrate: 1_300_000 },
	"1080p": { side: 1080, bitrate: 2_900_000 },
};

/** 省不到两成就不值得压，画质还会变差。 */
const WORTH = 0.8;

/** 从视频文件里读出的、决定怎么压缩的信息。 */
export interface VideoInfo {
	/** 旋转之后看到的宽高。 */
	width: number;
	height: number;
	/** 秒。 */
	duration: number;
	/** 声音的码率，没有声音为 0。 */
	audioBitrate: number;
	/** 这个浏览器能不能压这个视频。 */
	canCompress: boolean;
}

export interface SourceVideo {
	info: VideoInfo;
	/** 原片字节数。 */
	size: number;
}

/** 压缩后的宽高和画面码率；不放大，边长取偶数，编码器要求如此。 */
export function videoTarget(info: VideoInfo, quality: Compressed | ExtraQuality) {
	const { side, bitrate } = VIDEO_LEVELS[quality];
	const scale = Math.min(1, side / Math.min(info.width, info.height));
	const even = (length: number) => Math.max(2, Math.round((length * scale) / 2) * 2);
	return { width: even(info.width), height: even(info.height), bitrate };
}

function compressedBytes(info: VideoInfo, quality: Compressed | ExtraQuality) {
	return ((VIDEO_LEVELS[quality].bitrate + info.audioBitrate) * info.duration) / 8;
}

/** 这个视频值得压到这一档，而且压完发得出去。 */
function worth({ info, size }: SourceVideo, quality: Compressed) {
	const bytes = compressedBytes(info, quality);
	return (
		info.canCompress &&
		bytes <= MAX_CHAT_FILE_BYTES &&
		// 原片超过上限时，能压进上限就值得
		(size > MAX_CHAT_FILE_BYTES || bytes < size * WORTH) &&
		// 原片已经是 1080p 时，1080p 这一档和原画差不多
		(quality === "720p" || Math.min(info.width, info.height) > VIDEO_LEVELS[quality].side)
	);
}

/** 一个视频按选的清晰度实际怎么发；怎么都超过上限时没有 quality。 */
export interface VideoPlan {
	quality?: VideoQuality;
	/** 发出去的大概字节数，原画是准数。 */
	bytes: number;
}

/** 选的那一档不适用时换成最接近的：优先不超过上限，其次不白压。 */
export function planVideo(source: SourceVideo, wanted: VideoQuality): VideoPlan {
	const { info, size } = source;
	const order: VideoQuality[] =
		wanted === "720p"
			? ["720p", "original", "1080p"]
			: wanted === "1080p"
				? ["1080p", "original", "720p"]
				: ["original", "1080p", "720p"];
	for (const quality of order) {
		if (quality === "original") {
			if (size <= MAX_CHAT_FILE_BYTES) return { quality, bytes: size };
		} else if (worth(source, quality)) {
			return { quality, bytes: compressedBytes(info, quality) };
		}
	}
	return { bytes: info.canCompress ? compressedBytes(info, "720p") : size };
}

/** 发出去的这一份之外还值得补哪几档：画面比它小，而且明显更省流量。 */
export function extraQualities(
	info: VideoInfo,
	sent: { quality: VideoQuality; bytes: number },
): ExtraQuality[] {
	if (!info.canCompress) return [];
	const shortSide = Math.min(info.width, info.height);
	const side =
		sent.quality === "original"
			? shortSide
			: Math.min(shortSide, VIDEO_LEVELS[sent.quality].side);
	return (["720p", "480p"] as const).filter(
		(quality) =>
			VIDEO_LEVELS[quality].side < side &&
			compressedBytes(info, quality) < sent.bytes * WORTH,
	);
}

/** 清晰度菜单里的一项，大小是全部视频加起来的。 */
export interface VideoChoice {
	quality: VideoQuality;
	bytes: number;
	/** 原片太大，不压缩发不了。 */
	disabled: boolean;
}

/** 草稿里全部视频合在一起的清晰度选择。 */
export interface VideoSummary {
	count: number;
	/** 能选的清晰度，只有一项时不用选。 */
	choices: VideoChoice[];
	/** 实际会用的清晰度。 */
	quality: VideoQuality;
	bytes: number;
	/** 至少有一个视频怎么都超过上限。 */
	tooBig: boolean;
	/** 至少有一个视频这个浏览器压不了。 */
	unsupported: boolean;
}

export function summarizeVideos(
	sources: readonly SourceVideo[],
	wanted: VideoQuality,
): VideoSummary {
	const plans = sources.map((source) => planVideo(source, wanted));
	const total = (quality: VideoQuality) =>
		sources.reduce((sum, source) => sum + planVideo(source, quality).bytes, 0);
	const compressed = (["720p", "1080p"] as const).filter((quality) =>
		sources.some((source) => planVideo(source, quality).quality === quality),
	);
	// 有一个只能压缩着发，就不能说整批是原画
	const originalFits = sources.every(({ size }) => size <= MAX_CHAT_FILE_BYTES);
	const choices: VideoChoice[] = [
		...compressed.map((quality) => ({ quality, bytes: total(quality), disabled: false })),
		{
			quality: "original",
			bytes: originalFits
				? total("original")
				: sources.reduce((sum, { size }) => sum + size, 0),
			disabled: !originalFits,
		},
	];
	const chosen = choices.some(({ quality, disabled }) => quality === wanted && !disabled);
	return {
		count: sources.length,
		choices,
		quality: chosen
			? wanted
			: (choices.find(
					(choice) =>
						!choice.disabled && plans.some(({ quality }) => quality === choice.quality),
				)?.quality ?? "original"),
		bytes: plans.reduce((sum, { bytes }) => sum + bytes, 0),
		tooBig: plans.some(({ quality }) => !quality),
		unsupported: sources.some(({ info }) => !info.canCompress),
	};
}

/** 界面上用的整数 MB，不到 1 MB 保留一位小数。 */
export function formatMegabytes(bytes: number) {
	const megabytes = bytes / 1024 / 1024;
	return `${megabytes < 1 ? Math.max(0.1, Math.round(megabytes * 10) / 10) : Math.round(megabytes)} MB`;
}

/** 大概要传多久，超过一分半按分钟说。 */
export function formatUploadTime(seconds: number) {
	const rounded = Math.max(1, Math.round(seconds));
	return rounded > 90 ? `${Math.round(rounded / 60)} 分钟` : `${rounded} 秒`;
}
