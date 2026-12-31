import { iconProps } from "@violet/ui";
import { cn } from "cn";
import {
	Check,
	Maximize,
	Minimize,
	PictureInPicture2,
	Volume1,
	Volume2,
	VolumeX,
} from "lucide-react";
import {
	type ComponentProps,
	type KeyboardEvent,
	type ReactNode,
	type RefObject,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import type { VideoQualityControl } from "../hooks/useVideoSource";
import {
	PLAYBACK_RATES,
	type VideoPlayerState,
	type VideoSource,
} from "../types/video-preview-types";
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
	/** 至少两档清晰度时给出按钮。 */
	quality?: VideoQualityControl;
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
	/** 菜单开合，展开时控制条不隐藏。 */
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

interface ToolMenuProps {
	/** 按钮的读屏名称，要带上当前的选择。 */
	label: string;
	/** 菜单的名称，也是按钮的提示。 */
	name: string;
	text: string;
	horizontal?: boolean;
	className: string;
	onOpenChange: (open: boolean) => void;
	children: (close: () => void) => ReactNode;
}

/** 控制条上点开一组单选项的按钮；方向键移动，Esc 和点外面收起。 */
function ToolMenu({
	label,
	name,
	text,
	horizontal = false,
	className,
	onOpenChange,
	children,
}: ToolMenuProps) {
	const [open, setOpen] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);
	const menuRef = useRef<HTMLDivElement>(null);
	const change = (next: boolean) => {
		setOpen(next);
		onOpenChange(next);
	};
	const changeRef = useRef(change);
	changeRef.current = change;
	useLayoutEffect(() => {
		const menu = menuRef.current;
		if (!open || !menu) return;
		// 矮的窗口里放不下全部选项时，菜单里滚动
		const player = menu.closest("[data-video-player]");
		if (player) {
			const room = menu.getBoundingClientRect().bottom - player.getBoundingClientRect().top;
			if (room > 0) menu.style.maxHeight = `${room - 8}px`;
		}
		menu.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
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
			...(rootRef.current?.querySelectorAll<HTMLElement>(
				'[role="menuitemradio"]:not(:disabled)',
			) ?? []),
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
				aria-label={label}
				title={name}
				aria-haspopup="menu"
				aria-expanded={open}
				className="px-2 text-sm font-medium whitespace-nowrap tabular-nums aria-expanded:bg-(--image-overlay-foreground)/18"
				onClick={() => change(!open)}
			>
				{text}
			</Tool>
			{open && (
				<div
					ref={menuRef}
					role="menu"
					aria-label={name}
					aria-orientation={horizontal ? "horizontal" : "vertical"}
					className={cn(
						"absolute bottom-[calc(100%+3rem)] bg-(--image-overlay-strong) @xl:bottom-[calc(100%+0.75rem)]",
						className,
					)}
				>
					{children(() => change(false))}
				</div>
			)}
		</div>
	);
}

function RateMenu({
	rate,
	onChange,
	onOpenChange,
}: {
	rate: number;
	onChange: (rate: number) => void;
	onOpenChange: (open: boolean) => void;
}) {
	return (
		// 横着排，横向视频在手机上只有一百多像素高，竖排放不下
		<ToolMenu
			label={`倍速，当前 ${rateLabel(rate)}`}
			name="倍速"
			text={rateLabel(rate)}
			horizontal
			className="-right-9 flex rounded-full p-1"
			onOpenChange={onOpenChange}
		>
			{(close) =>
				PLAYBACK_RATES.map((option) => (
					<button
						key={option}
						type="button"
						role="menuitemradio"
						aria-checked={option === rate}
						onClick={() => {
							onChange(option);
							close();
						}}
						className="h-8 min-w-11 rounded-full px-2 text-xs tabular-nums transition-colors hover:bg-(--image-overlay-foreground)/18 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current aria-checked:bg-(--image-overlay-foreground) aria-checked:font-semibold aria-checked:text-(--image-overlay-strong)"
					>
						{rateLabel(option)}
					</button>
				))
			}
		</ToolMenu>
	);
}

function QualityMenu({
	quality: { options = [], current, auto, choose },
	onOpenChange,
}: {
	quality: VideoQualityControl;
	onOpenChange: (open: boolean) => void;
}) {
	const text = auto || !current ? "自动" : current.label;
	return (
		<ToolMenu
			label={`清晰度，现在${auto && current ? `自动，${current.label}` : ` ${text}`}`}
			name="清晰度"
			text={text}
			// 底色叠两层，花的画面上也看得清字
			className="right-0 w-50 overflow-y-auto bg-linear-to-b from-(--image-overlay-strong) to-(--image-overlay-strong) overscroll-contain rounded-3xl p-2"
			onOpenChange={onOpenChange}
		>
			{(close) => {
				const item = (
					id: string,
					label: string,
					detail: string | undefined,
					checked: boolean,
					next?: VideoSource | "auto",
				) => (
					<button
						key={id}
						type="button"
						role="menuitemradio"
						aria-checked={checked}
						disabled={!next}
						onClick={() => {
							if (next) choose(next);
							close();
						}}
						className="flex min-h-13 w-full items-center justify-between gap-2 rounded-2xl px-3.5 py-1.5 text-left transition-colors not-disabled:hover:bg-(--image-overlay-foreground)/18 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current disabled:cursor-default aria-checked:bg-(--image-overlay-foreground)/18"
					>
						<span className={cn("grid", !next && "opacity-65")}>
							<span className="text-sm font-semibold">{label}</span>
							<span className="text-xs tabular-nums opacity-75">{detail}</span>
						</span>
						{checked && <Check {...iconProps(18)} />}
					</button>
				);
				return (
					<>
						{item("auto", "自动", current && `现在 ${current.label}`, auto, "auto")}
						{options.map((source) =>
							item(
								source.id,
								source.label,
								source.url ? source.detail : "还在传",
								!auto && source.id === current?.id,
								source.url ? source : undefined,
							),
						)}
					</>
				);
			}}
		</ToolMenu>
	);
}

/** 浮在画面底部的一条控制条：窄的地方进度条单独占一行。 */
export function VideoControls({
	state,
	videoRef,
	compact,
	visible,
	isFullscreen,
	quality,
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
						{quality?.options && (
							<QualityMenu quality={quality} onOpenChange={onMenuOpen} />
						)}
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
