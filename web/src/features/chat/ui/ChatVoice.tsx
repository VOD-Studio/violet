import { formatTime } from "@shared/ui/audio-preview/utils/format";
import { ArrowRight, ChevronUp } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { useVoicePlayback } from "../hooks/use-voice-playback";
import {
	cachedVoiceWave,
	downloadVoice,
	estimateVoiceSeconds,
	loadSongWave,
	loadVoice,
	resample,
	streamsVoice,
	waveBarCount,
} from "../lib/voice-wave";
import type { ChatMedia } from "../model/types";
import { VoicePlayButton } from "./VoicePlayButton";
import { VoiceWaveform } from "./VoiceWaveform";

export interface ChatVoiceProps {
	media: Pick<ChatMedia, "url" | "mime_type" | "size">;
	/** 语音内容的纯文字，用来估计时长；空串表示没有文字。 */
	text: string;
	/** 展开后显示的文字，保留链接、表情与提及。 */
	children?: ReactNode;
}

/** 外站语音一时取不到时，隔这么久再试，毫秒。 */
const RETRY_AFTER = [2000, 5000, 15_000];

/** 滚动到附近才下载，点播放时立即下载；已经有波形时换地址也不清空，避免闪一下。 */
function useVoiceFile(media: ChatVoiceProps["media"]) {
	const { url, size } = media;
	const [wave, setWave] = useState(() => cachedVoiceWave(url) ?? null);
	const [file, setFile] = useState<Blob | null>(null);
	const [source, setSource] = useState<string>();
	const [waiting, setWaiting] = useState(!wave && !streamsVoice(size));
	const rootRef = useRef<HTMLDivElement>(null);
	const download = useCallback(
		() => downloadVoice({ url, size }).then((next) => next && setFile(next)),
		[url, size],
	);
	// 先前没取到波形的，放起来以后再补
	const catchUp = useCallback(async () => {
		const next = streamsVoice(size)
			? await loadSongWave({ url, size })
			: (await loadVoice({ url, size }))?.wave;
		if (next) setWave(next);
	}, [url, size]);
	useEffect(() => {
		const root = rootRef.current;
		if (!root) return;
		let active = true;
		let timer = 0;
		const load = async (attempt: number) => {
			const next = await loadVoice({ url, size });
			if (!active) return;
			if (next) {
				setFile(next.file);
				if (next.wave) setWave(next.wave);
			} else if (!streamsVoice(size) && attempt < RETRY_AFTER.length) {
				timer = window.setTimeout(() => void load(attempt + 1), RETRY_AFTER[attempt]);
				return;
			}
			setWaiting(false);
		};
		const observer = new IntersectionObserver(
			([entry]) => {
				if (!entry?.isIntersecting) return;
				observer.disconnect();
				void load(0);
			},
			{ rootMargin: "200px" },
		);
		observer.observe(root);
		return () => {
			active = false;
			window.clearTimeout(timer);
			observer.disconnect();
		};
	}, [url, size]);
	useEffect(() => {
		if (!file) return;
		const address = URL.createObjectURL(file);
		setSource(address);
		return () => URL.revokeObjectURL(address);
	}, [file]);
	return { rootRef, wave, source, waiting, download, catchUp };
}

/** 气泡里的一条语音：播放键、波形和时长，文字默认收起。 */
export function ChatVoice({ media, text, children }: ChatVoiceProps) {
	const { rootRef, wave, source, waiting, download, catchUp } = useVoiceFile(media);
	const voice = useVoicePlayback(media.url, wave?.seconds, source);
	const sounding = voice.playing && !voice.buffering;
	const missing = !wave;
	useEffect(() => {
		if (sounding && missing) void catchUp();
	}, [sounding, missing, catchUp]);
	const [textOpen, setTextOpen] = useState(false);
	const textId = useId();
	// 宽度按第一次的估计定下，波形下载好以后气泡不会突然变宽
	const [count] = useState(() =>
		waveBarCount(wave?.seconds ?? estimateVoiceSeconds(media, text)),
	);
	const bars = wave ? resample(wave.peaks, count) : Array.from({ length: count }, () => 0);
	const label = voice.failed ? "重新加载语音" : voice.playing ? "暂停语音" : "播放语音";
	const total = formatTime(Math.max(1, Math.round(voice.duration)));
	const toggle = () => {
		if (!voice.playing) void download();
		voice.togglePlay();
	};
	return (
		<div
			ref={rootRef}
			data-chat-voice-bubble
			className="max-w-full py-0.5 [--voice-accent:currentColor] in-data-[chat-bubble-theme=basic-paper]:[--voice-accent:var(--ring)] in-data-[chat-bubble-theme=basic-washi]:[--voice-accent:var(--ring)] in-data-[chat-bubble-theme=season]:[--voice-accent:var(--ring)]"
		>
			<audio {...voice.audioProps} preload={streamsVoice(media.size) ? "metadata" : "none"} />
			<div className="flex items-center gap-3">
				<VoicePlayButton
					className="size-11 text-(--voice-accent)"
					shape={voice.failed ? "retry" : voice.playing ? "pause" : "play"}
					loading={!voice.failed && voice.buffering}
					aria-label={label}
					onClick={voice.failed ? voice.retry : toggle}
				/>
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-3">
						<VoiceWaveform
							className="min-w-0 shrink text-(--voice-accent)"
							audioRef={voice.audioRef}
							bars={bars}
							unknown={missing}
							duration={voice.failed ? 0 : voice.duration}
							currentTime={voice.currentTime}
							playing={voice.playing}
							loading={waiting && !voice.failed && !wave}
							onSeek={voice.seek}
							onStart={toggle}
							formatValue={voice.formatValue}
						/>
						{children && (
							<button
								type="button"
								aria-expanded={textOpen}
								aria-controls={textId}
								aria-label={textOpen ? "收起语音文字" : "显示语音文字"}
								title={textOpen ? "收起文字" : "转成文字"}
								onClick={() => setTextOpen((open) => !open)}
								className="relative ml-auto grid h-6 w-8 shrink-0 place-content-center rounded-lg bg-(--voice-accent)/12 text-(--voice-accent) transition-colors after:absolute after:-inset-2 hover:bg-(--voice-accent)/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
							>
								{textOpen ? (
									<ChevronUp aria-hidden="true" className="size-4" />
								) : (
									<span
										aria-hidden="true"
										className="flex items-center text-xs font-semibold"
									>
										<ArrowRight className="size-3" />文
									</span>
								)}
							</button>
						)}
					</div>
					<p className="mt-1 truncate text-xs leading-4 tabular-nums opacity-65">
						{voice.failed
							? "加载失败，点左边重试"
							: voice.duration
								? voice.started
									? `${formatTime(voice.currentTime)} / ${total}`
									: total
								: voice.started
									? formatTime(voice.currentTime)
									: waiting
										? "正在取语音"
										: voice.playing
											? "正在缓冲"
											: "点播放收听"}
					</p>
				</div>
			</div>
			{/* 宽度跟随上面的波形，展开时气泡只变高不变宽 */}
			{children && (
				<div id={textId} hidden={!textOpen} className="mt-1.5 w-0 min-w-full">
					{children}
				</div>
			)}
		</div>
	);
}
