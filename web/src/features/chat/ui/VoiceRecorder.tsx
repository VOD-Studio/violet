import { formatTime } from "@shared/ui/audio-preview/utils/format";
import { Button } from "@violet/ui";
import { cn } from "cn";
import { ChevronLeft, LockKeyhole, Mic, Pause, Trash2 } from "lucide-react";
import { motion, useTransform } from "motion/react";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LIFT_LOCK_PX, SLIDE_CANCEL_PX, type UseVoiceHoldReturn } from "../hooks/use-voice-hold";
import { useVoicePlayback } from "../hooks/use-voice-playback";
import { type UseVoiceRecorderReturn, VOICE_LEVEL_MS } from "../hooks/use-voice-recorder";
import { resample } from "../lib/voice-wave";
import { VoicePlayButton } from "./VoicePlayButton";
import { VoiceWaveform } from "./VoiceWaveform";

const BAR_STEP = 5;

/** 录音时的实时声波，新的声音从右边的话筒那头进来。 */
function LiveWave({ levels, moving }: { levels: RefObject<number[]>; moving: boolean }) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		const canvas = canvasRef.current;
		const context = canvas?.getContext("2d");
		if (!canvas || !context || !moving) return;
		const { color } = getComputedStyle(canvas);
		let frame = 0;
		let seen = levels.current.length;
		let arrived = performance.now();
		const draw = (now: number) => {
			const ratio = window.devicePixelRatio || 1;
			const { clientWidth, clientHeight } = canvas;
			if (canvas.width !== Math.round(clientWidth * ratio)) {
				canvas.width = Math.round(clientWidth * ratio);
				canvas.height = Math.round(clientHeight * ratio);
			}
			if (levels.current.length !== seen) {
				seen = levels.current.length;
				arrived = now;
			}
			// 两次取样之间按时间平移，声波匀速流动
			const shift = Math.min(1, (now - arrived) / VOICE_LEVEL_MS) * BAR_STEP;
			context.setTransform(ratio, 0, 0, ratio, 0, 0);
			context.clearRect(0, 0, clientWidth, clientHeight);
			context.strokeStyle = color;
			context.lineWidth = 2.6;
			context.lineCap = "round";
			for (let i = 0; ; i++) {
				const x = clientWidth + 2 - shift - i * BAR_STEP;
				if (x < 2) break;
				const level = levels.current[seen - 1 - i];
				context.globalAlpha = level === undefined ? 0.32 : 1;
				const height = Math.max(0.01, (level ?? 0) * (clientHeight - 4));
				context.beginPath();
				context.moveTo(x, (clientHeight - height) / 2);
				context.lineTo(x, (clientHeight + height) / 2);
				context.stroke();
			}
			frame = requestAnimationFrame(draw);
		};
		frame = requestAnimationFrame(draw);
		return () => cancelAnimationFrame(frame);
	}, [levels, moving]);
	return <canvas ref={canvasRef} data-dust className="h-9 min-w-10 flex-1 text-primary" />;
}

/** 试听的波形占满剩余宽度，竖线条数随宽度变化。 */
function useBarCount() {
	const ref = useRef<HTMLDivElement>(null);
	const [count, setCount] = useState(24);
	useLayoutEffect(() => {
		const element = ref.current;
		if (!element) return;
		const measure = () =>
			setCount(Math.max(12, Math.floor((element.clientWidth + 2) / BAR_STEP) || 24));
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	return [ref, count] as const;
}

/** 暂停后试听已经录下的内容。 */
function VoiceTakePreview({ voice }: { voice: UseVoiceRecorderReturn }) {
	const playback = useVoicePlayback(voice.previewURL ?? "", voice.seconds);
	const [ref, count] = useBarCount();
	const ready = Boolean(voice.previewURL) && !playback.failed;
	return (
		<>
			<audio {...playback.audioProps} src={voice.previewURL ?? undefined} />
			<VoicePlayButton
				className="size-8 pointer-coarse:size-9"
				shape={playback.playing ? "pause" : "play"}
				aria-label={playback.playing ? "暂停试听" : "试听录音"}
				disabled={!ready}
				onClick={playback.togglePlay}
			/>
			<div ref={ref} data-dust className="min-w-0 flex-1">
				<VoiceWaveform
					audioRef={playback.audioRef}
					bars={resample(voice.levels.current, count)}
					duration={ready ? playback.duration : 0}
					currentTime={playback.currentTime}
					playing={playback.playing}
					onSeek={playback.seek}
					onStart={playback.togglePlay}
					formatValue={playback.formatValue}
				/>
			</div>
			<span className="shrink-0 text-sm tabular-nums text-muted-foreground">
				{formatTime(
					playback.started || playback.playing ? playback.currentTime : voice.seconds,
				)}
			</span>
		</>
	);
}

/** 红点与已录时间。 */
function RecordingClock({ voice }: { voice: UseVoiceRecorderReturn }) {
	const live = voice.status === "recording";
	return (
		<span
			data-dust
			className="flex min-w-14 shrink-0 items-center gap-2 text-[15px] font-semibold tabular-nums"
		>
			<span
				aria-hidden="true"
				className={cn(
					"size-2.5 rounded-full bg-destructive",
					live ? "animate-pulse motion-reduce:animate-none" : "opacity-40",
				)}
			/>
			{formatTime(voice.seconds)}
		</span>
	);
}

const ANNOUNCEMENTS: Record<UseVoiceRecorderReturn["status"], string> = {
	idle: "",
	starting: "正在打开麦克风",
	recording: "正在录音",
	paused: "录音已暂停，可以试听",
	encoding: "正在处理录音",
};

export interface VoiceRecorderBarProps {
	ref?: RefObject<HTMLDivElement | null>;
	voice: UseVoiceRecorderReturn;
	hold: UseVoiceHoldReturn;
	/** 丢弃录音。 */
	onCancel: () => void;
}

/** 录音时替换整行输入栏：按住时提示左滑取消，锁定后给出删除、暂停与试听。 */
export function VoiceRecorderBar({ ref, voice, hold, onCancel }: VoiceRecorderBarProps) {
	const hintOpacity = useTransform(hold.slide, [-SLIDE_CANCEL_PX, 0], [0, 1]);
	const paused = voice.status === "paused";
	return (
		<div
			ref={ref}
			className="absolute inset-x-0 bottom-0 flex h-13.5 items-center gap-1.5 ps-1.5 pe-4"
		>
			<span role="status" className="sr-only">
				{ANNOUNCEMENTS[voice.status]}
			</span>
			{hold.holding ? (
				<div className="flex min-w-0 flex-1 items-center gap-3 ps-3">
					<RecordingClock voice={voice} />
					<motion.span
						data-dust
						aria-hidden="true"
						style={{ x: hold.slide, opacity: hintOpacity }}
						className="mx-auto flex min-w-0 items-center gap-1 truncate text-sm text-muted-foreground"
					>
						<ChevronLeft className="size-4 shrink-0" />
						{voice.status === "starting" ? "正在打开麦克风" : "左滑取消"}
					</motion.span>
					<div className="flex max-w-[46%] min-w-0 flex-1">
						<LiveWave levels={voice.levels} moving={voice.status === "recording"} />
					</div>
				</div>
			) : (
				<>
					<Button
						aria-label="删除录音"
						title="删除录音（Esc）"
						iconOnly
						size="sm"
						variant="ghost"
						className="size-10.5 rounded-full"
						disabled={voice.status === "encoding"}
						onClick={onCancel}
					>
						<Trash2 className="size-5.5 text-destructive" />
					</Button>
					{paused ? (
						<VoiceTakePreview voice={voice} />
					) : (
						<>
							<RecordingClock voice={voice} />
							<LiveWave levels={voice.levels} moving={voice.status === "recording"} />
						</>
					)}
					<Button
						aria-label={paused ? "继续录音" : "暂停录音"}
						title={paused ? "继续录音" : "暂停录音"}
						iconOnly
						size="sm"
						variant="ghost"
						className={cn(
							"size-10.5 rounded-full",
							paused ? "text-destructive" : "text-muted-foreground",
						)}
						disabled={voice.status !== "recording" && !paused}
						onClick={paused ? voice.resume : voice.pause}
					>
						{paused ? <Mic className="size-5.5" /> : <Pause className="size-5.5" />}
					</Button>
				</>
			)}
		</div>
	);
}

/**
 * 按住录音时浮在手指下的大按钮，随音量起伏，上方是锁定提示。
 *
 * @remarks 输入栏的滚动容器会裁掉超出的部分，所以挂到湖面上；只作视觉反馈，不接收事件。
 */
export function VoiceHoldButton({
	anchorRef,
	voice,
	hold,
}: {
	anchorRef: RefObject<HTMLElement | null>;
	voice: UseVoiceRecorderReturn;
	hold: UseVoiceHoldReturn;
}) {
	const [center, setCenter] = useState<{ x: number; y: number } | null>(null);
	const haloRef = useRef<HTMLSpanElement>(null);
	const lockY = useTransform(hold.lift, [-LIFT_LOCK_PX, 0], [14, 0]);
	const lockScale = useTransform(hold.lift, [-LIFT_LOCK_PX, 0], [1.15, 1]);

	useLayoutEffect(() => {
		const rect = anchorRef.current?.getBoundingClientRect();
		if (rect) setCenter({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
	}, [anchorRef]);

	const { levels } = voice;
	const host = anchorRef.current?.closest(".chat-lake") ?? document.body;
	useEffect(() => {
		if (!center) return;
		let frame = 0;
		let shown = 0;
		const pulse = () => {
			// 追着最新音量走，光圈起伏才柔和
			shown += ((levels.current.at(-1) ?? 0) - shown) * 0.18;
			haloRef.current?.style.setProperty("transform", `scale(${1 + shown * 0.7})`);
			frame = requestAnimationFrame(pulse);
		};
		frame = requestAnimationFrame(pulse);
		return () => cancelAnimationFrame(frame);
	}, [center, levels]);

	if (!center) return null;
	return createPortal(
		<div
			aria-hidden="true"
			data-voice-hold
			style={{ left: center.x, top: center.y }}
			className="pointer-events-none fixed z-(--layer-float) size-0"
		>
			<motion.div
				initial={{ opacity: 0, y: 24 }}
				animate={{ opacity: 1, y: 0 }}
				transition={{ duration: 0.18 }}
				className="absolute -inset-s-5.25 bottom-21"
			>
				<motion.div
					style={{ y: lockY, scale: lockScale }}
					className="grid size-10.5 place-items-center rounded-full bg-card text-foreground shadow-soft"
				>
					<LockKeyhole className="size-5" />
				</motion.div>
			</motion.div>
			<motion.div
				style={{ x: hold.slide, y: hold.lift }}
				className="absolute -inset-s-9 -top-9 size-18"
			>
				<motion.div
					initial={{ scale: 0.45 }}
					animate={{ scale: 1 }}
					transition={{ type: "spring", stiffness: 520, damping: 26 }}
					className="relative grid size-full place-items-center"
				>
					<span
						ref={haloRef}
						className="absolute inset-0 rounded-full bg-destructive/20 will-change-transform"
					/>
					<span className="absolute inset-0 rounded-full bg-destructive" />
					<Mic className="relative size-7 text-destructive-foreground" />
				</motion.div>
			</motion.div>
		</div>,
		host,
	);
}
