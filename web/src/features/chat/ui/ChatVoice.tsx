import { useAudioPlayer } from "@shared/ui/audio-preview";
import { formatTime } from "@shared/ui/audio-preview/utils/format";
import { Button, Slider } from "@violet/ui";
import { Pause, Play, RotateCw } from "lucide-react";

/** 开始播放一条语音时暂停其他语音。 */
function pauseOthers(current: HTMLAudioElement) {
	for (const audio of document.querySelectorAll<HTMLAudioElement>("audio[data-chat-voice]")) {
		if (audio !== current) audio.pause();
	}
}

/** 聊天语音的播放条：播放、进度与时长。 */
export function ChatVoice({ url }: { url: string }) {
	const { audioRef, state, loadStatus, togglePlay, seek, retry } = useAudioPlayer({
		url,
		enableShortcuts: false,
	});
	const failed = loadStatus === "error";
	const duration = Number.isFinite(state.duration) ? state.duration : 0;
	const started = state.isPlaying || state.currentTime > 0;
	const label = failed ? "重新加载语音" : state.isPlaying ? "暂停语音" : "播放语音";
	return (
		<div className="flex w-60 max-w-full items-center gap-2 rounded-2xl border border-edge-hairline/70 bg-card py-1.5 ps-1.5 pe-3 text-foreground shadow-xs">
			{/* biome-ignore lint/a11y/useMediaCaption: 语音内容的文字显示在播放条下方 */}
			<audio
				ref={audioRef}
				src={url}
				preload="metadata"
				data-chat-voice
				onPlay={(event) => pauseOthers(event.currentTarget)}
			/>
			<Button
				aria-label={label}
				title={label}
				iconOnly
				size="sm"
				variant="secondary"
				onClick={failed ? retry : togglePlay}
			>
				{failed ? (
					<RotateCw className="size-4" />
				) : state.isPlaying ? (
					<Pause className="size-4" />
				) : (
					<Play className="size-4" />
				)}
			</Button>
			{failed ? (
				<span className="text-xs text-muted-foreground">语音加载失败</span>
			) : (
				<>
					<Slider
						aria-label="语音进度"
						min={0}
						max={duration || 1}
						step={0.1}
						value={[Math.min(state.currentTime, duration || 1)]}
						disabled={!duration}
						formatValue={(value) =>
							`${formatTime(value)}，共 ${formatTime(Math.round(duration))}`
						}
						onValueChange={([value]) => seek(value)}
						className="min-w-0 flex-1"
					/>
					<span className="shrink-0 text-xs tabular-nums text-muted-foreground">
						{formatTime(started ? state.currentTime : Math.round(duration))}
					</span>
				</>
			)}
		</div>
	);
}
