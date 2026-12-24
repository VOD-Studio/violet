import { useAudioPlayer } from "@shared/ui/audio-preview";
import { formatTime } from "@shared/ui/audio-preview/utils/format";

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
 */
export function useVoicePlayback(url: string, knownSeconds = 0) {
	const { audioRef, state, loadStatus, togglePlay, seek, retry } = useAudioPlayer({
		url,
		enableShortcuts: false,
	});
	const duration =
		Number.isFinite(state.duration) && state.duration > 0 ? state.duration : knownSeconds;
	// 放完回到开头的样子，和没放过一样
	const currentTime = state.isEnded ? 0 : state.currentTime;
	const started = state.isPlaying || currentTime > 0;
	return {
		audioRef,
		audioProps: {
			ref: audioRef,
			src: url,
			preload: "metadata" as const,
			"data-chat-voice": true,
			onPlay: (event: { currentTarget: HTMLAudioElement }) =>
				pauseOthers(event.currentTarget),
		},
		playing: state.isPlaying,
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
