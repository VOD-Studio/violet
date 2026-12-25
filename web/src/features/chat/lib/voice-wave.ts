import type { ChatMedia } from "../model/types";

/** 一段语音的波形与时长，峰值在 0 到 1 之间。 */
export interface VoiceWave {
	peaks: number[];
	seconds: number;
}

/** 解码后保留的峰值数，画多少条竖线再按需合并。 */
const PEAKS = 72;
/** 一分钟的录音约 2 MB，更大的多半不是说话，不为画波形整个下载。 */
const MAX_WAVE_BYTES = 6 * 1024 * 1024;
/** 整首歌放起来以后才为波形下载一次，再大的解码太占内存。 */
const MAX_SONG_BYTES = 16 * 1024 * 1024;

/** 留在内存里的语音条数，翻回来时不用重新下载。 */
const MAX_FILES = 24;

const waves = new Map<string, VoiceWave | null>();
const files = new Map<string, Blob>();
const downloads = new Map<string, Promise<Blob | null>>();
/** 同时下载的条数。外站语音可能很慢，不让一条挡住后面的，也不抢正在播放的带宽。 */
const MAX_RUNNING = 3;
let running = 0;
const waiting: (() => void)[] = [];

/** 排队执行，同时最多 `MAX_RUNNING` 个。 */
async function queued<T>(task: () => Promise<T>): Promise<T> {
	if (running >= MAX_RUNNING) await new Promise<void>((resolve) => waiting.push(resolve));
	else running++;
	try {
		return await task();
	} finally {
		const next = waiting.shift();
		// 名额直接交给下一个，不经过空闲状态
		if (next) next();
		else running--;
	}
}

/** 把一组音量合并或拉伸成 `count` 个，每个取所在区间的最大值。 */
export function resample(values: readonly number[], count: number): number[] {
	if (values.length === 0) return Array.from({ length: count }, () => 0);
	return Array.from({ length: count }, (_, i) => {
		const start = Math.floor((i * values.length) / count);
		const end = Math.max(start + 1, Math.floor(((i + 1) * values.length) / count));
		return Math.max(...values.slice(start, end));
	});
}

/** 从 PCM 样本取峰值，最响处为 1；整段接近无声时不放大底噪。 */
export function peaksOf(samples: Float32Array, count = PEAKS): number[] {
	const size = Math.max(1, Math.floor(samples.length / count));
	const loudness = Array.from({ length: count }, (_, i) => {
		let sum = 0;
		const end = Math.min(samples.length, (i + 1) * size);
		for (let j = i * size; j < end; j++) sum += samples[j] * samples[j];
		return Math.sqrt(sum / size);
	});
	const top = Math.max(0.02, ...loudness);
	return loudness.map((value) => Math.sqrt(value / top));
}

/** 过大的语音不整段下载，由播放器边下边放。 */
export const streamsVoice = (size: number) => size > MAX_WAVE_BYTES;

/** 已经算好的波形；没算过时为 undefined，读不到时为 null。 */
export const cachedVoiceWave = (url: string) => waves.get(url);

/**
 * 立即下载整段语音，同一段只下载一次。
 *
 * @returns 取不到或文件过大时为 null，由播放器自己边下边放。外站语音要向对方站点取，
 * 一时取不到的下次再试
 */
export function downloadVoice({
	url,
	size,
}: Pick<ChatMedia, "url" | "size">): Promise<Blob | null> {
	const kept = files.get(url);
	if (kept) return Promise.resolve(kept);
	if (streamsVoice(size)) return Promise.resolve(null);
	const running = downloads.get(url);
	if (running) return running;
	const task = fetch(url)
		.then((response) => (response.ok ? response.blob() : null))
		.catch(() => null)
		.then((file) => {
			downloads.delete(url);
			if (!file) return null;
			files.set(url, file);
			for (const oldest of files.keys()) {
				if (files.size <= MAX_FILES) break;
				files.delete(oldest);
			}
			return file;
		});
	downloads.set(url, task);
	return task;
}

/** 算出一段声音的波形并记住，格式不支持时为 null。 */
async function waveOf(url: string, file: Blob): Promise<VoiceWave | null> {
	const known = waves.get(url);
	if (known !== undefined) return known;
	let wave: VoiceWave | null = null;
	try {
		// 离线上下文不需要用户手势，低采样率省内存
		const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(
			await file.arrayBuffer(),
		);
		wave = { peaks: peaksOf(audio.getChannelData(0)), seconds: audio.duration };
	} catch {
		wave = null;
	}
	waves.set(url, wave);
	return wave;
}

/** 为边下边放的整首歌算波形，只在放起来以后调用。文件不留在内存里。 */
export function loadSongWave({
	url,
	size,
}: Pick<ChatMedia, "url" | "size">): Promise<VoiceWave | null> {
	const known = waves.get(url);
	if (known !== undefined || size > MAX_SONG_BYTES) return Promise.resolve(known ?? null);
	return queued(async () => {
		try {
			const response = await fetch(url);
			return response.ok ? await waveOf(url, await response.blob()) : null;
		} catch {
			return null;
		}
	});
}

/** 排队下载一段语音并算出波形。波形为 null 时格式不支持，语音本身仍可播放。 */
export function loadVoice(
	media: Pick<ChatMedia, "url" | "size">,
): Promise<{ file: Blob; wave: VoiceWave | null } | null> {
	return queued(async () => {
		const file = await downloadVoice(media);
		if (!file) return null;
		return { file, wave: await waveOf(media.url, file) };
	});
}

/** 下载完之前估计时长。本站录音固定是 16 kHz 单声道 WAV，由大小算出的就是准确时长。 */
export function estimateVoiceSeconds(
	{ mime_type, size }: Pick<ChatMedia, "mime_type" | "size">,
	text: string,
): number {
	if (/^audio\/(x-|vnd\.)?wave?$/i.test(mime_type) && size > 44) return (size - 44) / 32000;
	// 中文语速约每秒 4 到 5 个字
	if (text && !isSongTitle(text) && !streamsVoice(size)) return text.length / 4.5;
	// 按说话录音常见的码率：Opus 约 32 kbps，MP3 与 AAC 约 64 kbps
	return size > 0 ? size / (/ogg|webm|opus/i.test(mime_type) ? 4000 : 8000) : 6;
}

/** 点的歌只写歌名，例如「《晴天》（抖音版）」，这不是语音里说的话。 */
export const isSongTitle = (text: string) => /^《[^《》]+》(（[^（）]+）)?$/.test(text);

/** 说得越久竖线越多，一分钟封顶。 */
export function waveBarCount(seconds: number): number {
	return Math.round(26 + 20 * Math.sqrt(Math.min(Math.max(seconds, 0), 60) / 60));
}
