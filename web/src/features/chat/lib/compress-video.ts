import type { UploadStep } from "@shared/lib/image-upload-task";
import type { Input } from "mediabunny";
import { MAX_CHAT_FILE_BYTES } from "./chat-file";
import { planVideo, type VideoInfo, type VideoQuality, videoTarget } from "./video-quality";

/** 高帧率视频降到这个帧率，码率才够用。 */
const MAX_FPS = 30;
/** 数这么多个包就能估出码率和帧率，不读完整个文件。 */
const SAMPLE_PACKETS = 120;
/** 读不出信息的视频按原片发。 */
const UNKNOWN: VideoInfo = {
	width: 0,
	height: 0,
	duration: 0,
	audioBitrate: 0,
	canCompress: false,
};

const infos = new WeakMap<File, VideoInfo>();
const reading = new WeakMap<File, Promise<VideoInfo>>();

/** 已经读出来的视频信息，还没读完时没有。 */
export function knownVideoInfo(file: File): VideoInfo | undefined {
	return infos.get(file);
}

/** 读视频的宽高、时长，以及这个浏览器能不能压它；读不出来时当作不能压，不会失败。 */
export function readVideoInfo(file: File): Promise<VideoInfo> {
	let pending = reading.get(file);
	if (!pending) {
		pending = inspect(file)
			.catch(() => UNKNOWN)
			.then((info) => {
				infos.set(file, info);
				return info;
			});
		reading.set(file, pending);
	}
	return pending;
}

/** 解码库有几百 KB，用到时才下载。 */
async function open(file: File) {
	const media = await import("mediabunny");
	const input = new media.Input({
		formats: [media.MP4, media.QTFF, media.WEBM],
		source: new media.BlobSource(file),
	});
	return { media, input };
}

async function inspect(file: File): Promise<VideoInfo> {
	if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") return UNKNOWN;
	const { media, input } = await open(file);
	try {
		const video = await input.getPrimaryVideoTrack();
		if (!video) return UNKNOWN;
		const [width, height, duration, audioBitrate] = await Promise.all([
			video.getDisplayWidth(),
			video.getDisplayHeight(),
			input.computeDuration(),
			readAudioBitrate(input),
		]);
		const info = { width, height, duration, audioBitrate, canCompress: true };
		const target = videoTarget(info, "720p");
		const canCompress =
			duration > 0 &&
			(await video.canDecode()) &&
			(await media.canEncodeVideo("avc", {
				width: target.width,
				height: target.height,
				quality: new media.Quality({ bitrate: target.bitrate }),
			}));
		return { ...info, canCompress };
	} finally {
		input.dispose();
	}
}

async function readAudioBitrate(input: Input) {
	const audio = await input.getPrimaryAudioTrack();
	return audio ? (await audio.computePacketStats(SAMPLE_PACKETS)).averageBitrate : 0;
}

interface CompressOptions {
	signal: AbortSignal;
	/** 0 到 1。 */
	onProgress: (ratio: number) => void;
}

/** 同时压几个会抢同一个编码器，排队一个个来。 */
let queue: Promise<unknown> = Promise.resolve();

function compress(
	file: File,
	info: VideoInfo,
	quality: Exclude<VideoQuality, "original">,
	options: CompressOptions,
): Promise<File> {
	const result = queue.then(() => convert(file, info, quality, options));
	queue = result.catch(() => undefined);
	return result;
}

async function convert(
	file: File,
	info: VideoInfo,
	quality: Exclude<VideoQuality, "original">,
	{ signal, onProgress }: CompressOptions,
) {
	signal.throwIfAborted();
	const { media, input } = await open(file);
	try {
		const { width, height, bitrate } = videoTarget(info, quality);
		const target = new media.BufferTarget();
		const conversion = await media.Conversion.init({
			input,
			// 索引放在开头，对方不用等整个文件下载完就能播放
			output: new media.Output({
				format: new media.Mp4OutputFormat({ fastStart: "in-memory" }),
				target,
			}),
			tracks: "primary",
			video: async (track) => {
				const { averagePacketRate } = await track.computePacketStats(SAMPLE_PACKETS);
				return {
					codec: "avc",
					width,
					height,
					fit: "fill",
					quality: new media.Quality({ bitrate }),
					// 有的播放器不认旋转标记，直接把画面转正
					allowTransformationMetadata: false,
					forceTranscode: true,
					...(averagePacketRate > MAX_FPS * 1.1 ? { frameRate: MAX_FPS } : {}),
				};
			},
			audio: { codec: "aac" },
			// 位置、设备型号等信息不跟着视频发出去
			tags: {},
			showWarnings: false,
		});
		// 声音处理不了时宁可发原片，不能发出一段没声音的
		if (!conversion.isValid || conversion.discardedTracks.length > 0) {
			throw new Error("这个浏览器压不了这个视频");
		}
		conversion.onProgress = onProgress;
		const cancel = () => void conversion.cancel();
		signal.addEventListener("abort", cancel, { once: true });
		try {
			signal.throwIfAborted();
			await conversion.execute();
		} finally {
			signal.removeEventListener("abort", cancel);
		}
		signal.throwIfAborted();
		if (!target.buffer) throw new Error("压缩后没有内容");
		return new File([target.buffer], `${file.name.replace(/\.[^.]+$/, "")}.mp4`, {
			type: "video/mp4",
			lastModified: file.lastModified,
		});
	} finally {
		input.dispose();
	}
}

const TOO_BIG = "压缩后仍超过 50MB，请剪短一些再发";

/** 按选的清晰度得到要上传的文件；压不了、压完更大时用原片，超过上限时抛出可展示的原因。 */
export async function prepareVideo(
	file: File,
	wanted: VideoQuality,
	options: CompressOptions,
): Promise<File> {
	const info = await readVideoInfo(file);
	options.signal.throwIfAborted();
	const { quality } = planVideo({ info, size: file.size }, wanted);
	if (!quality) throw new Error(info.canCompress ? TOO_BIG : "视频大小不能超过 50MB");
	if (quality === "original") return file;
	const originalFits = file.size <= MAX_CHAT_FILE_BYTES;
	let compressed: File;
	try {
		compressed = await compress(file, info, quality, options);
	} catch (error) {
		options.signal.throwIfAborted();
		infos.set(file, { ...info, canCompress: false });
		if (originalFits) return file;
		throw new Error("这个浏览器压不了这个视频，原片又超过 50MB", { cause: error });
	}
	if (originalFits && compressed.size >= file.size) return file;
	if (compressed.size > MAX_CHAT_FILE_BYTES) throw new Error(TOO_BIG);
	return compressed;
}

/**
 * 视频先压缩再上传，两段进度连成一条。
 *
 * @remarks 重试时不重新压缩，接着传上次压好的那份，才能断点续传。
 */
export function createVideoUpload<T>(
	quality: VideoQuality,
	upload: (file: File, onPercent: (percent: number) => void, signal: AbortSignal) => Promise<T>,
) {
	let ready: File | undefined;
	return async (
		file: File,
		report: (percent: number, step?: UploadStep) => void,
		signal: AbortSignal,
	): Promise<T> => {
		ready ??= await prepareVideo(file, quality, {
			signal,
			onProgress: (ratio) =>
				report(Math.round(ratio * 50), {
					kind: "compress",
					percent: Math.round(ratio * 100),
				}),
		});
		const start = ready === file ? 0 : 50;
		return upload(
			ready,
			(percent) =>
				report(start + Math.round((percent * (100 - start)) / 100), {
					kind: "upload",
					percent,
				}),
			signal,
		);
	};
}
