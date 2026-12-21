import { Button, iconProps } from "@violet/ui";
import { getPlayer } from "@violetjs/kite-player";
import { cn } from "cn";
import { Maximize2, Music2, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { MusicShare } from "../model/types";

const OPEN_PLAYER_EVENT = "kite-player:open";

function formatSeconds(totalSeconds: number): string {
	const safe = Math.max(0, Math.floor(totalSeconds));
	return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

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

/**
 * 聊天气泡内的音乐小卡片：沿用 Kite 小卡片视觉（纸面底色、封面、行内进度条与播放钮），
 * 点击卡片主体或展开按钮在全站沉浸式播放器中全屏展开，播放失败统一走轻提示而非卡片内报错。
 */
export function MusicShareCard({ song }: { song: MusicShare }) {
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
		if (player.state.current?.id === song.track_id) {
			if (!player.state.playing) {
				await player.playTrack(song.track_id);
			}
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

	const artists = song.artists.join(" / ") || "未知歌手";
	const duration = formatSeconds(durationSec > 0 ? durationSec : song.duration_ms / 1000);
	const progress =
		isCurrent && durationSec > 0 ? Math.min(100, (currentTime / durationSec) * 100) : 0;

	return (
		<div
			role="group"
			aria-label={`歌曲：${song.title} - ${artists}`}
			className={cn(
				"flex w-80 max-w-full items-center gap-3 rounded-2xl border border-border bg-card p-2.5 text-left text-card-foreground shadow-soft",
				isCurrent && "border-primary/35",
			)}
		>
			<button
				type="button"
				aria-label={`全屏播放 ${song.title}`}
				className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
				onClick={() => void expandFullscreen()}
			>
				{song.cover_url ? (
					<img
						alt=""
						className="size-13 shrink-0 rounded-xl object-cover"
						loading="lazy"
						src={song.cover_url}
					/>
				) : (
					<div className="flex size-13 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
						<Music2 {...iconProps(20)} />
					</div>
				)}
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-1.5">
						{isCurrent && (
							<span
								aria-hidden="true"
								className="inline-flex h-3 shrink-0 items-end gap-0.5"
							>
								<span
									className={cn(
										"block w-0.5 rounded-full bg-primary transition-all",
										playing ? "h-2.5 animate-pulse" : "h-1",
									)}
								/>
								<span
									className={cn(
										"block w-0.5 rounded-full bg-primary transition-all",
										playing ? "h-3 animate-pulse" : "h-1.5",
									)}
								/>
								<span
									className={cn(
										"block w-0.5 rounded-full bg-primary transition-all",
										playing ? "h-2 animate-pulse" : "h-1",
									)}
								/>
							</span>
						)}
						<p className="truncate text-sm font-semibold leading-5 text-foreground">
							{song.title}
						</p>
					</div>
					{isCurrent ? (
						<div className="mt-1.5 flex items-center gap-2 text-[11px] tabular-nums text-muted-foreground">
							<span>{formatSeconds(currentTime)}</span>
							<span className="relative h-1 flex-1 overflow-hidden rounded-full bg-muted">
								<span
									className="absolute inset-y-0 left-0 rounded-full bg-primary"
									style={{ width: `${progress}%` }}
								/>
							</span>
							<span>{duration}</span>
						</div>
					) : (
						<p className="mt-0.5 truncate text-xs leading-5 text-muted-foreground">
							{artists} · {duration}
						</p>
					)}
				</div>
			</button>
			<div className="flex shrink-0 items-center gap-1">
				<Button
					iconOnly
					size="sm"
					variant="ghost"
					className="size-8 rounded-full text-muted-foreground hover:text-foreground"
					aria-label={`展开全屏播放器 ${song.title}`}
					title="全屏播放"
					onClick={() => void expandFullscreen()}
				>
					<Maximize2 {...iconProps(14)} />
				</Button>
				<Button
					iconOnly
					size="sm"
					variant="primary"
					className="size-9 rounded-full"
					aria-label={`${playing ? "暂停" : "播放"} ${song.title}`}
					aria-pressed={playing}
					loading={loading}
					onClick={() => void toggle()}
				>
					{playing ? <Pause {...iconProps(16)} /> : <Play {...iconProps(16)} />}
				</Button>
			</div>
		</div>
	);
}
