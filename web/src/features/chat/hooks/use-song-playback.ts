import { getPlayer } from "@violetjs/kite-player";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { MusicShare } from "../model/types";

const OPEN_PLAYER_EVENT = "kite-player:open";

function dispatchOpenFullscreen() {
	const emit = () =>
		window.dispatchEvent(
			new CustomEvent(OPEN_PLAYER_EVENT, {
				detail: { view: "lyrics", immersive: true },
			}),
		);
	if (document.querySelector("kite-player")) {
		emit();
		return;
	}
	// 首次播放时 SiteMusicPlayer 可能在下一帧挂载 <kite-player>，延迟两帧确保监听已就位。
	requestAnimationFrame(() => {
		requestAnimationFrame(emit);
	});
}

/** 用全站播放器播放一首歌，并跟随它的播放状态；失败时轻提示。时间以秒计。 */
export function useSongPlayback(song: Pick<MusicShare, "track_id" | "duration_ms">) {
	const [isCurrent, setIsCurrent] = useState(false);
	const [playing, setPlaying] = useState(false);
	const [loading, setLoading] = useState(false);
	const [currentTime, setCurrentTime] = useState(0);
	const [durationSec, setDurationSec] = useState(song.duration_ms / 1000);
	const lastErrorRef = useRef<string | null>(null);

	useEffect(() => {
		const player = getPlayer({ storageKey: "violet:music-player" });
		const update = () => {
			const current = player.state.current?.id === song.track_id;
			setIsCurrent(current);
			setPlaying(current && player.state.playing);
			if (current) {
				if (player.state.duration > 0) {
					setDurationSec(player.state.duration);
				}
				const errMsg = player.state.error?.message ?? null;
				if (errMsg && errMsg !== lastErrorRef.current) {
					lastErrorRef.current = errMsg;
					toast.error(errMsg);
				} else if (!errMsg) {
					lastErrorRef.current = null;
				}
			} else {
				setCurrentTime(0);
			}
		};
		update();
		const unsubState = player.subscribe(update);
		const unsubTime =
			typeof player.onTime === "function"
				? player.onTime((time) => {
						if (player.state.current?.id === song.track_id) {
							setCurrentTime(time);
						}
					})
				: undefined;
		return () => {
			unsubState();
			unsubTime?.();
		};
	}, [song.track_id]);

	const ensurePlaying = async (): Promise<boolean> => {
		const player = getPlayer({ storageKey: "violet:music-player" });
		if (!player.hasSource()) {
			toast.error("播放器尚未就绪，请稍后重试");
			return false;
		}
		if (player.state.current?.id === song.track_id && player.state.playing) {
			return !player.state.error;
		}
		setLoading(true);
		try {
			await player.playTrack(song.track_id);
			if (player.state.error) {
				const errMsg = player.state.error.message;
				if (errMsg !== lastErrorRef.current) {
					lastErrorRef.current = errMsg;
					toast.error(errMsg);
				}
				return false;
			}
			return true;
		} catch (reason) {
			const errMsg = reason instanceof Error ? reason.message : "歌曲暂时无法播放";
			lastErrorRef.current = errMsg;
			toast.error(errMsg);
			return false;
		} finally {
			setLoading(false);
		}
	};

	const toggle = async () => {
		const player = getPlayer({ storageKey: "violet:music-player" });
		if (!player.hasSource()) {
			toast.error("播放器尚未就绪，请稍后重试");
			return;
		}
		if (player.state.current?.id === song.track_id && player.state.playing) {
			player.pause();
			return;
		}
		await ensurePlaying();
	};

	const expandFullscreen = async () => {
		const ok = await ensurePlaying();
		if (ok) {
			dispatchOpenFullscreen();
		}
	};

	return {
		isCurrent,
		playing,
		loading,
		currentTime,
		duration: durationSec > 0 ? durationSec : song.duration_ms / 1000,
		toggle,
		expandFullscreen,
	};
}
