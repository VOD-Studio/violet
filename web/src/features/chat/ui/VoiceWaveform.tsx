import { useReducedMotion } from "@shared/lib/motion";
import { cn } from "cn";
import { type RefObject, useEffect, useRef, useState } from "react";
import { createParticleField } from "../lib/particles";

const BAR_STEP = 4;
const BAR_WIDTH = 2;
const WAVE_HEIGHT = 24;
/** 没有波形时的样子，起伏很小，只表示这里是声音。 */
const placeholderBar = (i: number) =>
	0.16 + 0.24 * Math.abs(Math.sin(i * 0.9) * Math.sin(i * 0.23));
function wavePath(values: readonly number[]): string {
	return values
		.map((value, i) => {
			const height = Math.max(0.01, value * (WAVE_HEIGHT - BAR_WIDTH));
			return `M${i * BAR_STEP + BAR_WIDTH / 2} ${((WAVE_HEIGHT - height) / 2).toFixed(2)}v${height.toFixed(2)}`;
		})
		.join("");
}
/** 粒子可以飘出波形的范围，与画布的外扩一致。 */
const PARTICLE_MARGIN = 16;

export interface VoiceWaveformProps {
	audioRef: RefObject<HTMLAudioElement | null>;
	/** 每条竖线的高度，0 到 1。没有波形时只用到条数。 */
	bars: readonly number[];
	/** 还不知道波形：显示占位的起伏，放的时候跟着动。 */
	unknown?: boolean;
	/** 总秒数，为 0 时还不能拖动。 */
	duration: number;
	currentTime: number;
	playing: boolean;
	/** 正在下载：显示占位的起伏，并有一道光扫过。 */
	loading?: boolean;
	onSeek: (seconds: number) => void;
	/** 还没放过时直接点波形，从点的位置开始放。 */
	onStart?: () => void;
	formatValue: (seconds: number) => string;
	className?: string;
}

/** 刚从下载中变成有波形的这一次，竖线从中间长开；一开始就有波形时不动。 */
function useArriving(loading: boolean): boolean {
	const [waited, setWaited] = useState(loading);
	if (loading && !waited) setWaited(true);
	return waited && !loading;
}

/** 语音波形：播放时逐条填满，播放头飘出尘埃，点按或拖动可以跳转。 */
export function VoiceWaveform({
	audioRef,
	bars,
	unknown = false,
	duration,
	currentTime,
	playing,
	loading = false,
	onSeek,
	onStart,
	formatValue,
	className,
}: VoiceWaveformProps) {
	const rootRef = useRef<HTMLDivElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const barsRef = useRef(bars);
	barsRef.current = bars;
	const pressedIdle = useRef(false);
	const reduced = useReducedMotion();
	const width = bars.length * BAR_STEP - (BAR_STEP - BAR_WIDTH);
	const count = bars.length;
	const path = wavePath(unknown || loading ? bars.map((_, i) => placeholderBar(i)) : bars);
	const pathRef = useRef(path);
	pathRef.current = path;

	// 不知道波形时用起伏表示正在出声，不是真实的音量
	const swaying = unknown && playing && !reduced;
	useEffect(() => {
		const lines = rootRef.current?.querySelectorAll("path");
		if (!lines || !swaying) return;
		let frame = 0;
		const step = (now: number) => {
			const d = wavePath(
				Array.from(
					{ length: count },
					(_, i) =>
						0.12 +
						0.7 *
							Math.abs(
								Math.sin(now / 260 + i * 0.55) * Math.sin(now / 710 + i * 0.21),
							),
				),
			);
			for (const line of lines) line.setAttribute("d", d);
			frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);
		return () => {
			cancelAnimationFrame(frame);
			// 期间直接改了节点，React 不知道，这里换回它最后画的样子
			for (const line of lines) line.setAttribute("d", pathRef.current);
		};
	}, [swaying, count]);

	// 播放时逐帧推进。timeupdate 每秒只有几次，直接用会一跳一跳的
	useEffect(() => {
		const root = rootRef.current;
		const audio = audioRef.current;
		if (!root || !audio || !playing || !duration) return;
		const canvas = canvasRef.current;
		const field = canvas && !reduced ? createParticleField(canvas) : null;
		const color = getComputedStyle(root).color;
		let frame = 0;
		let emitted = 0;
		const step = (now: number) => {
			const played = Math.min(1, audio.currentTime / duration);
			root.style.setProperty("--played", `${played * 100}%`);
			if (field && now - emitted > 45) {
				emitted = now;
				const bar = barsRef.current[Math.floor(played * barsRef.current.length)] ?? 0;
				field.emit({
					x: PARTICLE_MARGIN + played * root.clientWidth,
					y:
						PARTICLE_MARGIN +
						root.clientHeight * (0.5 + (Math.random() - 0.5) * Math.max(0.2, bar)),
					vx: 6 + Math.random() * 22,
					vy: (Math.random() - 0.6) * 22,
					size: 1.2 + Math.random() * 1.4,
					life: 0.4 + Math.random() * 0.4,
					color,
				});
			}
			frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);
		return () => {
			cancelAnimationFrame(frame);
			field?.stop();
		};
	}, [audioRef, playing, duration, reduced]);

	useEffect(() => {
		if (playing) return;
		const played = duration ? Math.min(1, currentTime / duration) : 0;
		rootRef.current?.style.setProperty("--played", `${played * 100}%`);
	}, [playing, currentTime, duration]);

	const wave = (
		<path
			d={path}
			stroke="currentColor"
			strokeWidth={BAR_WIDTH}
			strokeLinecap="round"
			vectorEffect="non-scaling-stroke"
		/>
	);
	const arriving = useArriving(loading);
	return (
		<div
			ref={rootRef}
			className={cn(
				"relative h-6 max-w-full rounded-md outline-offset-4 has-focus-visible:outline-2 has-focus-visible:outline-current",
				className,
			)}
			style={{ width }}
		>
			<svg
				aria-hidden="true"
				viewBox={`0 0 ${width} ${WAVE_HEIGHT}`}
				preserveAspectRatio="none"
				className={cn(
					"absolute inset-0 size-full overflow-visible opacity-35",
					arriving && "chat-voice-arrive",
				)}
			>
				{wave}
			</svg>
			<svg
				aria-hidden="true"
				viewBox={`0 0 ${width} ${WAVE_HEIGHT}`}
				preserveAspectRatio="none"
				className={cn(
					"absolute inset-0 size-full overflow-visible",
					loading
						? "chat-voice-loading"
						: "[clip-path:inset(0_calc(100%-var(--played,0%))_0_0)]",
				)}
			>
				{wave}
			</svg>
			<canvas
				ref={canvasRef}
				className="pointer-events-none absolute -inset-4 h-[calc(100%+2rem)] w-[calc(100%+2rem)]"
			/>
			<input
				type="range"
				aria-label="语音进度"
				aria-valuetext={formatValue(currentTime)}
				min={0}
				max={duration || 1}
				step={0.1}
				value={Math.min(currentTime, duration || 1)}
				disabled={!duration}
				onChange={(event) => onSeek(event.currentTarget.valueAsNumber)}
				onPointerDown={() => {
					pressedIdle.current = !playing && currentTime === 0;
				}}
				onPointerUp={() => {
					if (pressedIdle.current) onStart?.();
				}}
				className="absolute inset-x-0 -inset-y-1 m-0 h-8 w-full cursor-pointer appearance-none opacity-0 disabled:cursor-default"
			/>
		</div>
	);
}
