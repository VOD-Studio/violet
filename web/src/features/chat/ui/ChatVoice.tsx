import { formatTime } from "@shared/ui/audio-preview/utils/format";
import { cn } from "cn";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useVoicePlayback } from "../hooks/use-voice-playback";
import {
	cachedVoiceWave,
	estimateVoiceSeconds,
	loadVoiceWave,
	resample,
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

/** 滚动到附近才下载语音画波形；已经有波形时换地址也不清空，避免闪一下。 */
function useVoiceWave({ url, size }: ChatVoiceProps["media"]) {
	const [wave, setWave] = useState(() => cachedVoiceWave(url) ?? null);
	const rootRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const root = rootRef.current;
		if (!root) return;
		let active = true;
		const observer = new IntersectionObserver(
			([entry]) => {
				if (!entry?.isIntersecting) return;
				observer.disconnect();
				void loadVoiceWave({ url, size }).then((next) => {
					if (active && next) setWave(next);
				});
			},
			{ rootMargin: "200px" },
		);
		observer.observe(root);
		return () => {
			active = false;
			observer.disconnect();
		};
	}, [url, size]);
	return [rootRef, wave] as const;
}

/** 气泡里的一条语音：播放键、波形和时长，文字默认收起。 */
export function ChatVoice({ media, text, children }: ChatVoiceProps) {
	const [rootRef, wave] = useVoiceWave(media);
	const voice = useVoicePlayback(media.url, wave?.seconds);
	const [textOpen, setTextOpen] = useState(false);
	const textId = useId();
	const count = waveBarCount(voice.duration || estimateVoiceSeconds(media, text));
	const bars = wave ? resample(wave.peaks, count) : Array.from({ length: count }, () => 0);
	const label = voice.failed ? "重新加载语音" : voice.playing ? "暂停语音" : "播放语音";
	return (
		<div ref={rootRef} data-chat-voice-bubble className="max-w-full py-0.5">
			<audio {...voice.audioProps} />
			<div className="flex items-center gap-2.5">
				<VoicePlayButton
					shape={voice.failed ? "retry" : voice.playing ? "pause" : "play"}
					aria-label={label}
					onClick={voice.failed ? voice.retry : voice.togglePlay}
				/>
				<div className="min-w-0 flex-1">
					<VoiceWaveform
						audioRef={voice.audioRef}
						bars={bars}
						duration={voice.failed ? 0 : voice.duration}
						currentTime={voice.currentTime}
						playing={voice.playing}
						onSeek={voice.seek}
						onStart={voice.togglePlay}
						formatValue={voice.formatValue}
					/>
					<p className="mt-1 truncate text-xs leading-4 tabular-nums opacity-70">
						{voice.failed
							? "加载失败，点左边重试"
							: voice.duration
								? formatTime(
										voice.started
											? voice.currentTime
											: Math.max(1, Math.round(voice.duration)),
									)
								: "--:--"}
					</p>
				</div>
				{children && (
					<button
						type="button"
						aria-expanded={textOpen}
						aria-controls={textId}
						aria-label={textOpen ? "收起语音文字" : "显示语音文字"}
						onClick={() => setTextOpen((open) => !open)}
						className={cn(
							"h-7 shrink-0 self-start rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current pointer-coarse:h-8",
							textOpen
								? "bg-current/20 hover:bg-current/25"
								: "bg-current/8 hover:bg-current/15",
						)}
					>
						{textOpen ? "收起" : "文字"}
					</button>
				)}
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
