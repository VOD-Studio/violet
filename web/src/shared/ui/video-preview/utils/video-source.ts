import type { VideoSource } from "../types/video-preview-types";

const KEY = "violet:video-quality";

/** 看的人选的清晰度：auto 是按网速挑，否则是上次选的那一档。 */
export type VideoPreference = "auto" | Pick<VideoSource, "id" | "side">;

let preference: VideoPreference | undefined;

export function videoPreference(): VideoPreference {
	if (preference) return preference;
	try {
		const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
		if (typeof saved?.id === "string" && saved.side > 0) preference = saved;
	} catch {
		// 读不到时按网速挑
	}
	preference ??= "auto";
	return preference;
}

export function rememberVideoPreference(next: VideoPreference) {
	preference = next;
	try {
		if (next === "auto") localStorage.removeItem(KEY);
		else localStorage.setItem(KEY, JSON.stringify({ id: next.id, side: next.side }));
	} catch {
		// 存不下时只在这一页有效
	}
}

/** 没有可参考的下载时按这个网速算，比特每秒。 */
const DEFAULT_SPEED = 2_500_000;
/** 太小的下载大半时间花在建立连接上，看不出网速。 */
const SAMPLE_BYTES = 60_000;
/** 网速是码率的这么多倍才放得顺。 */
const HEADROOM = 1.5;
/** 卡住过以后这么久内不再选更高的，毫秒。 */
const CAUTION = 5 * 60_000;

let caution: { bitrate: number; until: number } | undefined;

/** 播放这个码率时卡住了，接下来一阵只挑更低的。 */
export function reportStall(bitrate: number) {
	caution = { bitrate, until: Date.now() + CAUTION };
}

/** 从这一页最近的下载估计网速，比特每秒。 */
function estimateSpeed() {
	const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
	if (connection?.saveData) return 0;
	const entries = (performance.getEntriesByType?.("resource") ??
		[]) as PerformanceResourceTiming[];
	const speeds = entries
		.filter((entry) => entry.transferSize > SAMPLE_BYTES && entry.responseStart > 0)
		.slice(-20)
		.map(
			(entry) =>
				(entry.transferSize * 8000) / Math.max(1, entry.responseEnd - entry.responseStart),
		);
	return speeds.length ? Math.max(...speeds) : DEFAULT_SPEED;
}

/** 在已经能放的几档里挑一档；sources 从清楚到省流量。 */
export function pickVideoSource(
	sources: readonly VideoSource[],
	wanted: VideoPreference,
): VideoSource | undefined {
	const ready = sources.filter(({ url }) => url);
	if (wanted === "auto") {
		const speed = estimateSpeed();
		const limit =
			caution && Date.now() < caution.until ? caution.bitrate : Number.POSITIVE_INFINITY;
		return (
			ready.find(({ bitrate }) => bitrate * HEADROOM <= speed && bitrate < limit) ??
			ready.at(-1)
		);
	}
	const distance = ({ side }: VideoSource) => Math.abs(Math.log(side / wanted.side));
	return (
		ready.find(({ id }) => id === wanted.id) ??
		[...ready].sort((a, b) => distance(a) - distance(b))[0]
	);
}
