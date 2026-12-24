import { EXCLUSIVE_MEDIA, pauseOtherMedia } from "@shared/lib/exclusive-media";
import { type SyntheticEvent, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { VideoError, VideoPlayerState } from "../types/video-preview-types";

type VideoEvent = SyntheticEvent<HTMLVideoElement>;

// 音量和倍速是人的习惯，换一个视频时沿用
const habits = { volume: 1, muted: false, rate: 1 };

function read(video: HTMLVideoElement): Partial<VideoPlayerState> {
	const { buffered, currentTime } = video;
	let bufferedEnd = 0;
	for (let i = 0; i < buffered.length; i++) {
		if (buffered.start(i) <= currentTime + 0.1) bufferedEnd = buffered.end(i);
	}
	return {
		currentTime,
		bufferedEnd,
		duration: Number.isFinite(video.duration) ? video.duration : 0,
		volume: video.volume,
		isMuted: video.muted,
		playbackRate: video.playbackRate,
		isPlaying: !video.paused,
		isEnded: video.ended,
	};
}

interface UseVideoPlayerOptions {
	autoPlay?: boolean;
	startAt?: number;
}

/** 一个 video 元素的播放状态与操作。消费方把 `videoProps` 展开到元素上。 */
export function useVideoPlayer({ autoPlay = false, startAt = 0 }: UseVideoPlayerOptions = {}) {
	const videoRef = useRef<HTMLVideoElement>(null);
	const [error, setError] = useState<VideoError | null>(null);
	const [state, setState] = useState<VideoPlayerState>({
		isPlaying: false,
		currentTime: startAt,
		duration: 0,
		bufferedEnd: 0,
		volume: habits.volume,
		isMuted: habits.muted,
		playbackRate: habits.rate,
		isWaiting: autoPlay,
		isEnded: false,
		hasStarted: false,
	});
	const patch = useCallback((partial: Partial<VideoPlayerState>) => {
		setState((previous) => ({ ...previous, ...partial }));
	}, []);

	const play = useCallback(() => {
		const video = videoRef.current;
		if (!video) return;
		if (video.ended) video.currentTime = 0;
		// 浏览器不允许自动出声时停在封面，等人点播放
		void video.play().catch(() => patch({ isPlaying: false, isWaiting: false }));
	}, [patch]);
	const pause = useCallback(() => videoRef.current?.pause(), []);
	const togglePlay = useCallback(() => {
		if (videoRef.current?.paused === false) pause();
		else play();
	}, [pause, play]);
	const seek = useCallback(
		(time: number) => {
			const video = videoRef.current;
			if (!video || !Number.isFinite(video.duration)) return;
			const target = Math.max(0, Math.min(time, video.duration));
			video.currentTime = target;
			patch({ currentTime: target, isEnded: false });
		},
		[patch],
	);
	const seekBy = useCallback(
		(delta: number) => seek((videoRef.current?.currentTime ?? 0) + delta),
		[seek],
	);
	const setVolume = useCallback((volume: number) => {
		const video = videoRef.current;
		if (!video) return;
		video.volume = Math.max(0, Math.min(volume, 1));
		video.muted = video.volume === 0;
	}, []);
	const toggleMute = useCallback(() => {
		const video = videoRef.current;
		if (!video) return;
		if (video.muted && video.volume === 0) video.volume = 1;
		video.muted = !video.muted;
	}, []);
	const setPlaybackRate = useCallback((rate: number) => {
		habits.rate = rate;
		if (videoRef.current) videoRef.current.playbackRate = rate;
	}, []);
	const retry = useCallback(() => {
		setError(null);
		videoRef.current?.load();
		play();
	}, [play]);

	const ready = useCallback(
		(video: HTMLVideoElement) => {
			video.volume = habits.volume;
			video.muted = habits.muted;
			video.playbackRate = habits.rate;
			if (startAt > 0) video.currentTime = startAt;
			patch(read(video));
			if (autoPlay) play();
		},
		[autoPlay, patch, play, startAt],
	);
	// 服务器直出的页面可能在接上事件之前就已经取到元数据或失败了
	const readyRef = useRef(ready);
	useLayoutEffect(() => {
		const video = videoRef.current;
		if (!video) return;
		if (video.error) setError(video.error.code === 4 ? "unsupported" : "network");
		else if (video.readyState >= HTMLMediaElement.HAVE_METADATA) readyRef.current(video);
	}, []);

	const sync = useCallback((event: VideoEvent) => patch(read(event.currentTarget)), [patch]);
	const settle = useCallback(
		(event: VideoEvent) => patch({ ...read(event.currentTarget), isWaiting: false }),
		[patch],
	);
	const videoProps = {
		...EXCLUSIVE_MEDIA,
		ref: videoRef,
		playsInline: true,
		preload: "metadata" as const,
		onLoadedMetadata: (event: VideoEvent) => ready(event.currentTarget),
		onDurationChange: sync,
		onTimeUpdate: sync,
		onProgress: sync,
		onRateChange: sync,
		onPause: settle,
		onEnded: settle,
		onPlay: (event: VideoEvent) => {
			const video = event.currentTarget;
			pauseOtherMedia(video);
			patch({
				...read(video),
				isWaiting: video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA,
			});
		},
		onPlaying: (event: VideoEvent) =>
			patch({ ...read(event.currentTarget), isWaiting: false, hasStarted: true }),
		onWaiting: () => patch({ isWaiting: true }),
		onSeeking: () => patch({ isWaiting: true }),
		onSeeked: (event: VideoEvent) => {
			const video = event.currentTarget;
			const isWaiting = !video.paused && video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;
			setState((previous) => ({
				...previous,
				...read(video),
				isWaiting,
				// 从中间开始放时，定位到了就有画面；回到开头重播时不再盖上封面
				hasStarted: previous.hasStarted || video.currentTime > 0.1,
			}));
		},
		onVolumeChange: (event: VideoEvent) => {
			const video = event.currentTarget;
			habits.volume = video.volume;
			habits.muted = video.muted;
			patch(read(video));
		},
		onError: (event: VideoEvent) => {
			setError(event.currentTarget.error?.code === 4 ? "unsupported" : "network");
			patch({ isWaiting: false, isPlaying: false });
		},
	};

	return {
		videoRef,
		videoProps,
		state,
		error,
		play,
		pause,
		togglePlay,
		seek,
		seekBy,
		setVolume,
		toggleMute,
		setPlaybackRate,
		retry,
	};
}
