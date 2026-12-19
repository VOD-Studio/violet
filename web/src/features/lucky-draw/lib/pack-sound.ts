/**
 * 轻量 Web Audio 触感音效合成器（零外部音频依赖，失败或静音时静默跳过）。
 */

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
	if (typeof window === "undefined") return null;
	const AudioCtor =
		window.AudioContext ??
		(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
	if (!AudioCtor) return null;
	if (!sharedCtx) {
		try {
			sharedCtx = new AudioCtor();
		} catch {
			return null;
		}
	}
	if (sharedCtx.state === "suspended") {
		void sharedCtx.resume().catch(() => {});
	}
	return sharedCtx;
}

/** 撕开铝箔卡包的轻脆滤波噪声扫频。 */
export function playPackRipSound(): void {
	const ctx = getAudioContext();
	if (!ctx) return;

	const duration = 0.24;
	const sampleCount = Math.floor(ctx.sampleRate * duration);
	const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
	const channel = buffer.getChannelData(0);
	for (let i = 0; i < sampleCount; i++) {
		const env = Math.sin((i / sampleCount) * Math.PI);
		channel[i] = (Math.random() * 2 - 1) * env * 0.6;
	}

	const noise = ctx.createBufferSource();
	noise.buffer = buffer;

	const filter = ctx.createBiquadFilter();
	filter.type = "bandpass";
	filter.frequency.setValueAtTime(1400, ctx.currentTime);
	filter.frequency.exponentialRampToValueAtTime(4200, ctx.currentTime + duration);
	filter.Q.value = 1.4;

	const gain = ctx.createGain();
	gain.gain.setValueAtTime(0.001, ctx.currentTime);
	gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + 0.03);
	gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

	noise.connect(filter);
	filter.connect(gain);
	gain.connect(ctx.destination);
	noise.start();
}

/** 划走一张实体卡牌的柔和刷纸声。 */
export function playCardSwipeSound(): void {
	const ctx = getAudioContext();
	if (!ctx) return;

	const duration = 0.11;
	const sampleCount = Math.floor(ctx.sampleRate * duration);
	const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
	const channel = buffer.getChannelData(0);
	for (let i = 0; i < sampleCount; i++) {
		const progress = i / sampleCount;
		channel[i] = (Math.random() * 2 - 1) * (1 - progress) * 0.4;
	}

	const noise = ctx.createBufferSource();
	noise.buffer = buffer;

	const filter = ctx.createBiquadFilter();
	filter.type = "highpass";
	filter.frequency.setValueAtTime(950, ctx.currentTime);

	const gain = ctx.createGain();
	gain.gain.setValueAtTime(0.08, ctx.currentTime);
	gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

	noise.connect(filter);
	filter.connect(gain);
	gain.connect(ctx.destination);
	noise.start();
}

/** 压轴中签卡装入评级保护壳的清脆双音和弦。 */
export function playSlabRevealSound(): void {
	const ctx = getAudioContext();
	if (!ctx) return;

	const now = ctx.currentTime;
	const notes = [523.25, 659.25, 783.99, 1046.5];
	notes.forEach((freq, index) => {
		const osc = ctx.createOscillator();
		const gain = ctx.createGain();
		osc.type = "triangle";
		const startAt = now + index * 0.045;
		osc.frequency.setValueAtTime(freq, startAt);
		gain.gain.setValueAtTime(0.001, startAt);
		gain.gain.exponentialRampToValueAtTime(0.065, startAt + 0.02);
		gain.gain.exponentialRampToValueAtTime(0.0008, startAt + 0.42);
		osc.connect(gain);
		gain.connect(ctx.destination);
		osc.start(startAt);
		osc.stop(startAt + 0.44);
	});
}
