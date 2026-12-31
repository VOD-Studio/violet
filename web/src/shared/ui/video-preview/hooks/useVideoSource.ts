import { useCallback, useEffect, useRef, useState } from "react";
import type { VideoSource } from "../types/video-preview-types";
import {
	pickVideoSource,
	rememberVideoPreference,
	reportStall,
	type VideoPreference,
	videoPreference,
} from "../utils/video-source";

const NOTICE_FOR = 3000;
const modeID = (preference: VideoPreference) => (preference === "auto" ? "auto" : preference.id);

interface UseVideoSourceOptions {
	url: string;
	/** 从清楚到省流量，少于两档时不用选。 */
	sources?: readonly VideoSource[];
	/** 换地址之前调用，记下放到哪了。 */
	onBeforeSwitch: () => void;
}

/** 决定播放哪一档清晰度。换不过去时回到原来那一档并给出提示。 */
export function useVideoSource({ url, sources, onBeforeSwitch }: UseVideoSourceOptions) {
	const options = sources && sources.length > 1 ? sources : undefined;
	const [mode, setMode] = useState(videoPreference);
	const [id, setID] = useState(() => options && pickVideoSource(options, mode)?.id);
	const [notice, setNotice] = useState("");
	const previous = useRef<{ id?: string; mode: VideoPreference } | null>(null);
	const current =
		options?.find((source) => source.id === id && source.url) ??
		options?.find((source) => source.url === url);

	useEffect(() => {
		if (!notice) return;
		const timer = window.setTimeout(() => setNotice(""), NOTICE_FOR);
		return () => window.clearTimeout(timer);
	}, [notice]);

	const go = (next: VideoSource | undefined, nextMode: VideoPreference) => {
		setMode(nextMode);
		if (!next || next.id === current?.id) return;
		previous.current ??= { id: current?.id, mode };
		onBeforeSwitch();
		setNotice("");
		setID(next.id);
	};

	return {
		src: current?.url ?? url,
		options,
		current,
		auto: mode === "auto",
		notice,
		choose(next: VideoSource | "auto") {
			if (!options) return;
			rememberVideoPreference(next);
			go(pickVideoSource(options, next), next);
		},
		/** 在别的窗口换过清晰度时跟上；都是自动时不动。 */
		follow() {
			const wanted = videoPreference();
			if (options && modeID(wanted) !== modeID(mode)) {
				go(pickVideoSource(options, wanted), wanted);
			}
		},
		/** 自动时播放卡住，降一档。 */
		stalled() {
			if (mode !== "auto" || !options || !current) return;
			const lower = options.slice(options.indexOf(current) + 1).find((source) => source.url);
			if (!lower) return;
			reportStall(current.bitrate);
			go(lower, "auto");
		},
		/** 新地址能放了。 */
		settled: useCallback(() => {
			previous.current = null;
		}, []),
		/** 新地址放不出来时回到原来那一档；没有可回的返回 false。 */
		failed() {
			const back = previous.current;
			if (!back) return false;
			previous.current = null;
			onBeforeSwitch();
			const from = current?.label;
			const to = options?.find((source) =>
				back.id ? source.id === back.id : source.url === url,
			);
			rememberVideoPreference(back.mode);
			setMode(back.mode);
			setID(back.id);
			setNotice(`${from} 打不开，接着放${to ? ` ${to.label}` : "原来的"}`);
			return true;
		},
	};
}

export type VideoQualityControl = ReturnType<typeof useVideoSource>;
