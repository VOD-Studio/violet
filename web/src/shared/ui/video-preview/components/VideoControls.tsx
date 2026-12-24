import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { Maximize, Minimize, PictureInPicture2, Volume1, Volume2, VolumeX } from "lucide-react";
import {
	type ComponentProps,
	type KeyboardEvent,
	type RefObject,
	useEffect,
	useRef,
	useState,
} from "react";
import { PLAYBACK_RATES, type VideoPlayerState } from "../types/video-preview-types";
import { formatTime } from "../utils/format";
import { MediaTrack } from "./MediaTrack";
import { VideoGlyph } from "./VideoGlyph";

export interface VideoControlsProps {
	state: VideoPlayerState;
	videoRef: RefObject<HTMLVideoElement | null>;
	compact: boolean;
	/** 播放中一段时间没有操作时隐藏，仍可用键盘走到。 */
	visible: boolean;
	isFullscreen: boolean;
	onTogglePlay: () => void;
	onSeek: (time: number) => void;
	/** 开始和结束拖动进度。 */
	onScrubbing: (scrubbing: boolean) => void;
	onSetVolume: (volume: number) => void;
	onToggleMute: () => void;
	onSetPlaybackRate: (rate: number) => void;
	onToggleFullscreen: () => void;
	/** 浏览器支持画中画时给出。 */
	onPictureInPicture?: () => void;
	/** 倍速菜单开合，展开时控制条不隐藏。 */
	onMenuOpen: (open: boolean) => void;
}

function Tool({ className, ...props }: ComponentProps<"button"> & { "aria-label": string }) {
	return (
		<button
			type="button"
			title={props["aria-label"]}
			{...props}
			className={cn(
				"grid h-9 min-w-9 shrink-0 place-items-center rounded-full transition-colors hover:bg-(--image-overlay-foreground)/18 active:bg-(--image-overlay-foreground)/28 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current",
				className,
			)}
		/>
	);
}

const rateLabel = (rate: number) => `${rate}×`;

function RateMenu({
	rate,
	onChange,
	onOpenChange,
}: {
	rate: number;
	onChange: (rate: number) => void;
	onOpenChange: (open: boolean) => void;
}) {
	const [open, setOpen] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);
	const change = (next: boolean) => {
		setOpen(next);
		onOpenChange(next);
	};
	const changeRef = useRef(change);
	changeRef.current = change;
	useEffect(() => {
		if (!open) return;
		rootRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
		const close = (event: PointerEvent) => {
			if (!rootRef.current?.contains(event.target as Node)) changeRef.current(false);
		};
		document.addEventListener("pointerdown", close, true);
		return () => document.removeEventListener("pointerdown", close, true);
	}, [open]);
	const onKeyDown = (event: KeyboardEvent) => {
		if (!open) return;
		event.stopPropagation();
		const items = [
			...(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []),
		];
		const index = items.indexOf(document.activeElement as HTMLElement);
		if (event.key === "Escape") {
			event.preventDefault();
			change(false);
			rootRef.current?.querySelector("button")?.focus();
		} else if (event.key.startsWith("Arrow")) {
			event.preventDefault();
			const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
			items[(index + step + items.length) % items.length]?.focus();
		} else if (event.key === "Tab") change(false);
	};
	return (
		<div ref={rootRef} role="presentation" className="relative" onKeyDown={onKeyDown}>
			<Tool
				aria-label={`倍速，当前 ${rateLabel(rate)}`}
				title="倍速"
				aria-haspopup="menu"
				aria-expanded={open}
				className="px-2 text-sm font-medium tabular-nums"
				onClick={() => change(!open)}
			>
				{rateLabel(rate)}
			</Tool>
			{open && (
				// 横着排，横向视频在手机上只有一百多像素高，竖排放不下
				<div
					role="menu"
					aria-label="倍速"
					aria-orientation="horizontal"
					className="absolute -right-9 bottom-[calc(100%+3rem)] flex rounded-full @xl:bottom-[calc(100%+0.75rem)] bg-(--image-overlay-strong) p-1"
				>
					{PLAYBACK_RATES.map((option) => (
						<button
							key={option}
							type="button"
							role="menuitemradio"
							aria-checked={option === rate}
							onClick={() => {
								onChange(option);
								change(false);
							}}
							className="h-8 min-w-11 rounded-full px-2 text-xs tabular-nums transition-colors hover:bg-(--image-overlay-foreground)/18 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current aria-checked:bg-(--image-overlay-foreground) aria-checked:font-semibold aria-checked:text-(--image-overlay-strong)"
						>
							{rateLabel(option)}
						</button>
					))}
				</div>
			)}
		</div>
	);
}

/** 浮在画面底部的一条控制条：窄的地方进度条单独占一行。 */
export function VideoControls({
	state,
	videoRef,
	compact,
	visible,
	isFullscreen,
	onTogglePlay,
	onSeek,
	onScrubbing,
	onSetVolume,
	onToggleMute,
	onSetPlaybackRate,
	onToggleFullscreen,
	onPictureInPicture,
	onMenuOpen,
}: VideoControlsProps) {
	const silent = state.isMuted || state.volume === 0;
	const VolumeIcon = silent ? VolumeX : state.volume < 0.5 ? Volume1 : Volume2;
	const playLabel = state.isEnded ? "重播" : state.isPlaying ? "暂停" : "播放";
	const track = (
		<MediaTrack
			label="播放进度"
			value={state.currentTime}
			max={state.duration}
			step={5}
			buffered={state.bufferedEnd}
			formatValue={formatTime}
			tip
			live={state.isPlaying ? videoRef : undefined}
			onChange={onSeek}
			onDragging={onScrubbing}
		/>
	);
	const mute = (
		<Tool
			aria-label={silent ? "取消静音" : "静音"}
			className={compact ? "h-8 min-w-8" : undefined}
			onClick={onToggleMute}
		>
			<VolumeIcon {...iconProps(18)} />
		</Tool>
	);
	return (
		<div
			data-video-controls
			className={cn(
				"absolute text-(--image-overlay-foreground) transition-[opacity,translate] duration-200",
				compact ? "inset-x-2 bottom-2" : "inset-x-2 bottom-2 @xl:inset-x-4 @xl:bottom-4",
				!visible &&
					"pointer-events-none translate-y-1 opacity-0 focus-within:pointer-events-auto focus-within:translate-y-0 focus-within:opacity-100",
			)}
		>
			<div
				className={cn(
					"mx-auto flex items-center bg-(--image-overlay-strong)",
					compact
						? "h-10 gap-1 rounded-full px-1"
						: "max-w-3xl flex-wrap gap-x-1 rounded-3xl px-2 pt-1 pb-1.5 @xl:flex-nowrap @xl:rounded-full @xl:py-1.5",
				)}
			>
				<Tool
					aria-label={playLabel}
					className={compact ? "h-8 min-w-8" : undefined}
					onClick={onTogglePlay}
				>
					<VideoGlyph
						shape={state.isEnded ? "replay" : state.isPlaying ? "pause" : "play"}
					/>
				</Tool>
				{compact ? (
					<>
						<div className="min-w-0 flex-1 px-1.5">{track}</div>
						<span className="hidden shrink-0 text-xs tabular-nums @3xs:inline">
							{formatTime(state.currentTime)}
						</span>
						{mute}
					</>
				) : (
					<>
						<span className="shrink-0 px-1.5 text-xs tabular-nums @xl:text-sm">
							{formatTime(state.currentTime)}
							<span className="opacity-65"> / {formatTime(state.duration)}</span>
						</span>
						<div className="order-first min-w-0 basis-full px-2.5 @xl:order-0 @xl:basis-0 @xl:grow">
							{track}
						</div>
						<div className="group/volume relative ml-auto @xl:ml-0">
							{mute}
							{/* 手机的音量由机身按键管，浏览器里调不了 */}
							<div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 pb-12 opacity-0 @xl:pb-3 transition-opacity group-focus-within/volume:pointer-events-auto group-focus-within/volume:opacity-100 group-hover/volume:pointer-events-auto group-hover/volume:opacity-100 pointer-coarse:hidden">
								<div className="rounded-full bg-(--image-overlay-strong) px-0.5 py-3">
									<MediaTrack
										label="音量"
										vertical
										value={silent ? 0 : state.volume}
										max={1}
										step={0.1}
										formatValue={(value) => `${Math.round(value * 100)}%`}
										onChange={onSetVolume}
									/>
								</div>
							</div>
						</div>
						<RateMenu
							rate={state.playbackRate}
							onChange={onSetPlaybackRate}
							onOpenChange={onMenuOpen}
						/>
						{onPictureInPicture && (
							<Tool
								aria-label="小窗播放"
								className="hidden @xl:grid"
								onClick={onPictureInPicture}
							>
								<PictureInPicture2 {...iconProps(18)} />
							</Tool>
						)}
						<Tool
							aria-label={isFullscreen ? "退出全屏" : "全屏"}
							onClick={onToggleFullscreen}
						>
							{isFullscreen ? (
								<Minimize {...iconProps(18)} />
							) : (
								<Maximize {...iconProps(18)} />
							)}
						</Tool>
					</>
				)}
			</div>
		</div>
	);
}
