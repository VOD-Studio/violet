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

const waves = new Map<string, VoiceWave | null>();
// 逐个下载，翻到一长串语音时不抢正在播放的带宽
let queue: Promise<unknown> = Promise.resolve();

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

/** 已经算好的波形；没算过时为 undefined，读不到时为 null。 */
export const cachedVoiceWave = (url: string) => waves.get(url);

/**
 * 下载并解码一段语音，得到波形。
 *
 * @returns 读不到、格式不支持或文件过大时为 null，语音本身仍可播放。只有后两种会记住；
 * 外站语音要向对方站点取，一时取不到的下次再试
 */
export function loadVoiceWave({ url, size }: Pick<ChatMedia, "url" | "size">) {
	const task = queue.then(async () => {
		const known = waves.get(url);
		if (known !== undefined) return known;
		let wave: VoiceWave | null = null;
		if (size <= MAX_WAVE_BYTES) {
			const data = await fetch(url)
				.then((response) => (response.ok ? response.arrayBuffer() : null))
				.catch(() => null);
			if (!data) return null;
			try {
				// 离线上下文不需要用户手势，低采样率省内存
				const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(data);
				wave = { peaks: peaksOf(audio.getChannelData(0)), seconds: audio.duration };
			} catch {
				wave = null;
			}
		}
		waves.set(url, wave);
		return wave;
	});
	queue = task;
	return task;
}

/** 本站录音固定是 16 kHz 单声道 WAV，元数据到达前就能由大小算出时长。 */
export function estimateVoiceSeconds(
	{ mime_type, size }: Pick<ChatMedia, "mime_type" | "size">,
	text: string,
): number {
	if (/^audio\/(x-|vnd\.)?wave?$/i.test(mime_type) && size > 44) return (size - 44) / 32000;
	// 中文语速约每秒 4 到 5 个字
	return text ? text.length / 4.5 : 6;
}

/** 说得越久竖线越多，一分钟封顶。 */
export function waveBarCount(seconds: number): number {
	return Math.round(16 + 20 * Math.sqrt(Math.min(Math.max(seconds, 0), 60) / 60));
}
