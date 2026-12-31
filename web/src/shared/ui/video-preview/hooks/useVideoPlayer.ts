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
	/** 正在换地址：新的能放之前，界面停在这个位置。 */
	const resume = useRef<{ time: number; playing: boolean } | null>(null);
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
		if (resume.current) {
			resume.current.playing = true;
			patch({ isPlaying: true });
			// iPhone 只认点击当时的播放请求，不能等新地址加载好再要
			void video.play().catch(() => {});
			return;
		}
		if (video.ended) video.currentTime = 0;
		// 浏览器不允许自动出声时停在封面，等人点播放
		void video.play().catch(() => patch({ isPlaying: false, isWaiting: false }));
	}, [patch]);
	const pause = useCallback(() => {
		if (resume.current) {
			resume.current.playing = false;
			patch({ isPlaying: false });
		}
		videoRef.current?.pause();
	}, [patch]);
	const togglePlay = useCallback(() => {
		if (resume.current ? resume.current.playing : videoRef.current?.paused === false) pause();
		else play();
	}, [pause, play]);
	const seek = useCallback(
		(time: number) => {
			const video = videoRef.current;
			if (resume.current) {
				resume.current.time = Math.max(0, time);
				patch({ currentTime: resume.current.time, isEnded: false });
				return;
			}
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

	/** 换地址之前调用：新地址能放后从现在的位置接着，画面和进度先停在这里。 */
	const hold = useCallback(() => {
		const video = videoRef.current;
		if (!video) return;
		resume.current ??= { time: video.currentTime, playing: !video.paused };
		patch({ isWaiting: true });
	}, [patch]);

	const ready = useCallback(
		(video: HTMLVideoElement) => {
			video.volume = habits.volume;
			video.muted = habits.muted;
			video.playbackRate = habits.rate;
			const held = resume.current;
			resume.current = null;
			const { time, playing } = held ?? { time: startAt, playing: autoPlay };
			if (time > 0) video.currentTime = time;
			patch({
				...read(video),
				...(held && { isPlaying: playing, isWaiting: playing || time > 0 }),
			});
			if (playing) play();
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

	// 换地址会把元素的进度清零，等待期间不跟着它变
	const follow = useCallback(
		(partial: () => Partial<VideoPlayerState>) => {
			if (!resume.current) patch(partial());
		},
		[patch],
	);
	const sync = useCallback(
		(event: VideoEvent) => follow(() => read(event.currentTarget)),
		[follow],
	);
	const settle = useCallback(
		(event: VideoEvent) => follow(() => ({ ...read(event.currentTarget), isWaiting: false })),
		[follow],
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
			follow(() => ({
				...read(video),
				isWaiting: video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA,
			}));
		},
		onPlaying: (event: VideoEvent) =>
			follow(() => ({ ...read(event.currentTarget), isWaiting: false, hasStarted: true })),
		onWaiting: () => patch({ isWaiting: true }),
		onSeeking: () => patch({ isWaiting: true }),
		onSeeked: (event: VideoEvent) => {
			if (resume.current) return;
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
			sync(event);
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
		hold,
	};
}
