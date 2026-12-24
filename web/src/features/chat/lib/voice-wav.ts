/** 语音识别常用的采样率，一分钟约 2 MB。 */
const SAMPLE_RATE = 16000;

/**
 * 把录音转为单声道 WAV，暂停过的录音按先后接成一段。
 *
 * 各浏览器录出的格式不同，有的在其他浏览器里放不出来，也读不到时长。
 */
export async function recordingToWav(segments: readonly Blob[]): Promise<File> {
	const context = new AudioContext();
	try {
		const sources: AudioBuffer[] = [];
		for (const segment of segments) {
			sources.push(await context.decodeAudioData(await segment.arrayBuffer()));
		}
		const duration = sources.reduce((sum, source) => sum + source.duration, 0);
		const offline = new OfflineAudioContext(
			1,
			Math.max(1, Math.ceil(duration * SAMPLE_RATE)),
			SAMPLE_RATE,
		);
		let offset = 0;
		for (const source of sources) {
			const node = offline.createBufferSource();
			node.buffer = source;
			node.connect(offline.destination);
			node.start(offset);
			offset += source.duration;
		}
		const samples = (await offline.startRendering()).getChannelData(0);
		return new File([encodeWav(samples, SAMPLE_RATE)], "voice.wav", { type: "audio/wav" });
	} finally {
		void context.close();
	}
}

/** 编码为 16 位 PCM 的 WAV，`samples` 的范围是 -1 到 1。 */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
	const size = samples.length * 2;
	const buffer = new ArrayBuffer(44 + size);
	const view = new DataView(buffer);
	const text = (offset: number, value: string) => {
		for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
	};
	text(0, "RIFF");
	view.setUint32(4, 36 + size, true);
	text(8, "WAVEfmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	text(36, "data");
	view.setUint32(40, size, true);
	for (let i = 0; i < samples.length; i++) {
		view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
	}
	return buffer;
}
