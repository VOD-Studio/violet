import { useEffect, useId, useRef, useState } from "react";
import { cn } from "./lib/utils.ts";
import { barCount, clock, loudness } from "./waveform.ts";

const STEP = 5;
const HEIGHT = 26;

/** 量出 data: 里语音的时长和波形，不留住解码后的声音。页面的安全策略不允许 fetch 这种地址，所以自己还原字节 */
async function measure(src: string) {
	const bytes = Uint8Array.from(atob(src.slice(src.indexOf(",") + 1)), (c) => c.charCodeAt(0));
	const sound = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(bytes.buffer);
	return { seconds: sound.duration, bars: loudness(sound.getChannelData(0), barCount(sound.duration)) };
}

/** 一条语音：点一下播放，波形跟着填满，可以拖动。说的内容收起来，点按钮才显示 */
export function Voice({ src, text, mine, autoPlay }: { src: string; text?: string; mine?: boolean; autoPlay?: boolean }) {
	const audio = useRef<HTMLAudioElement>(null);
	const wave = useRef<HTMLDivElement>(null);
	const [sound, setSound] = useState<Awaited<ReturnType<typeof measure>> | null>(null);
	const [length, setLength] = useState(0);
	const [at, setAt] = useState(0);
	const [playing, setPlaying] = useState(false);
	const [failed, setFailed] = useState(false);
	const [open, setOpen] = useState(false);
	const id = useId();

	useEffect(() => {
		let current = true;
		// 画不出波形也能播放，显示成一排圆点
		measure(src).then(
			(next) => current && setSound(next),
			() => {},
		);
		return () => {
			current = false;
		};
	}, [src]);

	const seconds = length || sound?.seconds || 0;
	const played = seconds ? Math.min(1, at / seconds) : 0;
	// 播放时逐帧推进，timeupdate 每秒只有几次
	useEffect(() => {
		if (!playing || !seconds) return;
		let frame = requestAnimationFrame(function step() {
			wave.current?.style.setProperty("--played", `${((audio.current?.currentTime ?? 0) / seconds) * 100}%`);
			frame = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(frame);
	}, [playing, seconds]);
	useEffect(() => {
		if (!playing) wave.current?.style.setProperty("--played", `${played * 100}%`);
	}, [playing, played]);

	const bars = sound?.bars ?? Array<number>(barCount(seconds || (text?.length ?? 0) / 4.5)).fill(0);
	const width = bars.length * STEP - 2;
	const lines = bars
		.map((v, i) => {
			const height = Math.max(0.01, v * (HEIGHT - 3));
			return `M${i * STEP + 1.5} ${(HEIGHT - height) / 2}v${height}`;
		})
		.join("");
	const drawing = (className: string) => (
		<svg
			aria-hidden="true"
			viewBox={`0 0 ${width} ${HEIGHT}`}
			preserveAspectRatio="none"
			className={cn("absolute inset-0 size-full overflow-visible", className)}
		>
			<path d={lines} stroke="currentColor" strokeWidth={3} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
		</svg>
	);

	const toggle = () => {
		const player = audio.current;
		if (!player) return;
		if (failed) {
			setFailed(false);
			player.load();
		} else if (player.paused) {
			// 同一时间只放一条
			for (const other of document.querySelectorAll("audio")) if (other !== player) other.pause();
			player.play().catch(() => setFailed(true));
		} else player.pause();
	};

	return (
		<div className={cn("bubble", mine && "mine")}>
			{/* biome-ignore lint/a11y/useMediaCaption: 说的内容由旁边的按钮展开 */}
			<audio
				ref={audio}
				src={src}
				autoPlay={autoPlay}
				preload="metadata"
				onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLength(e.currentTarget.duration)}
				onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
				onPlay={() => setPlaying(true)}
				onPause={() => setPlaying(false)}
				onEnded={() => setAt(0)}
				onError={() => setFailed(true)}
			/>
			<div className="flex items-center gap-3">
				<button
					type="button"
					aria-label={failed ? "重新加载语音" : playing ? "暂停语音" : "播放语音"}
					onClick={toggle}
					className="-ml-1.5 grid size-11 shrink-0 place-items-center rounded-full bg-hot text-plum transition-[scale,background-color] hover:bg-(--hot-edge) active:scale-90"
				>
					<svg
						aria-hidden="true"
						viewBox="0 0 24 24"
						width={24}
						height={24}
						fill={failed ? "none" : "currentColor"}
						stroke="currentColor"
						strokeWidth={2.6}
						strokeLinecap="round"
						strokeLinejoin="round"
					>
						{failed ? (
							<path d="M19 12a7 7 0 1 1-2.2-5.1M19 4v4h-4" />
						) : playing ? (
							<path d="M8.5 7v10M15.5 7v10" strokeWidth={4} />
						) : (
							<path d="M9 7.2v9.6l7.6-4.8Z" />
						)}
					</svg>
				</button>
				<div className="min-w-0 flex-1">
					<div
						ref={wave}
						style={{ width, height: HEIGHT }}
						className="relative max-w-full rounded-lg has-focus-visible:outline-2 has-focus-visible:outline-accent has-focus-visible:outline-offset-4"
					>
						{drawing("opacity-30")}
						{drawing("text-accent [clip-path:inset(0_calc(100%-var(--played,0%))_0_0)]")}
						<input
							type="range"
							aria-label="语音进度"
							aria-valuetext={`${clock(at)}，共 ${clock(seconds)}`}
							min={0}
							max={seconds || 1}
							step={0.1}
							value={Math.min(at, seconds || 1)}
							disabled={!seconds}
							onChange={(e) => {
								const next = e.currentTarget.valueAsNumber;
								if (audio.current) audio.current.currentTime = next;
								setAt(next);
							}}
							className="absolute inset-0 m-0 size-full cursor-pointer appearance-none opacity-0"
						/>
					</div>
					<p className="mt-1 truncate text-[13px]/4 text-mut tabular-nums">
						{failed ? "没有加载出来，点左边重试" : seconds ? clock(at || Math.max(1, Math.round(seconds))) : "--:--"}
					</p>
				</div>
				{text && (
					<button
						type="button"
						aria-expanded={open}
						aria-controls={id}
						aria-label={open ? "收起语音文字" : "显示语音文字"}
						onClick={() => setOpen(!open)}
						className={cn(
							"-mr-1.5 h-9 shrink-0 self-start rounded-xl px-2.5 font-cute text-sm transition-colors",
							open ? "bg-sun text-plum" : "bg-off hover:bg-off-deep",
						)}
					>
						{open ? "收起" : "文字"}
					</button>
				)}
			</div>
			{/* 宽度跟着波形，展开时气泡只变高 */}
			{text && (
				<p id={id} hidden={!open} className="mt-2 w-0 min-w-full">
					{text}
				</p>
			)}
		</div>
	);
}
