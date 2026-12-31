import { useEffect, useMemo, useReducer } from "react";
import { knownVideoInfo, readVideoInfo } from "../lib/compress-video";
import { summarizeVideos, type VideoQuality, type VideoSummary } from "../lib/video-quality";
import type { DraftFile } from "./use-chat-draft";

/** 读出草稿里每个视频的信息，合成一份清晰度选择；全部读完之前没有。 */
export function useVideoSummary(
	files: readonly DraftFile[],
	quality: VideoQuality,
): VideoSummary | undefined {
	const [, refresh] = useReducer((count: number) => count + 1, 0);
	const videos = useMemo(
		() => files.flatMap(({ kind, task }) => (kind === "video" ? [task.file] : [])),
		[files],
	);
	useEffect(() => {
		let active = true;
		for (const file of videos) {
			if (knownVideoInfo(file)) continue;
			void readVideoInfo(file).then(() => active && refresh());
		}
		return () => {
			active = false;
		};
	}, [videos]);
	const sources = videos.flatMap((file) => {
		const info = knownVideoInfo(file);
		return info ? [{ info, size: file.size }] : [];
	});
	if (sources.length === 0 || sources.length < videos.length) return undefined;
	return summarizeVideos(sources, quality);
}
