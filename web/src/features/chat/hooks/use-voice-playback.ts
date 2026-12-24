import { useAudioPlayer } from "@shared/ui/audio-preview";
import { formatTime } from "@shared/ui/audio-preview/utils/format";
import { useEffect, useState } from "react";

/** 开始播放一条语音时暂停其他语音，包括正在试听的录音。 */
function pauseOthers(current: HTMLAudioElement) {
	for (const audio of document.querySelectorAll<HTMLAudioElement>("audio[data-chat-voice]")) {
		if (audio !== current) audio.pause();
	}
}

/**
 * 语音的播放状态。消费方把 `audioProps` 展开到自己的 audio 元素上。
 *
 * @param knownSeconds - 解码得到的时长，浏览器读不到时长时用它
 * @param file - 整段下载好之后的本地地址。播放中途不再依赖网络；还没出声时才换，不打断正在放的
 */
export function useVoicePlayback(url: string, knownSeconds = 0, file?: string) {
	const { audioRef, state, loadStatus, togglePlay, seek, retry } = useAudioPlayer({
		url,
		enableShortcuts: false,
	});
	const [buffering, setBuffering] = useState(false);
	useEffect(() => {
		const audio = audioRef.current;
		if (!audio || !file) return;
		const { currentTime, paused, readyState } = audio;
		if (readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && currentTime > 0) return;
		audio.preload = "auto";
		audio.src = file;
		if (currentTime > 0) audio.currentTime = currentTime;
		if (!paused) void audio.play().catch(() => {});
	}, [audioRef, file]);
	const duration =
		Number.isFinite(state.duration) && state.duration > 0 ? state.duration : knownSeconds;
	// 放完回到开头的样子，和没放过一样
	const currentTime = state.isEnded ? 0 : state.currentTime;
	const started = currentTime > 0;
	return {
		audioRef,
		audioProps: {
			ref: audioRef,
			src: url,
			preload: "metadata" as const,
			"data-chat-voice": true,
			onPlay: ({ currentTarget: audio }: { currentTarget: HTMLAudioElement }) => {
				pauseOthers(audio);
				setBuffering(audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA);
			},
			onWaiting: () => setBuffering(true),
			onPlaying: () => setBuffering(false),
			onPause: () => setBuffering(false),
		},
		playing: state.isPlaying,
		/** 已经按下播放，声音还没到 */
		buffering: state.isPlaying && buffering,
		failed: loadStatus === "error",
		started,
		duration,
		currentTime,
		togglePlay,
		retry,
		seek,
		formatValue: (seconds: number) =>
			`${formatTime(seconds)}，共 ${formatTime(Math.round(duration))}`,
	};
}
