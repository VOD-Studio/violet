import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { Expand } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
	type KeyboardEvent,
	type MouseEvent,
	type PointerEvent,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { useVideoPlayer } from "../hooks/useVideoPlayer";
import { useVideoSource } from "../hooks/useVideoSource";
import type { VideoPlayerProps } from "../types/video-preview-types";
import { formatTime } from "../utils/format";
import { VideoCenter } from "./VideoCenter";
import { VideoControls } from "./VideoControls";

/** 播放中这么久没有操作就收起控制条。 */
const HIDE_AFTER = 2600;
/** 按住这么久开始倍速。 */
const HOLD_AFTER = 450;
/** 两次点击在这个间隔内算双击。 */
const DOUBLE_TAP = 300;
/** 自动选清晰度时，播放中等这么久还没数据就降一档。 */
const STALL_AFTER = 1500;
const SKIP = 10;
const CHIP =
	"rounded-full bg-(--image-overlay-strong) px-2.5 py-1 text-xs font-medium text-(--image-overlay-foreground) tabular-nums";

type LegacyVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

function captureFrame(video: HTMLVideoElement) {
	if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth) return;
	const canvas = document.createElement("canvas");
	canvas.width = video.videoWidth;
	canvas.height = video.videoHeight;
	canvas.getContext("2d")?.drawImage(video, 0, 0);
	return canvas;
}

/**
 * 站点自己的视频播放器，不出现浏览器原生的控件和加载圈。
 *
 * 鼠标点画面播放或暂停，双击全屏；触屏点画面显示或收起控制条，双击两侧前后跳 10 秒，按住两倍速。
 */
export function VideoPlayer({
	url,
	sources,
	name = "视频",
	poster,
	size = "full",
	autoPlay = false,
	startAt,
	frame,
	onExpand,
	onTime,
	onPlayingChange,
	onMetadata,
	onSurfacePointerDown,
	bare = false,
	className,
	style,
}: VideoPlayerProps) {
	const compact = size === "compact";
	const player = useVideoPlayer({ autoPlay, startAt });
	const { state, error, videoRef } = player;
	/** 换清晰度时停住的那一帧。 */
	const [heldFrame, setHeldFrame] = useState<HTMLCanvasElement>();
	const quality = useVideoSource({
		url,
		sources,
		onBeforeSwitch: () => {
			const video = videoRef.current;
			if (video && state.hasStarted) setHeldFrame((held) => held ?? captureFrame(video));
			player.hold();
		},
	});
	const rootRef = useRef<HTMLDivElement>(null);
	const [active, setActive] = useState(true);
	const [activity, setActivity] = useState(0);
	const [menuOpen, setMenuOpen] = useState(false);
	const [scrubbing, setScrubbing] = useState(false);
	const [isFullscreen, setIsFullscreen] = useState(false);
	const [holding, setHolding] = useState(false);
	const [skip, setSkip] = useState<{ side: -1 | 1; total: number; key: number } | null>(null);
	const [posterFailed, setPosterFailed] = useState(false);
	const [letterboxed, setLetterboxed] = useState(false);
	const [canPip, setCanPip] = useState(false);
	const pointerType = useRef("mouse");
	const lastTap = useRef({ time: 0, side: 0 });
	const holdTimer = useRef(0);
	const heldRate = useRef<number | null>(null);
	const resumeAfterScrub = useRef(false);

	const wake = useCallback(() => {
		setActive(true);
		setActivity((count) => count + 1);
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: activity 每次操作加一，用来重新计时
	useEffect(() => {
		if (!active || !state.isPlaying || menuOpen || scrubbing) return;
		const timer = window.setTimeout(() => setActive(false), HIDE_AFTER);
		return () => window.clearTimeout(timer);
	}, [active, activity, state.isPlaying, menuOpen, scrubbing]);
	useEffect(() => {
		if (!state.isWaiting) setHeldFrame(undefined);
	}, [state.isWaiting]);
	const stalledRef = useRef(quality.stalled);
	stalledRef.current = quality.stalled;
	const stalling = state.isWaiting && state.isPlaying && state.hasStarted && !heldFrame;
	useEffect(() => {
		if (!stalling) return;
		const timer = window.setTimeout(() => stalledRef.current(), STALL_AFTER);
		return () => window.clearTimeout(timer);
	}, [stalling]);
	useEffect(() => {
		if (!skip) return;
		const timer = window.setTimeout(() => setSkip(null), 650);
		return () => window.clearTimeout(timer);
	}, [skip]);
	useEffect(() => {
		setCanPip(document.pictureInPictureEnabled === true);
		const change = () => setIsFullscreen(document.fullscreenElement === rootRef.current);
		document.addEventListener("fullscreenchange", change);
		return () => {
			document.removeEventListener("fullscreenchange", change);
			window.clearTimeout(holdTimer.current);
		};
	}, []);
	useEffect(() => onTime?.(state.currentTime), [onTime, state.currentTime]);
	useEffect(() => {
		if (state.hasStarted) onPlayingChange?.(state.isPlaying);
	}, [onPlayingChange, state.hasStarted, state.isPlaying]);

	const toggleFullscreen = useCallback(() => {
		const root = rootRef.current;
		if (document.fullscreenElement) void document.exitFullscreen();
		else if (root?.requestFullscreen) void root.requestFullscreen().catch(() => {});
		// iPhone 只允许视频元素自己全屏
		else (videoRef.current as LegacyVideo | null)?.webkitEnterFullscreen?.();
	}, [videoRef]);

	const togglePlay = () => {
		if (!state.hasStarted) quality.follow();
		player.togglePlay();
	};
	const jump = (side: -1 | 1) => {
		player.seekBy(side * SKIP);
		setSkip((previous) => ({
			side,
			total: (previous?.side === side ? previous.total : 0) + SKIP,
			key: performance.now(),
		}));
		wake();
	};

	const releaseHold = () => {
		window.clearTimeout(holdTimer.current);
		if (heldRate.current === null || !videoRef.current) return;
		videoRef.current.playbackRate = heldRate.current;
		setHolding(false);
	};
	const onPointerDown = (event: PointerEvent) => {
		pointerType.current = event.pointerType;
		heldRate.current = null;
		if (event.button !== 0) return;
		onSurfacePointerDown?.(event);
		if (!state.isPlaying) return;
		holdTimer.current = window.setTimeout(() => {
			const video = videoRef.current;
			if (!video || video.paused) return;
			heldRate.current = video.playbackRate;
			video.playbackRate = 2;
			setHolding(true);
			setActive(false);
		}, HOLD_AFTER);
	};
	const onClick = (event: MouseEvent) => {
		// 松开倍速时也会收到一次点击
		if (heldRate.current !== null) {
			heldRate.current = null;
			return;
		}
		if (error) return;
		if (pointerType.current === "mouse" || !state.hasStarted) {
			togglePlay();
			return;
		}
		const rect = event.currentTarget.getBoundingClientRect();
		const part = (event.clientX - rect.left) / rect.width;
		const side = part < 0.35 ? -1 : part > 0.65 ? 1 : 0;
		const now = performance.now();
		const again = now - lastTap.current.time < DOUBLE_TAP && lastTap.current.side === side;
		lastTap.current = { time: now, side };
		if (again && side !== 0) jump(side);
		else if (again) togglePlay();
		else if (active && state.isPlaying) setActive(false);
		else wake();
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
		const onButton = event.target instanceof HTMLButtonElement;
		const action = {
			" ": onButton ? undefined : togglePlay,
			k: togglePlay,
			ArrowLeft: () => player.seekBy(-5),
			ArrowRight: () => player.seekBy(5),
			j: () => jump(-1),
			l: () => jump(1),
			ArrowUp: () => player.setVolume(state.volume + 0.1),
			ArrowDown: () => player.setVolume(state.volume - 0.1),
			m: player.toggleMute,
			f: compact ? undefined : toggleFullscreen,
		}[event.key.length === 1 ? event.key.toLowerCase() : event.key];
		if (!action) return;
		event.preventDefault();
		event.stopPropagation();
		action();
		wake();
	};

	const followRef = useRef(quality.follow);
	followRef.current = quality.follow;
	const expand = () => {
		const video = videoRef.current;
		const origin = rootRef.current;
		if (!video || !origin) return;
		const playing = !state.hasStarted || !video.paused;
		player.pause();
		onExpand?.({
			origin,
			time: state.hasStarted ? video.currentTime : 0,
			playing,
			ratio: video.videoWidth ? video.videoWidth / video.videoHeight : undefined,
			frame: state.hasStarted ? captureFrame(video) : undefined,
			resume: (time, playing) => {
				followRef.current();
				player.seek(time);
				if (playing) player.play();
			},
		});
	};

	const covered = !state.hasStarted;
	const center = error
		? "error"
		: scrubbing
			? ""
			: state.isWaiting
				? "wait"
				: state.isPlaying
					? ""
					: state.isEnded
						? "replay"
						: "play";
	const showControls = !error && (compact ? state.hasStarted : state.duration > 0);
	const visible = active || !state.isPlaying;

	return (
		<div
			ref={rootRef}
			role="group"
			aria-label={name}
			tabIndex={compact ? undefined : 0}
			data-video-player={size}
			style={style}
			onKeyDown={onKeyDown}
			onPointerMove={(event) => event.pointerType === "mouse" && wake()}
			onPointerLeave={(event) => {
				if (event.pointerType === "mouse" && state.isPlaying && !scrubbing && !menuOpen)
					setActive(false);
			}}
			onFocus={wake}
			className={cn(
				"@container relative isolate flex overflow-hidden outline-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
				(!bare || isFullscreen) && "bg-(--image-overlay-strong)",
				!visible && !compact && "cursor-none",
				className,
			)}
		>
			{/* 画面比例和窗口对不上时，用放大的封面填满两边 */}
			{poster && !posterFailed && letterboxed && !bare && !isFullscreen && (
				<img
					src={poster}
					alt=""
					aria-hidden="true"
					className="absolute inset-0 -z-10 size-full scale-125 object-cover opacity-60 blur-2xl"
				/>
			)}
			{/* biome-ignore lint/a11y/useKeyWithClickEvents: 键盘用播放键和快捷键完成同样的操作 */}
			<div
				data-video-surface
				className={cn(
					"relative flex min-h-0 w-full items-center justify-center [-webkit-touch-callout:none]",
					onSurfacePointerDown ? "touch-none" : "touch-pan-y",
				)}
				onPointerDown={onPointerDown}
				onPointerUp={releaseHold}
				onPointerCancel={releaseHold}
				onPointerLeave={releaseHold}
				onClick={onClick}
				onDoubleClick={() => {
					if (pointerType.current !== "mouse") return;
					if (compact) expand();
					else toggleFullscreen();
				}}
				onContextMenu={(event) => heldRate.current !== null && event.preventDefault()}
			>
				<video
					{...player.videoProps}
					aria-label={name}
					// 手机上不带时间点就不画第一帧
					src={`${quality.src}#t=0.001`}
					onLoadedMetadata={(event) => {
						player.videoProps.onLoadedMetadata(event);
						const { videoWidth, videoHeight, duration } = event.currentTarget;
						if (!videoWidth) return;
						onMetadata?.({ width: videoWidth, height: videoHeight, duration });
						const { clientWidth, clientHeight } = event.currentTarget;
						setLetterboxed(
							Math.abs((clientHeight * videoWidth) / videoHeight - clientWidth) > 4,
						);
					}}
					// 只读到信息还不算换好，之后仍可能放不出来
					onCanPlay={quality.settled}
					onError={(event) => {
						if (!quality.failed()) player.videoProps.onError(event);
					}}
					className="size-full object-contain"
				/>
				{heldFrame && <Cover frame={heldFrame} shown />}
				<Cover
					frame={frame}
					poster={posterFailed ? undefined : poster}
					shown={covered}
					onError={() => setPosterFailed(true)}
				/>
			</div>

			<AnimatePresence>
				{skip && (
					<motion.div
						key={skip.side}
						initial={{ opacity: 0 }}
						animate={{ opacity: 1 }}
						exit={{ opacity: 0 }}
						transition={{ duration: 0.15 }}
						className={cn(
							"pointer-events-none absolute inset-y-0 grid w-2/5 place-items-center from-(--image-overlay-strong) to-transparent text-sm font-medium text-(--image-overlay-foreground) tabular-nums",
							skip.side < 0 ? "left-0 bg-linear-to-r" : "right-0 bg-linear-to-l",
						)}
					>
						<motion.span
							key={skip.key}
							initial={{ scale: 0.8, x: skip.side * -6 }}
							animate={{ scale: 1, x: 0 }}
						>
							{skip.side < 0 ? "后退" : "前进"} {skip.total} 秒
						</motion.span>
					</motion.div>
				)}
				{holding && (
					<motion.div
						key="holding"
						initial={{ opacity: 0, y: -6 }}
						animate={{ opacity: 1, y: 0 }}
						exit={{ opacity: 0, y: -6 }}
						transition={{ duration: 0.15 }}
						className="pointer-events-none absolute inset-x-0 top-3 flex justify-center"
					>
						<span className={CHIP}>2× 播放中</span>
					</motion.div>
				)}
				{quality.notice && (
					<motion.div
						key="notice"
						role="status"
						initial={{ opacity: 0, y: -6 }}
						animate={{ opacity: 1, y: 0 }}
						exit={{ opacity: 0, y: -6 }}
						transition={{ duration: 0.15 }}
						className="pointer-events-none absolute inset-x-0 top-3 flex justify-center"
					>
						<span className={CHIP}>{quality.notice}</span>
					</motion.div>
				)}
			</AnimatePresence>

			<VideoCenter
				compact={compact}
				show={center}
				error={error}
				url={quality.src}
				name={name}
				onPlay={() => {
					if (!state.hasStarted) quality.follow();
					player.play();
				}}
				onRetry={player.retry}
			/>

			{compact && covered && state.duration > 0 && !error && (
				<span className={cn(CHIP, "pointer-events-none absolute bottom-2 left-2")}>
					{formatTime(state.duration)}
				</span>
			)}
			{/* 控制条收起后只留一条细线说明放到哪了 */}
			{compact && !covered && !visible && (
				<span
					aria-hidden="true"
					className="pointer-events-none absolute inset-x-0 bottom-0 h-0.75 bg-(--image-overlay)"
				>
					<span
						className="block size-full origin-left bg-(--image-overlay-foreground) transition-transform duration-300 ease-linear"
						style={{
							transform: `scaleX(${state.duration ? state.currentTime / state.duration : 0})`,
						}}
					/>
				</span>
			)}
			{showControls && (
				<VideoControls
					state={state}
					videoRef={videoRef}
					compact={compact}
					visible={visible}
					isFullscreen={isFullscreen}
					quality={compact ? undefined : quality}
					onTogglePlay={togglePlay}
					onSeek={player.seek}
					onScrubbing={(next) => {
						setScrubbing(next);
						if (next) {
							resumeAfterScrub.current = videoRef.current?.paused === false;
							player.pause();
						} else if (resumeAfterScrub.current) player.play();
						wake();
					}}
					onSetVolume={player.setVolume}
					onToggleMute={player.toggleMute}
					onSetPlaybackRate={player.setPlaybackRate}
					onToggleFullscreen={toggleFullscreen}
					onPictureInPicture={
						canPip
							? () => {
									if (document.pictureInPictureElement)
										void document.exitPictureInPicture();
									else
										void videoRef.current
											?.requestPictureInPicture()
											.catch(() => {});
								}
							: undefined
					}
					onMenuOpen={setMenuOpen}
				/>
			)}
			{onExpand && !error && (
				<button
					type="button"
					aria-label="放大查看视频"
					title="放大查看"
					onClick={expand}
					className={cn(
						"absolute top-2 right-2 grid size-8 place-items-center rounded-full bg-(--image-overlay-strong) text-(--image-overlay-foreground) transition-opacity after:absolute after:-inset-1.5 hover:bg-(--image-overlay) focus-visible:opacity-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current",
						!visible && "opacity-0",
					)}
				>
					<Expand {...iconProps(16)} />
				</button>
			)}
		</div>
	);
}

function Cover({
	frame,
	poster,
	shown,
	onError,
}: {
	frame?: HTMLCanvasElement;
	poster?: string;
	shown: boolean;
	onError?: () => void;
}) {
	const hostRef = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const host = hostRef.current;
		if (!host || !frame) return;
		frame.className = "size-full object-contain";
		host.append(frame);
		return () => frame.remove();
	}, [frame]);
	if (!frame && !poster) return null;
	return (
		<div
			ref={hostRef}
			aria-hidden="true"
			className={cn(
				"pointer-events-none absolute inset-0 transition-opacity duration-200",
				!shown && "opacity-0",
			)}
		>
			{!frame && (
				<img
					src={poster}
					alt=""
					draggable={false}
					onError={onError}
					className="size-full object-contain"
				/>
			)}
		</div>
	);
}
