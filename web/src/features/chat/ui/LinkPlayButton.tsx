import { Button } from "@violet/ui";
import { cn } from "cn";
import { Pause, Play } from "lucide-react";
import { useSongPlayback } from "../hooks/use-song-playback";
import type { MusicShare } from "../model/types";
import { BilibiliPlayerDialog, videoTitle } from "./BilibiliVideoCard";
import type { LinkSummaryData } from "./LinkSummary";

function SongButton({ song, className }: { song: MusicShare; className?: string }) {
	const { playing, loading, toggle } = useSongPlayback(song);
	const Icon = playing ? Pause : Play;
	return (
		<Button
			iconOnly
			size="sm"
			variant="ghost"
			aria-label={`${playing ? "暂停" : "播放"} ${song.title}`}
			aria-pressed={playing}
			loading={loading}
			onClick={() => void toggle()}
			className={cn("rounded-full", className)}
		>
			<Icon className="size-5 fill-current" />
		</Button>
	);
}

/** 歌曲直接播放，视频打开播放器；其他链接不出现按钮。 */
export function LinkPlayButton({
	summary,
	href,
	className,
}: {
	summary: LinkSummaryData;
	href: string;
	className?: string;
}) {
	if (summary.song) return <SongButton song={summary.song} className={className} />;
	if (!summary.video) return null;
	return (
		<BilibiliPlayerDialog video={summary.video} href={href}>
			<Button
				iconOnly
				size="sm"
				variant="ghost"
				aria-label={`播放 ${videoTitle(summary.video)}`}
				className={cn("rounded-full", className)}
			>
				<Play className="size-5 fill-current" />
			</Button>
		</BilibiliPlayerDialog>
	);
}
