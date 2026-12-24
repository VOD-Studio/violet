/** 说得越久波形越长，一分钟封顶 */
export const barCount = (seconds: number) => Math.round(16 + 20 * Math.sqrt(Math.min(Math.max(seconds, 0), 60) / 60));

/** 把一段声音分成 count 份，每份的响度从 0 到 1，最响处为 1；接近无声时不放大底噪 */
export function loudness(samples: Float32Array, count: number): number[] {
	const size = Math.max(1, Math.floor(samples.length / count));
	const parts = Array.from({ length: count }, (_, i) => {
		const part = samples.subarray(i * size, (i + 1) * size);
		return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / size);
	});
	const top = Math.max(0.02, ...parts);
	return parts.map((v) => Math.sqrt(v / top));
}

/** 秒数写成 0:07 */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
